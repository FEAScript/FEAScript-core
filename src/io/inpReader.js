/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2027 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

// Internal imports
import { buildMesh, countSkipped, createImportReport } from "./meshBuilder.js";
import { FEAScriptError } from "../utilities/errors.js";

/** @import { Mesh } from "../types.js" */
/** @import { FileSource } from "./fileSource.js" */

/**
 * The element families that are read, by the letters of the type before its number of nodes (CPS4R is CPS, 4).
 * "plane" and "axisymmetric" elements number their sides S1, S2, ...; "shell" stands for shells and membranes,
 * whose sides are E1, E2, ... in Abaqus and S3, S4, ... in CalculiX (S1 and S2 are their two faces)
 */
const families = {
  ...Object.fromEntries(["CPS", "CPE", "DC2D", "DCC2D", "AC2D"].map((prefix) => [prefix, "plane"])),
  ...Object.fromEntries(["CAX", "CGAX", "DCAX", "DCCAX", "ACAX"].map((prefix) => [prefix, "axisymmetric"])),
  ...Object.fromEntries(["S", "STRI", "DS", "M3D", "SFM3D", "R3D"].map((prefix) => [prefix, "shell"])),
  ...Object.fromEntries(["T2D", "T3D", "R2D", "RB2D", "RB3D", "B", "DC1D"].map((prefix) => [prefix, "line"])),
};
const shapesByNodeCount = { 3: "triangle", 6: "triangle", 4: "quadrilateral", 8: "quadrilateral", 9: "quadrilateral" }; // prettier-ignore
const cornerCounts = { triangle: 3, quadrilateral: 4 };

// Keywords that make nodes or elements the reader does not make. Without them the mesh would have holes
const generators = ["NGEN", "NFILL", "NCOPY", "NMAP", "ELGEN", "ELCOPY", "SYSTEM", "SUBMODEL"];
// Keywords that only order the file, so they are not listed in the import report
const structure = ["HEADING", "PART", "ASSEMBLY", "INSTANCE"];

/**
 * Function to read an element type
 * @param {string} type - The type, in capitals, e.g. "CPS4R"
 * @returns {{ family: string, shape?: string, nodeCount: number } | null} What it is, or null when it is not read
 */
function readElementType(type) {
  const match = /^([A-Z]+?(?:[123]D)?)(\d+)/.exec(type);
  const family = match && Object.hasOwn(families, match[1]) ? families[match[1]] : null;
  if (!family) return null;
  if (family === "line") {
    // B21 and B32 are beams: the space dimension, then the interpolation (1 linear, 2 quadratic, 3 cubic on 2 nodes)
    const nodeCount = match[1] === "B" ? { 1: 2, 2: 3, 3: 2 }[match[2][1]] : Number(match[2]);
    return nodeCount === 2 || nodeCount === 3 ? { family, nodeCount } : null;
  }
  // STRI65 has 6 nodes and 5 degrees of freedom per node; S8R5 is matched at the 8
  const nodeCount = type.startsWith("STRI65") ? 6 : Number(match[2]);
  const shape = shapesByNodeCount[nodeCount];
  return shape ? { family, shape, nodeCount } : null;
}

/**
 * Function to split a keyword line into its keyword and parameters
 * @param {string} line - The line, with its continuation lines
 * @returns {{ keyword: string, parameters: Record<string, string> }} The keyword in capitals without the star, and
 *  the parameters by name in capitals. The values keep their case, without quotes
 */
function readKeyword(line) {
  const [first, ...rest] = line.match(/(?:"[^"]*"|[^,"])+/g) ?? [line];
  const parameters = {};
  rest.forEach((part) => {
    const [, name, value = ""] = /^([^=]*)(?:=([\s\S]*))?$/.exec(part);
    if (name.trim()) parameters[name.trim().toUpperCase().replace(/\s+/g, " ")] = unquote(value);
  });
  return { keyword: first.trim().slice(1).trim().toUpperCase().replace(/\s+/g, " "), parameters };
}

const unquote = (text) => text.trim().replace(/^"(.*)"$/, "$1");
const splitData = (line) => line.split(",").map((part) => part.trim());
// Fortran writes exponents with a D
const readNumber = (text) => (text ? Number(text.replace(/d/i, "e")) : 0);

/**
 * Function to read an Abaqus or CalculiX input file (.inp) into the common mesh structure: *NODE, *ELEMENT, *NSET,
 * *ELSET and *SURFACE, also inside one *PART. The surfaces and the sets of line elements are the boundaries. The
 * other keywords are listed in the import report
 * @param {FileSource} source - The file
 * @returns {Promise<Mesh>} The mesh
 */
export async function readInpMesh(source) {
  const report = createImportReport("inp");
  const lines = (await source.text()).split(/\r\n|\n|\r/);
  const damaged = (lineIndex, what) =>
    new FEAScriptError("INVALID_INPUT", `Line ${lineIndex + 1} of the .inp file: ${what}`);
  const unsupported = (lineIndex, what) =>
    new FEAScriptError("UNSUPPORTED_MESH", `Line ${lineIndex + 1} of the .inp file: ${what}`);

  /** The nodes: their position in the file by number, and their coordinates */
  const nodeIndex = new Map();
  const [x, y, z] = [[], [], []];
  /** The elements by number: { group: "elements" | "lines" | "skipped", index, family, line } */
  const elementOf = new Map();
  const elements = [];
  const lineElements = [];
  const lineTypes = new Set();
  let axisymmetric = 0;

  /** The sets and surfaces: Abaqus names are the same in capitals and small letters */
  const sets = { node: new Map(), element: new Map() };
  const surfaces = new Map();
  const levelKey = (level, name) => `${level}\n${name.toUpperCase()}`;

  // Where the file is: at the top level, in a part, in the assembly or in an instance of a part
  let part = "";
  let instance = "";
  let inAssembly = false;
  let meshOwner = null; // The part (or instance) that has the nodes
  const instances = [];
  const level = () => (inAssembly && !instance ? "assembly" : "part");
  const claimMesh = (lineIndex) => {
    const owner = instance ? `instance "${instance}"` : part ? `part "${part}"` : "the top level";
    if (meshOwner !== null && meshOwner !== owner) {
      throw unsupported(
        lineIndex,
        `${owner} has a mesh too, after ${meshOwner}. This version reads one part; write each part to its own file.`,
      );
    }
    meshOwner = owner;
  };
  const addToSet = (kind, name, lineIndex, members) => {
    const key = levelKey(level(), name);
    if (!sets[kind].has(key)) {
      sets[kind].set(key, { name, level: level(), part, line: lineIndex + 1, internal: false, members: [] });
    }
    const set = sets[kind].get(key);
    for (const member of members) set.members.push(member);
    return set;
  };

  /** What takes the data lines of the current keyword, and what closes it: (line, lineIndex) => void */
  let readData = null;
  let endData = null;

  const startNodes = (parameters, lineIndex) => {
    if (parameters.INPUT) {
      throw unsupported(
        lineIndex,
        `the nodes are in another file (${parameters.INPUT}). Put them in this file.`,
      );
    }
    const system = (parameters.SYSTEM || "R").toUpperCase();
    if (system !== "R" && system !== "C") {
      throw unsupported(lineIndex, `nodes in the coordinate system ${system} are not read; use R or C.`);
    }
    if (level() === "assembly") {
      const item = { name: "*NODE (reference points of the assembly)", line: lineIndex + 1 };
      readData = () => countSkipped(report.skippedKeywords, item);
      return;
    }
    claimMesh(lineIndex);
    const added = [];
    readData = (line, index) => {
      const parts = splitData(line);
      const number = Number(parts[0]);
      let [first, second, third] = [1, 2, 3].map((position) => readNumber(parts[position]));
      if (!Number.isInteger(number) || ![first, second, third].every(Number.isFinite)) {
        throw damaged(index, `"${line}" is not a node: its number and its coordinates.`);
      }
      if (system === "C") {
        const angle = (second * Math.PI) / 180;
        [first, second] = [first * Math.cos(angle), first * Math.sin(angle)];
      }
      // A node given again replaces the first one
      let position = nodeIndex.get(number);
      if (position === undefined) {
        position = x.length;
        nodeIndex.set(number, position);
      }
      [x[position], y[position], z[position]] = [first, second, third];
      added.push(number);
    };
    if (parameters.NSET) endData = () => addToSet("node", parameters.NSET, lineIndex, added);
  };

  const startElements = (parameters, lineIndex) => {
    if (parameters.INPUT) {
      throw unsupported(
        lineIndex,
        `the elements are in another file (${parameters.INPUT}). Put them in this file.`,
      );
    }
    const typeName = (parameters.TYPE ?? "").toUpperCase();
    if (!typeName) throw damaged(lineIndex, "*ELEMENT has no TYPE.");
    const inAssemblyItself = level() === "assembly";
    const type = inAssemblyItself ? null : readElementType(typeName);
    if (!inAssemblyItself) claimMesh(lineIndex);
    const added = [];
    let current = []; // The numbers of an element that runs over several lines
    let startLine = lineIndex;
    readData = (line, index) => {
      if (current.length === 0) startLine = index;
      const parts = splitData(line);
      const continues = parts.at(-1) === "";
      current.push(...parts.filter((entry) => entry !== "").map(Number));
      if (!current.every(Number.isInteger)) {
        throw damaged(index, `"${line}" is not an element: its number and its nodes.`);
      }
      const [number, ...nodes] = current;
      if (type ? nodes.length < type.nodeCount : continues) return;
      current = [];
      if (!inAssemblyItself && elementOf.has(number)) {
        throw damaged(startLine, `element ${number} is defined twice.`);
      }
      if (!type) {
        countSkipped(report.skippedElements, {
          name: typeName,
          dimension: /3D\d|^SC\d/.test(typeName) ? 3 : null,
          line: lineIndex + 1,
        });
        if (!inAssemblyItself) elementOf.set(number, { group: "skipped" });
        added.push(number);
        return;
      }
      if (nodes.length > type.nodeCount) {
        throw damaged(
          startLine,
          `element ${number} has ${nodes.length} nodes; ${typeName} has ${type.nodeCount}.`,
        );
      }
      const { family, shape } = type;
      const item = { id: number, nodes, line: startLine };
      if (family === "line") {
        lineTypes.add(typeName);
        elementOf.set(number, { group: "lines", index: lineElements.push(item) - 1, family });
      } else {
        if (family === "axisymmetric") axisymmetric++;
        elementOf.set(number, { group: "elements", index: elements.push({ ...item, shape }) - 1, family });
      }
      added.push(number);
    };
    endData = () => {
      if (current.length > 0) {
        throw damaged(startLine, `element ${current[0]} is incomplete. The file may be cut off.`);
      }
      if (parameters.ELSET && !inAssemblyItself) addToSet("element", parameters.ELSET, lineIndex, added);
    };
  };

  const startSet = (kind, parameters, lineIndex) => {
    const name = parameters[kind === "node" ? "NSET" : "ELSET"];
    if (!name) throw damaged(lineIndex, `*${kind === "node" ? "NSET" : "ELSET"} has no name.`);
    const leaveOut = (reason) => {
      countSkipped(report.skippedSets, { name, kind: `${kind} set`, reason, line: lineIndex + 1 }, 0);
      readData = null;
    };
    if (parameters.INPUT) return leaveOut(`its members are in another file, ${parameters.INPUT}`);
    // The numbers of a set of the assembly without INSTANCE are those of its own reference points
    const ofReferencePoints = level() === "assembly" && !parameters.INSTANCE;
    const set = addToSet(kind, name, lineIndex, []);
    if ("INTERNAL" in parameters) set.internal = true;
    if (kind === "node" && parameters.ELSET) set.members.push({ elementSet: parameters.ELSET });
    readData = (line, index) => {
      const entries = splitData(line).filter((entry) => entry !== "");
      if ("GENERATE" in parameters) {
        const [first, last = first, step = 1] = entries.map(Number);
        if (![first, last, step].every(Number.isInteger) || step < 1 || (last - first) / step > 1e7) {
          throw damaged(index, `"${line}" is not a range of numbers: first, last, step.`);
        }
        for (let number = first; number <= last; number += step) set.members.push(number);
        return;
      }
      entries.forEach((entry) => {
        const number = Number(entry);
        if (!Number.isInteger(number)) set.members.push({ set: unquote(entry), line: index + 1 });
        else if (!ofReferencePoints) set.members.push(number);
        else {
          countSkipped(report.skippedSets, {
            name,
            kind: `${kind} set`,
            reason: "reference points of the assembly",
            line: lineIndex + 1,
          });
        }
      });
    };
  };

  const startSurface = (parameters, lineIndex) => {
    const name = parameters.NAME;
    if (!name) throw damaged(lineIndex, "*SURFACE has no NAME.");
    const type = (parameters.TYPE || "ELEMENT").toUpperCase();
    if ((type !== "ELEMENT" && type !== "NODE") || parameters.COMBINE) {
      const reason = parameters.COMBINE ? "made from other surfaces" : `a surface of type ${type}`;
      countSkipped(report.skippedSets, { name, kind: "surface", reason, line: lineIndex + 1 }, 0);
      return;
    }
    const surface = { name, type, level: level(), line: lineIndex + 1, entries: [] };
    surfaces.set(name.toUpperCase(), surface);
    readData = (line) => {
      const [first, face = ""] = splitData(line);
      // An empty entry, a line with only a comma, is the whole outer boundary of the mesh
      surface.entries.push({ target: unquote(first), face: face.toUpperCase() });
    };
  };

  const startInstance = (parameters, lineIndex) => {
    instance = parameters.NAME ?? "";
    const placed = { name: instance, part: parameters.PART ?? "", line: lineIndex, data: [] };
    instances.push(placed);
    readData = (line) => placed.data.push(splitData(line).map(readNumber));
  };

  for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
    let line = lines[lineIndex].trim();
    if (line === "" || line.startsWith("**")) continue;
    if (!line.startsWith("*")) {
      readData?.(line, lineIndex);
      continue;
    }
    endData?.();
    readData = null;
    endData = null;
    const start = lineIndex;
    while (line.endsWith(",") && lineIndex + 1 < lines.length) line += lines[++lineIndex].trim();
    const { keyword, parameters } = readKeyword(line);
    if (keyword === "NODE") startNodes(parameters, start);
    else if (keyword === "ELEMENT") startElements(parameters, start);
    else if (keyword === "NSET") startSet("node", parameters, start);
    else if (keyword === "ELSET") startSet("element", parameters, start);
    else if (keyword === "SURFACE") startSurface(parameters, start);
    else if (keyword === "PART") part = parameters.NAME ?? "";
    else if (keyword === "END PART") part = "";
    else if (keyword === "ASSEMBLY") inAssembly = true;
    else if (keyword === "END ASSEMBLY") inAssembly = false;
    else if (keyword === "INSTANCE") startInstance(parameters, start);
    else if (keyword === "END INSTANCE") instance = "";
    else if (generators.includes(keyword)) {
      throw unsupported(
        start,
        `*${keyword} makes or changes nodes or elements, and is not read. Write the file with every node and element in it.`,
      );
    } else if (!structure.includes(keyword) && !keyword.startsWith("END ")) {
      countSkipped(report.skippedKeywords, { name: `*${keyword}`, line: start + 1 });
    }
  }
  endData?.();

  if (nodeIndex.size === 0 && elementOf.size === 0) {
    throw new FEAScriptError(
      "INVALID_INPUT",
      "This file has no *NODE and no *ELEMENT, so it is not an Abaqus or CalculiX input file with a mesh.",
    );
  }
  placeInstance();

  // The nodes of the elements, by their position. A missing one stops the import, as the element would be lost
  const included = report.skippedKeywords.find(({ name }) => name === "*INCLUDE");
  [...elements, ...lineElements].forEach((element) => {
    element.nodes = element.nodes.map((number) => {
      const position = nodeIndex.get(number);
      if (position === undefined) {
        const hint = included
          ? ` The file has an *INCLUDE (line ${included.line}), which is not read; put its content in this file.`
          : " The file may be cut off.";
        throw damaged(
          element.line,
          `element ${element.id} has node ${number}, which is not in the file.${hint}`,
        );
      }
      return position;
    });
  });

  const { nodeSets, elementSets, lineSets } = readSets();
  const { sideSets, nodeSurfaces } = readSurfaces();

  // The numbers of the file, when they are not simply 1, 2, 3, ...
  let numbered = 0;
  const inOrder = [...nodeIndex.keys()].every((number) => number === ++numbered);
  if (!inOrder) {
    report.changes.push({
      type: "renumberedNodes",
      count: nodeIndex.size,
      message: "The node numbers of the file have gaps or another order. The nodes are numbered from 0, as they come in the file.", // prettier-ignore
    });
  }
  if (lineElements.length > 0) {
    report.changes.push({
      type: "linesAsBoundaries",
      count: lineElements.length,
      message: `${lineElements.length} line elements (${[...lineTypes].join(", ")}) only mark boundaries, by their sets.`, // prettier-ignore
    });
    const used = new Set([...lineSets.values()].flat());
    if (used.size < lineElements.length) {
      countSkipped(
        report.skippedElements,
        { name: "line elements in no set", dimension: 1 },
        lineElements.length - used.size,
      );
    }
  }
  if (axisymmetric > 0) {
    report.warnings.push({
      type: "axisymmetricElements",
      count: axisymmetric,
      message: `${axisymmetric} axisymmetric elements were read as plane elements: FEAScript solves in plane coordinates.`, // prettier-ignore
    });
  }

  return buildMesh({
    label: ".inp file",
    x,
    y,
    z,
    elements,
    lines: lineElements.map(({ nodes }) => nodes),
    lineSets,
    sideSets,
    nodeSurfaces,
    nodeSets,
    elementSets,
    report,
  });

  /** Function to move the nodes to the place of the one instance of the part */
  function placeInstance() {
    const placed = instances.filter(({ name, part: ofPart }) =>
      [`part "${ofPart}"`, `instance "${name}"`].some(
        (owner) => owner.toUpperCase() === meshOwner?.toUpperCase(),
      ),
    );
    if (placed.length > 1) {
      throw unsupported(
        placed[1].line,
        `${meshOwner} is placed ${placed.length} times in the assembly. This version reads one instance.`,
      );
    }
    const [translation, rotation] = placed[0]?.data ?? [];
    if (rotation?.at(-1)) {
      throw unsupported(
        placed[0].line,
        "the instance is rotated, which is not read. Rotate the part instead.",
      );
    }
    if (!translation?.some((value) => value !== 0)) return;
    [x, y, z].forEach((values, axis) => {
      const shift = translation[axis] ?? 0;
      for (let node = 0; node < values.length; node++) values[node] += shift;
    });
    report.changes.push({
      type: "movedNodes",
      count: x.length,
      message: `The nodes were moved by (${translation.join(
        ", ",
      )}), the place of the instance in the assembly.`,
    });
  }

  /** Function to find a set by its name: at the same level first, and without the name of the instance before it */
  function findSet(kind, name, atLevel) {
    const names = [name];
    const owner = instances.find((placed) => name.toUpperCase().startsWith(`${placed.name.toUpperCase()}.`));
    if (owner) names.push(name.slice(owner.name.length + 1));
    for (const candidate of names) {
      for (const place of owner ? ["part", "assembly"] : [atLevel, "assembly", "part"]) {
        const set = sets[kind].get(levelKey(place, candidate));
        if (set) return set;
      }
    }
    return null;
  }

  /** Function to get the numbers in a set, with those of the sets it names */
  function numbersOf(kind, set, open = new Set()) {
    if (open.has(set)) return [];
    open.add(set);
    const numbers = [];
    const add = (list) => list.forEach((number) => numbers.push(number));
    set.members.forEach((member) => {
      if (typeof member === "number") numbers.push(member);
      else if (member.elementSet !== undefined) {
        const elementSet = findSet("element", member.elementSet, set.level);
        if (elementSet) {
          const positions = new Map([...nodeIndex].map(([number, position]) => [position, number]));
          numbersOf("element", elementSet).forEach((number) => {
            const { group, index } = elementOf.get(number) ?? {};
            const found = { elements, lines: lineElements }[group]?.[index];
            if (found) add(found.nodes.map((position) => positions.get(position)));
          });
        } else skipMember(kind, set, `names the set ${member.elementSet}, which is not in the file`);
      } else {
        const named = findSet(kind, member.set, set.level);
        if (named) add(numbersOf(kind, named, open));
        else skipMember(kind, set, `names the set ${member.set}, which is not in the file`);
      }
    });
    open.delete(set);
    return numbers;
  }

  function skipMember(kind, set, reason, count = 1) {
    countSkipped(report.skippedSets, { name: set.name, kind: `${kind} set`, reason, line: set.line }, count);
  }

  /** Function to turn the sets into node sets, element sets and boundaries (the sets of line elements) */
  function readSets() {
    const result = { nodeSets: new Map(), elementSets: new Map(), lineSets: new Map() };
    // A set that Abaqus made for a surface (INTERNAL) is only a part of that surface
    const partsOfSurfaces = new Set();
    surfaces.forEach(({ type, entries, level: atLevel }) =>
      entries.forEach(({ target }) =>
        partsOfSurfaces.add(findSet(type === "NODE" ? "node" : "element", target, atLevel)),
      ),
    );
    ["node", "element"].forEach((kind) =>
      sets[kind].forEach((set) => {
        if (set.internal && partsOfSurfaces.has(set)) return;
        // The same name in the part and in the assembly: that of the part gets the name of the part in front
        const inAssemblyToo = set.level === "part" && sets[kind].has(levelKey("assembly", set.name));
        const name = inAssemblyToo ? `${set.part}.${set.name}` : set.name;
        const numbers = [...new Set(numbersOf(kind, set))];
        if (kind === "node") {
          const known = numbers.filter((number) => nodeIndex.has(number));
          if (known.length < numbers.length) {
            skipMember(kind, set, "nodes that are not in the file", numbers.length - known.length);
          }
          if (known.length > 0)
            result.nodeSets.set(
              name,
              known.map((number) => nodeIndex.get(number)),
            );
          return;
        }
        const members = { elements: [], lines: [], skipped: [], missing: [] };
        numbers.forEach((number) => {
          const { group = "missing", index } = elementOf.get(number) ?? {};
          members[group].push(index);
        });
        if (members.elements.length > 0) result.elementSets.set(name, members.elements);
        if (members.skipped.length > 0) {
          skipMember(kind, set, "elements that were left out", members.skipped.length);
        }
        if (members.missing.length > 0) {
          skipMember(kind, set, "elements that are not in the file", members.missing.length);
        }
        if (members.lines.length > 0 && surfaces.has(name.toUpperCase())) {
          skipMember(
            kind,
            set,
            "line elements; the *SURFACE of the same name is the boundary",
            members.lines.length,
          );
        } else if (members.lines.length > 0) result.lineSets.set(name, members.lines);
      }),
    );
    return result;
  }

  /** Function to turn the surfaces into element sides, or into nodes for those of TYPE=NODE */
  function readSurfaces() {
    const result = { sideSets: new Map(), nodeSurfaces: new Map() };
    const sideCount = ({ index }) => cornerCounts[elements[index].shape];
    // How many elements have each side, for the outer sides of a surface without face names
    let sideUses = null;
    const sideKey = (index, side) => {
      const { nodes, shape } = elements[index];
      const [a, b] = [nodes[side], nodes[(side + 1) % cornerCounts[shape]]];
      return a < b ? `${a}-${b}` : `${b}-${a}`;
    };
    const outerSides = (element) => {
      if (!sideUses) {
        sideUses = new Map();
        elements.forEach(({ shape }, index) => {
          for (let side = 0; side < cornerCounts[shape]; side++) {
            const key = sideKey(index, side);
            sideUses.set(key, (sideUses.get(key) ?? 0) + 1);
          }
        });
      }
      return Array.from({ length: sideCount(element) }, (_, side) => side).filter(
        (side) => sideUses.get(sideKey(element.index, side)) === 1,
      );
    };

    surfaces.forEach((surface) => {
      const { name, type, entries, line, level: atLevel } = surface;
      const skip = (reason, count = 1) =>
        countSkipped(report.skippedSets, { name, kind: "surface", reason, line }, count);
      const kind = type === "NODE" ? "node" : "element";
      const membersOf = (target) => {
        if (target === "" && type === "ELEMENT") return [...elementOf.keys()];
        const own =
          /^\d+$/.test(target) ||
          instances.some((placed) => target.toUpperCase().startsWith(`${placed.name.toUpperCase()}.`));
        const number = own ? Number(target.split(".").at(-1)) : NaN;
        if (Number.isInteger(number)) return [number];
        const set = findSet(kind, target, atLevel);
        if (!set) skip(`names the set ${target}, which is not in the file`);
        return set ? numbersOf(kind, set) : [];
      };
      if (type === "NODE") {
        const numbers = entries.flatMap(({ target }) => membersOf(target));
        const known = numbers.filter((number) => nodeIndex.has(number));
        if (known.length < numbers.length)
          skip("nodes that are not in the file", numbers.length - known.length);
        if (known.length > 0) {
          result.nodeSurfaces.set(
            name,
            known.map((number) => nodeIndex.get(number)),
          );
        }
        return;
      }
      const sides = [];
      const lineSides = [];
      entries.forEach(({ target, face }) =>
        membersOf(target).forEach((number) => {
          const element = elementOf.get(number);
          if (!element) return skip("elements that are not in the file");
          if (element.group === "skipped") return skip("elements that were left out");
          if (element.group === "lines" && target === "") return undefined;
          if (element.group === "lines") return lineSides.push(element.index);
          if (face === "" && (target === "" || element.family !== "shell")) {
            return outerSides(element).forEach((side) => sides.push([element.index, side]));
          }
          const [, letter, digits] = /^([SE])(\d)$/.exec(face) ?? [];
          let side = -1;
          if (element.family !== "shell" && letter === "S") side = digits - 1;
          else if (element.family === "shell" && letter === "E") side = digits - 1;
          else if (element.family === "shell" && letter === "S") side = digits - 3;
          if (side >= 0 && side < sideCount(element)) return sides.push([element.index, side]);
          return skip(`the face ${face || "(none given)"} is not a side of the elements in the plane`);
        }),
      );
      if (entries.length === 0) skip("it has no members");
      // One name holds one kind of members; a surface of both is rare, and its lines are then their own boundary
      if (sides.length > 0) result.sideSets.set(name, sides);
      if (lineSides.length > 0) {
        if (sides.length > 0) skip("line elements beside element sides", lineSides.length);
        else lineSets.set(name, lineSides);
      }
    });
    return result;
  }
}
