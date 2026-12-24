/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2026 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

// Internal imports
import { completeCommonStructure } from "../mesh/meshFormat.js";
import { FEAScriptError } from "../utilities/errors.js";
import { warnLog } from "../utilities/logging.js";

/** @import { Mesh, MeshImportReport } from "../types.js" */

/**
 * What the .inp and VTU readers share. Both give the elements in the same node order: the corners in turn, then
 * the middle nodes of the sides (the first between corners 0 and 1), then the center. Side k of an element runs
 * from corner k to corner k + 1. buildMesh turns this into the common mesh structure (see mesh/meshFormat.js)
 */

// For each local node of FEAScript, its position in the order of the readers
const nodeOrders = {
  triangle: { linear: [0, 2, 1], quadratic: [0, 5, 2, 3, 4, 1] },
  quadrilateral: { linear: [0, 3, 1, 2], quadratic: [0, 7, 3, 4, 8, 6, 1, 5, 2] },
};
// The side number of FEAScript for each side of the readers
const sideNumbers = { triangle: [0, 2, 1], quadrilateral: [0, 3, 2, 1] };
const cornerCounts = { triangle: 3, quadrilateral: 4 };
// The same element run the other way round, by number of nodes
const reversedOrders = {
  3: [0, 2, 1],
  6: [0, 2, 1, 5, 4, 3],
  4: [0, 3, 2, 1],
  9: [0, 3, 2, 1, 7, 6, 5, 4, 8],
};
// The shape functions of the 8-node quadrilateral at its center: the corners, then the middle nodes
const centerWeights = [-0.25, -0.25, -0.25, -0.25, 0.5, 0.5, 0.5, 0.5];

/**
 * Function to start the import report of a file
 * @param {string} format - The format of the file
 * @returns {MeshImportReport} An empty report
 */
export function createImportReport(format) {
  return { format, skippedKeywords: [], skippedElements: [], skippedSets: [], changes: [], warnings: [] };
}

/**
 * Function to count an item in a list of the report, adding it the first time
 * @param {object[]} list - A list of the report
 * @param {object} item - The item, with its name and the line where it was found
 * @param {number} [count] - How many to add
 */
export function countSkipped(list, item, count = 1) {
  const known = list.find(
    ({ name, kind, reason }) => name === item.name && kind === item.kind && reason === item.reason,
  );
  if (known) known.count += count;
  else list.push({ line: null, ...item, count });
}

/**
 * Function to get twice the area of an element from its corners: positive when they run counter-clockwise
 * @param {number[]} corners - The corner nodes, in turn (from 0)
 * @param {ArrayLike<number>} x - The x coordinates of the nodes
 * @param {ArrayLike<number>} y - The y coordinates of the nodes
 * @returns {number} Twice the signed area
 */
export function cornerArea(corners, x, y) {
  // From the first corner, so that a mesh far from the origin keeps its digits
  const [x0, y0] = [x[corners[0]], y[corners[0]]];
  return corners.reduce((area, a, k) => {
    const b = corners[(k + 1) % corners.length];
    return area + (x[a] - x0) * (y[b] - y0) - (x[b] - x0) * (y[a] - y0);
  }, 0);
}

/**
 * Function to run an element the other way round, from the same first corner
 * @param {number[]} nodes - The nodes: the corners in turn, the middle nodes, the center
 * @returns {number[]} The same nodes in the other direction
 */
export function reverseElement(nodes) {
  // An 8-node quadrilateral is a 9-node one without its center, the last node
  return reversedOrders[nodes.length === 8 ? 9 : nodes.length]
    .slice(0, nodes.length)
    .map((position) => nodes[position]);
}

/**
 * Function to add the elements that were turned to the import report
 * @param {MeshImportReport} report - The report
 * @param {number} count - How many elements were turned
 */
export function reportReversed(report, count) {
  report.changes.push({
    type: "reversedElements",
    count,
    message: `${count} elements were listed clockwise and are now counter-clockwise.`,
  });
}

/**
 * Function to say in the console, in one line, what an import left out
 * @param {MeshImportReport} report - The report
 */
export function logImportReport(report) {
  const parts = [
    ...report.skippedElements.map(({ name, count }) => `${count} ${name}`),
    ...report.skippedSets.map(({ name, kind, reason }) => `${kind} "${name}" (${reason})`),
    ...report.skippedKeywords.map(({ name, count }) => (count > 1 ? `${name} (${count})` : name)),
  ];
  if (parts.length > 0) {
    const shown = parts.length > 8 ? [...parts.slice(0, 8), `and ${parts.length - 8} more`] : parts;
    warnLog(`Left out of the mesh, see mesh.importReport: ${shown.join(", ")}.`);
  }
  report.warnings.forEach(({ message }) => warnLog(message));
}

/**
 * Function to build the mesh of a reader. Everything counts from 0, in the order of the file
 * @param {object} input - What the reader found
 * @param {string} input.label - The kind of file, for the messages, e.g. ".inp file"
 * @param {number[]} input.x - The x coordinates of the nodes
 * @param {number[]} input.y - The y coordinates
 * @param {number[]} input.z - The z coordinates
 * @param {Array<{ shape: string, nodes: number[] }>} input.elements - The 2D elements
 * @param {number[][]} [input.lines] - The nodes of the line elements, which mark boundaries
 * @param {Map<string, number[]>} [input.lineSets] - The lines of each boundary
 * @param {Map<string, Array<[number, number]>>} [input.sideSets] - The [element, side] pairs of each boundary
 * @param {Map<string, number[]>} [input.nodeSurfaces] - Boundaries given by their nodes: the outer sides with all
 *  their nodes in the list
 * @param {Map<string, number[]>} [input.nodeSets] - The nodes of each node set
 * @param {Map<string, number[]>} [input.elementSets] - The elements of each element set
 * @param {Map<string, { components: number, values: ArrayLike<number> }>} [input.pointFields] - The point fields
 * @param {Map<string, { components: number, values: ArrayLike<number> }>} [input.cellFields] - The fields of the
 *  elements
 * @param {MeshImportReport} input.report - The import report, completed here
 * @returns {Mesh} The mesh
 * @throws {FEAScriptError} "UNSUPPORTED_MESH" for a mesh that this version cannot solve, "INVALID_INPUT" for a
 *  mesh with an element without area
 */
export function buildMesh(input) {
  const { label, report } = input;
  const lines = input.lines ?? [];
  const [x, y, z] = [[...input.x], [...input.y], input.z];
  const { shape, order } = checkElements(input);
  const corners = cornerCounts[shape];

  // Which way round: the elements of FEAScript are counter-clockwise. A clockwise one would enter the system with
  // the wrong sign
  let reversed = 0;
  const flipped = [];
  const elements = input.elements.map(({ nodes }, index) => {
    const area = cornerArea(nodes.slice(0, corners), x, y);
    if (!(Math.abs(area) > 0)) {
      throw new FEAScriptError(
        "INVALID_INPUT",
        `Element ${input.elements[index].id ?? index} of the ${label} has no area; check its nodes.`,
      );
    }
    flipped[index] = area < 0;
    if (area > 0) return nodes;
    reversed++;
    return reverseElement(nodes);
  });
  if (reversed > 0) {
    reportReversed(report, reversed);
  }

  // The nodes that the elements use, in the order of the file
  const newIndex = new Int32Array(x.length).fill(-1);
  elements.forEach((nodes) => nodes.forEach((node) => (newIndex[node] = 0)));
  const kept = [];
  for (let node = 0; node < newIndex.length; node++) {
    if (newIndex[node] === 0) newIndex[node] = kept.push(node) - 1;
  }
  if (kept.length < x.length) {
    report.changes.push({
      type: "removedNodes",
      count: x.length - kept.length,
      message: `${x.length - kept.length} nodes that no 2D element uses were removed.`,
    });
  }
  const nodesX = kept.map((node) => x[node]);
  const nodesY = kept.map((node) => y[node]);
  const pointFields = mapFields(input.pointFields, kept);

  // The center of the 8-node quadrilaterals, where their own shape functions put it, so that the geometry and the
  // fields stay the same
  let centers = 0;
  const complete = elements.map((nodes) => {
    const local = nodes.map((node) => newIndex[node]);
    if (nodes.length !== 8) return local;
    const atCenter = (values, components = 1, component = 0) =>
      local.reduce(
        (sum, node, position) => sum + centerWeights[position] * values[node * components + component],
        0,
      );
    const [centerX, centerY] = [atCenter(nodesX), atCenter(nodesY)];
    Object.values(pointFields).forEach(({ components, values }) => {
      const added = Array.from({ length: components }, (_, component) =>
        atCenter(values, components, component),
      );
      values.push(...added);
    });
    nodesX.push(centerX);
    nodesY.push(centerY);
    centers++;
    return [...local, nodesX.length - 1];
  });
  if (centers > 0) {
    report.changes.push({
      type: "addedCenterNodes",
      count: centers,
      message:
        `${centers} quadrilaterals of 8 nodes got a node at their center, after the other nodes: FEAScript has ` +
        "the 9-node quadrilateral.",
    });
  }

  // The element side between two corners. A line between two elements belongs to the last one, as for Gmsh meshes
  const sideKey = (a, b) => (a < b ? `${a}-${b}` : `${b}-${a}`);
  const sideOf = new Map();
  const outerSides = new Map();
  complete.forEach((nodes, element) => {
    for (let k = 0; k < corners; k++) {
      const key = sideKey(nodes[k], nodes[(k + 1) % corners]);
      if (sideOf.has(key)) outerSides.delete(key);
      else outerSides.set(key, [element, k]);
      sideOf.set(key, [element, k]);
    }
  });
  const sideNodes = ([element, k]) => {
    const nodes = complete[element];
    const ends = [nodes[k], nodes[(k + 1) % corners]];
    return order === "quadratic" ? [...ends, nodes[corners + k]] : ends;
  };

  /** @type {Map<string, Array<[number, number]>>} */
  const sidesByName = new Map();
  const incompleteBoundaries = {};
  const incomplete = (name, count, what) => {
    incompleteBoundaries[name] = { name, missingPairs: count };
    report.warnings.push({
      type: "incompleteBoundary",
      count,
      message: `Boundary "${name}" is incomplete: ${count} of its ${what} not on an element side.`,
    });
  };
  (input.sideSets ?? new Map()).forEach((sides, name) => {
    sidesByName.set(
      name,
      sides.map(([element, k]) => [element, flipped[element] ? corners - 1 - k : k]),
    );
  });
  (input.lineSets ?? new Map()).forEach((members, name) => {
    const found = members.map((line) => {
      const nodes = lines[line].map((node) => newIndex[node]);
      // The middle node comes second in .inp files and third in VTU files, and is never a corner, so only the pair
      // of the ends is a side
      const pairs = nodes.length === 2 ? [[0, 1]] : [[0, 1], [0, 2], [1, 2]]; // prettier-ignore
      return pairs.map(([a, b]) => sideOf.get(sideKey(nodes[a], nodes[b]))).find(Boolean);
    });
    const missing = found.filter((side) => !side).length;
    if (missing > 0) incomplete(name, missing, missing > 1 ? "line elements are" : "line elements is");
    sidesByName.set(name, found.filter(Boolean));
  });
  (input.nodeSurfaces ?? new Map()).forEach((members, name) => {
    const nodes = new Set(members.map((node) => newIndex[node]));
    const sides = [...outerSides.values()].filter((side) => sideNodes(side).every((node) => nodes.has(node)));
    sides.forEach((side) => sideNodes(side).forEach((node) => nodes.delete(node)));
    if (nodes.size > 0) incomplete(name, nodes.size, nodes.size > 1 ? "nodes are" : "nodes is");
    sidesByName.set(name, sides);
  });

  const boundaries = {};
  sidesByName.forEach((sides, name) => {
    const unique = new Map(
      sides.map(([element, k]) => [`${element}-${k}`, [element, sideNumbers[shape][k]]]),
    );
    boundaries[name] = { dimension: 1, sides: [...unique.values()] };
  });
  const nodeSets = {};
  (input.nodeSets ?? new Map()).forEach((members, name) => {
    const nodes = [...new Set(members.map((node) => newIndex[node]))].filter((node) => node >= 0);
    if (nodes.length > 0) nodeSets[name] = nodes.sort((a, b) => a - b);
    const left = new Set(members).size - nodes.length;
    if (left > 0) {
      countSkipped(
        report.skippedSets,
        { name, kind: "node set", reason: "nodes that no 2D element uses" },
        left,
      );
    }
  });
  const elementSets = {};
  (input.elementSets ?? new Map()).forEach((members, name) => {
    elementSets[name] = [...new Set(members)].sort((a, b) => a - b);
  });

  // Nodes at the same place: elements that touch without being joined, as in the output of discontinuous methods
  const places = new Set(nodesX.map((value, node) => `${value},${nodesY[node]}`));
  if (places.size < nodesX.length) {
    const count = nodesX.length - places.size;
    report.warnings.push({
      type: "coincidentNodes",
      count,
      message:
        `${count} nodes of the ${label} are at the place of another node. Elements that touch only there are not ` +
        "joined, so nothing passes between them.",
    });
  }

  const nodeOrder = nodeOrders[shape][order];
  const mesh = completeCommonStructure({
    version: 1,
    dimension: 2,
    nodes: { x: nodesX, y: nodesY, z: null },
    elementBlocks: [
      {
        type: shape,
        order,
        dimension: 2,
        connectivity: complete.map((nodes) => nodeOrder.map((position) => nodes[position])),
      },
    ],
    boundaries,
    nodeSets,
    elementSets,
  });
  mesh.incompleteBoundaries = incompleteBoundaries;
  mesh.importReport = report;
  if (input.pointFields) mesh.pointFields = pointFields;
  if (input.cellFields) mesh.cellFields = mapFields(input.cellFields);
  logImportReport(report);
  return mesh;

  /** Function to check that the elements make one flat mesh of one type, and to get that type */
  function checkElements({ elements: found }) {
    const skipped = report.skippedElements.map(({ name, count }) => `${count} ${name}`).join(", ");
    if (found.length === 0) {
      throw new FEAScriptError(
        "UNSUPPORTED_MESH",
        `The ${label} has no triangles of 3 or 6 nodes and no quadrilaterals of 4, 8 or 9 nodes` +
          `${skipped ? ` (left out: ${skipped})` : ""}; this version solves 2D meshes of these elements.`,
      );
    }
    const shapes = new Set(found.map((element) => element.shape));
    if (shapes.size > 1) {
      throw new FEAScriptError(
        "UNSUPPORTED_MESH",
        "Mixed quadrilateral and triangular meshes are not supported yet.",
      );
    }
    const [only] = shapes;
    const orders = new Set(
      found.map(({ nodes }) => (nodes.length === cornerCounts[only] ? "linear" : "quadratic")),
    );
    if (orders.size > 1) {
      throw new FEAScriptError(
        "UNSUPPORTED_MESH",
        "Mixed linear and quadratic elements in the same mesh are not supported.",
      );
    }
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    found.forEach(({ nodes }) =>
      nodes.forEach((node) =>
        [x[node], y[node], z[node]].forEach((value, axis) => {
          if (value < min[axis]) min[axis] = value;
          if (value > max[axis]) max[axis] = value;
        }),
      ),
    );
    if (max[2] - min[2] > 1e-9 * Math.max(max[0] - min[0], max[1] - min[1], 1)) {
      throw new FEAScriptError(
        "UNSUPPORTED_MESH",
        `The 2D elements of the ${label} are not in a plane (z from ${min[2]} to ${max[2]})` +
          `${
            skipped ? `, and other elements were left out (${skipped})` : ""
          }; this version solves 2D meshes ` +
          "in the xy plane.",
      );
    }
    return { shape: only, order: [...orders][0] };
  }
}

/**
 * Function to copy fields as plain arrays, in a new order of their points
 * @param {Map<string, { components: number, values: ArrayLike<number> }>} [fields] - The fields
 * @param {number[]} [kept] - The points to take, in order; without it, all of them
 * @returns {Record<string, { components: number, values: number[] }>} The fields by name
 */
function mapFields(fields = new Map(), kept) {
  return Object.fromEntries(
    [...fields].map(([name, { components, values }]) => {
      if (!kept) return [name, { components, values: Array.from(values) }];
      const mapped = [];
      kept.forEach((point) => {
        for (let c = 0; c < components; c++) mapped.push(values[point * components + c]);
      });
      return [name, { components, values: mapped }];
    }),
  );
}
