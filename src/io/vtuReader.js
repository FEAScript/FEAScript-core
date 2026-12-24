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
 * The VTK cell types that are read. The nodes of a cell come as buildMesh takes them (the corners, the middle
 * nodes, the center), except in a pixel, whose corners run row by row. The Lagrange cells (68 to 70) of order 1
 * and 2 have the same order of nodes
 */
const triangle = { shape: "triangle", nodeCounts: [3, 6] };
const quadrilateral = { shape: "quadrilateral", nodeCounts: [4, 8, 9] };
const usedCells = {
  5: triangle,
  7: { nodeCounts: [3, 4] }, // A polygon of 3 or 4 corners
  8: { ...quadrilateral, order: [0, 1, 3, 2] },
  9: quadrilateral,
  22: triangle,
  23: quadrilateral,
  28: quadrilateral,
  69: triangle,
  70: quadrilateral,
};
const lineCells = [3, 4, 21, 68];
/** The names and dimensions of the other common cell types, for the import report */
const cellNames = {
  1: ["points", 0],
  2: ["point groups", 0],
  6: ["triangle strips", 2],
  7: ["polygons", 2],
  10: ["4-node tetrahedra", 3],
  11: ["voxels", 3],
  12: ["8-node hexahedra", 3],
  13: ["6-node prisms", 3],
  14: ["5-node pyramids", 3],
  24: ["10-node tetrahedra", 3],
  25: ["20-node hexahedra", 3],
  26: ["15-node prisms", 3],
  27: ["13-node pyramids", 3],
  29: ["27-node hexahedra", 3],
  34: ["7-node triangles", 2],
  42: ["polyhedra", 3],
  69: ["Lagrange triangles of order 3 or more", 2],
  70: ["Lagrange quadrilaterals of order 3 or more", 2],
  71: ["Lagrange tetrahedra", 3],
  72: ["Lagrange hexahedra", 3],
};

/** How to read each number type of VTK: its size in bytes, and the method of DataView */
const numberTypes = {
  Int8: [1, "getInt8"],
  UInt8: [1, "getUint8"],
  Int16: [2, "getInt16"],
  UInt16: [2, "getUint16"],
  Int32: [4, "getInt32"],
  UInt32: [4, "getUint32"],
  Int64: [8, "getBigInt64"],
  UInt64: [8, "getBigUint64"],
  Float32: [4, "getFloat32"],
  Float64: [8, "getFloat64"],
};

const damaged = (what) => new FEAScriptError("INVALID_INPUT", `The VTU file is damaged: ${what}`);

/**
 * Function to read a VTK XML unstructured grid (.vtu) into the common mesh structure, with its point and cell
 * fields. The data can be ASCII, base64 or raw, inside the arrays or appended, plain or compressed with zlib.
 *
 * VTU has no named boundaries. Line cells mark them, with the integer cell arrays: an array of only 0 and 1 names
 * the boundary of the lines with 1, and any other array gives one boundary per value, "<array> <value>". The same
 * arrays give the element sets, and the integer point arrays of 0 and 1 the node sets
 * @param {FileSource} source - The file
 * @returns {Promise<Mesh>} The mesh
 */
export async function readVtuMesh(source) {
  const report = createImportReport("vtu");
  const file = parseXml(await source.bytes());
  if (!file.root) {
    throw new FEAScriptError(
      "INVALID_INPUT",
      "This file is not a VTK XML file: it has no <VTKFile> element.",
    );
  }
  if (file.root.type !== "UnstructuredGrid") {
    throw new FEAScriptError(
      "UNSUPPORTED_MESH",
      `This VTK file holds a ${
        file.root.type ?? "dataset without a type"
      }; this reader takes an UnstructuredGrid (.vtu).`,
    );
  }
  if (!file.closed) throw damaged("it ends before </UnstructuredGrid>. It may be cut off; save it again.");
  if (file.appended?.encoding === "raw" && source.isText) {
    throw new FEAScriptError(
      "INVALID_INPUT",
      "This VTU file has raw binary data, which is lost when it is read as text. Give importMesh the File, or in " +
        'Node.js the bytes: importMesh(fs.readFileSync("mesh.vtu"), { format: "vtu" }).',
    );
  }
  const pieces = file.pieces.filter((piece) => Number(piece.attributes.NumberOfCells) > 0);
  if (pieces.length > 1) {
    throw new FEAScriptError(
      "UNSUPPORTED_MESH",
      `The VTU file has ${pieces.length} pieces, which are not joined at their common nodes. Merge them first, e.g. ` +
        "with the Clean to Grid filter of ParaView.",
    );
  }
  const [piece] = pieces;
  if (!piece) throw new FEAScriptError("UNSUPPORTED_MESH", "The VTU file has no cells.");
  file.fieldData.forEach((array) => {
    countSkipped(report.skippedKeywords, {
      name: `<FieldData> ${array.Name ?? ""}`.trim(),
      line: array.line,
    });
  });

  const pointCount = Number(piece.attributes.NumberOfPoints);
  const cellCount = Number(piece.attributes.NumberOfCells);
  const read = (array, count, what) => readArray(file, array, count, what);
  const cellArray = (name) => {
    const array = piece.arrays.Cells?.find((candidate) => candidate.Name === name);
    if (!array) throw damaged(`<Cells> has no array "${name}".`);
    return array;
  };
  const [pointsArray] = piece.arrays.Points ?? [];
  if (!pointsArray) throw damaged("it has no <Points>.");
  const points = await read(pointsArray, 3 * pointCount, "the points");
  const offsets = await read(cellArray("offsets"), cellCount, "the cell offsets");
  const types = await read(cellArray("types"), cellCount, "the cell types");
  const connectivity = await read(cellArray("connectivity"), offsets[cellCount - 1], "the cell nodes");

  // The cells: the 2D elements, and the lines that mark boundaries, each with its cell number
  const elements = [];
  const elementCells = [];
  const lines = [];
  const lineCellsOf = [];
  for (let cell = 0; cell < cellCount; cell++) {
    const nodes = Array.from(connectivity.slice(cell === 0 ? 0 : offsets[cell - 1], offsets[cell]));
    if (nodes.some((node) => !(node >= 0 && node < pointCount))) {
      throw damaged(`cell ${cell} has a node outside 0 to ${pointCount - 1}.`);
    }
    const type = types[cell];
    const used = usedCells[type];
    if (used?.nodeCounts.includes(nodes.length)) {
      elements.push({
        id: cell,
        shape: used.shape ?? (nodes.length === 3 ? "triangle" : "quadrilateral"),
        nodes: used.order ? used.order.map((position) => nodes[position]) : nodes,
      });
      elementCells.push(cell);
    } else if (type === 4) {
      // A polyline: one line per segment
      for (let k = 1; k < nodes.length; k++) {
        lines.push([nodes[k - 1], nodes[k]]);
        lineCellsOf.push(cell);
      }
    } else if (lineCells.includes(type) && (nodes.length === 2 || nodes.length === 3)) {
      lines.push(nodes);
      lineCellsOf.push(cell);
    } else {
      const [name, dimension] = cellNames[type] ?? [`VTK type ${type}`, null];
      countSkipped(report.skippedElements, { name, dimension });
    }
  }

  const { fields: pointFields, integers: pointIntegers } = await readFields("PointData", pointCount);
  const { fields: allCells, integers: cellIntegers } = await readFields("CellData", cellCount);
  const cellFields = new Map(
    [...allCells].map(([name, { components, values }]) => [
      name,
      {
        components,
        values: elementCells.flatMap((cell) =>
          Array.from(values.slice(cell * components, (cell + 1) * components)),
        ),
      },
    ]),
  );

  const nodeSets = new Map();
  pointIntegers.forEach((values, name) => {
    if (isFlag(values)) nodeSets.set(name, indicesOf(values, 1));
  });
  const lineSets = new Map();
  const elementSets = new Map();
  const marked = new Set();
  cellIntegers.forEach((values, name) => {
    const flag = isFlag(values);
    // As many values as cells: a numbering of the cells, not groups of them
    if (!flag && new Set(values).size === cellCount) {
      countSkipped(
        report.skippedSets,
        { name, kind: "cell array", reason: "it numbers the cells, so it gives no sets" },
        cellCount,
      );
      return;
    }
    const collect = (cells, sets, mark) =>
      cells.forEach((cell, index) => {
        const value = values[cell];
        if (flag && value !== 1) return;
        const key = flag ? name : `${name} ${value}`;
        if (!sets.has(key)) sets.set(key, []);
        sets.get(key).push(index);
        mark?.add(index);
      });
    collect(lineCellsOf, lineSets, marked);
    collect(elementCells, elementSets);
  });
  if (lines.length > marked.size) {
    countSkipped(
      report.skippedElements,
      { name: "lines that no integer cell array marks", dimension: 1 },
      lines.length - marked.size,
    );
  }
  if (lines.length > 0) {
    report.changes.push({
      type: "linesAsBoundaries",
      count: lines.length,
      message: `${lines.length} line cells only mark boundaries, by the integer cell arrays.`,
    });
  }

  const axis = (component) => Array.from({ length: pointCount }, (_, point) => points[3 * point + component]);
  const [x, y, z] = [axis(0), axis(1), axis(2)];
  if (![x, y, z].every((values) => values.every(Number.isFinite))) {
    throw damaged("a point has a coordinate that is not a number.");
  }
  return buildMesh({
    label: "VTU file",
    x,
    y,
    z,
    elements,
    lines,
    lineSets,
    nodeSets,
    elementSets,
    pointFields,
    cellFields,
    report,
  });

  /** Function to read the point or cell arrays: all of them as fields, and the integer ones of one component */
  async function readFields(group, count) {
    const fields = new Map();
    const integers = new Map();
    for (const array of piece.arrays[group] ?? []) {
      const name = array.Name ?? `${group} ${fields.size + 1}`;
      if (!Object.hasOwn(numberTypes, array.type)) {
        countSkipped(report.skippedKeywords, {
          name: `<${group}> ${name} (${array.type})`,
          line: array.line,
        });
        continue;
      }
      const components = Number(array.NumberOfComponents ?? 1) || 1;
      const values = await read(array, components * count, `the array "${name}"`);
      fields.set(name, { components, values });
      if (components === 1 && /Int/.test(array.type)) integers.set(name, values);
    }
    return { fields, integers };
  }
}

const isFlag = (values) => values.every((value) => value === 0 || value === 1) && values.includes(1);
const indicesOf = (values, wanted) => Array.from(values.keys()).filter((index) => values[index] === wanted);

/**
 * Function to read the elements of a VTK XML file that hold the grid. Browsers have an XML parser, but Node.js and web
 * workers do not, and none takes raw appended data
 * @param {Uint8Array} bytes - The file
 * @returns {object} The `root` attributes, the `pieces` with their arrays, the `fieldData`, the `appended` data
 *  and whether the grid is `closed`
 */
function parseXml(bytes) {
  // One character per byte, so that a position in the text is a position in the file, also for raw data
  const text = new TextDecoder("latin1").decode(bytes);
  const file = { bytes, text, root: null, pieces: [], fieldData: [], appended: null, closed: false };
  const tags = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<(\/?)([A-Za-z_][\w.:-]*)((?:[^<>"']|"[^"]*"|'[^']*')*)>/g;
  let piece = null;
  let group = null;
  let array = null;
  let nested = 0;
  let line = 1;
  let lineStart = 0;
  for (let match = tags.exec(text); match; match = tags.exec(text)) {
    const [, closing, name] = match;
    if (!name) continue;
    if (closing) {
      if (array && nested > 0) {
        if (--nested === 0) array.textStart = tags.lastIndex;
      } else if ((name === "DataArray" || name === "Array") && array) {
        array.content += text.slice(array.textStart, match.index);
        array = null;
      } else if (name === group) group = null;
      else if (name === "Piece") piece = null;
      else if (name === "UnstructuredGrid") file.closed = true;
      continue;
    }
    for (
      let at = text.indexOf("\n", lineStart);
      at !== -1 && at < match.index;
      at = text.indexOf("\n", at + 1)
    ) {
      line++;
      lineStart = at + 1;
    }
    const attributes = readAttributes(bytes, match);
    const selfClosing = /\/\s*$/.test(match[3]);
    if (array) {
      // Elements inside an array, such as the <InformationKey> of VTK, are not part of its numbers
      if (nested === 0) array.content += text.slice(array.textStart, match.index);
      if (!selfClosing) nested++;
      else if (nested === 0) array.textStart = tags.lastIndex;
      continue;
    }
    if (name === "VTKFile") file.root = attributes;
    else if (name === "Piece") file.pieces.push((piece = { attributes, arrays: {} }));
    else if (["FieldData", "PointData", "CellData", "Points", "Cells"].includes(name) && !selfClosing) {
      group = name;
    } else if (name === "DataArray" || name === "Array") {
      const found = { ...attributes, line, content: "", textStart: tags.lastIndex };
      if (group === "FieldData") file.fieldData.push(found);
      else if (piece && group) (piece.arrays[group] ??= []).push(found);
      if (!selfClosing) array = found;
    } else if (name === "AppendedData") {
      // The data starts after an underscore, and raw data can hold anything, so nothing after it is parsed
      file.appended = {
        encoding: attributes.encoding ?? "raw",
        start: text.indexOf("_", tags.lastIndex) + 1,
      };
      break;
    }
  }
  // The start of each appended array: base64 data has no length of its own before it is decoded
  if (file.appended) {
    const end = text.lastIndexOf("</AppendedData>");
    file.appended.end = end > file.appended.start ? end : text.length;
    file.appended.offsets = file.pieces
      .flatMap(({ arrays }) => Object.values(arrays).flat())
      .concat(file.fieldData)
      .filter((found) => found.format === "appended")
      .map((found) => Number(found.offset))
      .sort((a, b) => a - b);
  }
  return file;
}

/** Function to read the attributes of a tag, in UTF-8 and without XML entities */
function readAttributes(bytes, match) {
  const inUtf8 = new TextDecoder().decode(bytes.subarray(match.index, match.index + match[0].length));
  const entities = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
  const attributes = {};
  for (const [, name, inDouble, inSingle] of inUtf8.matchAll(/([\w.:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
    attributes[name] = (inDouble ?? inSingle).replace(
      /&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi,
      (all, decimal, hex, entity) =>
        decimal || hex
          ? String.fromCodePoint(parseInt(decimal ?? hex, decimal ? 10 : 16))
          : entities[entity] ?? all,
    );
  }
  return attributes;
}

/**
 * Function to read the numbers of a data array
 * @param {object} file - The file, from parseXml
 * @param {object} array - The array: its attributes and its place in the file
 * @param {number} count - How many numbers it must have
 * @param {string} what - What the array holds, for the messages
 * @returns {Promise<number[]>} The numbers
 */
async function readArray(file, array, count, what) {
  const { root, text, bytes, appended } = file;
  let values;
  if ((array.format ?? "ascii") === "ascii") {
    const content = array.content.trim();
    values = content === "" ? [] : content.split(/\s+/).map(readAsciiNumber);
  } else {
    if (!Object.hasOwn(numberTypes, array.type))
      throw damaged(`${what} have the unknown type ${array.type}.`);
    let data;
    if (array.format === "binary") data = decodeBase64(array.content, what);
    else if (array.format === "appended" && appended) {
      const offset = Number(array.offset);
      const start = appended.start + offset;
      const next = appended.offsets.find((other) => other > offset);
      if (appended.encoding === "raw") data = bytes.subarray(start);
      else {
        const end = next === undefined ? appended.end : appended.start + next;
        data = decodeBase64(text.slice(start, end), what);
      }
    } else throw damaged(`${what} have no data (format "${array.format}").`);
    values = readBinaryNumbers(await readBlocks(data, root, what), array.type, root.byte_order);
  }
  if (values.length < count || (values.length > count && count > 0)) {
    throw damaged(
      `${what} have ${values.length} numbers in place of ${count}. It may be cut off; save it again.`,
    );
  }
  return values;
}

function readAsciiNumber(text) {
  const infinite = /^([+-]?)inf/i.exec(text);
  return infinite ? (infinite[1] === "-" ? -Infinity : Infinity) : Number(text);
}

/** Function to decode base64 text. The header and the data can be two texts one after the other, each with "=" */
function decodeBase64(text, what) {
  try {
    const parts = (text.replace(/\s+/g, "").match(/[^=]+=*/g) ?? []).map((part) => atob(part));
    const bytes = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
    let at = 0;
    parts.forEach((part) => {
      for (let k = 0; k < part.length; k++) bytes[at++] = part.charCodeAt(k);
    });
    return bytes;
  } catch {
    throw damaged(`${what} are not valid base64 data.`);
  }
}

/**
 * Function to get the bytes of an array from its data, which starts with a header: the number of bytes, or for
 * compressed data the number of blocks, the size of a block, the size of the last block if it is smaller, and the
 * compressed size of each block
 */
async function readBlocks(data, root, what) {
  const [size, method] = numberTypes[root.header_type ?? "UInt32"] ?? numberTypes.UInt32;
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const cutOff = () => damaged(`${what} end too early. It may be cut off; save it again.`);
  const header = (position) => {
    if ((position + 1) * size > data.length) throw cutOff();
    return Number(view[method](position * size, root.byte_order !== "BigEndian"));
  };
  const slice = (start, length) => {
    if (start + length > data.length) throw cutOff();
    return data.subarray(start, start + length);
  };
  if (!root.compressor) return slice(size, header(0));
  if (root.compressor !== "vtkZLibDataCompressor") {
    throw new FEAScriptError(
      "UNSUPPORTED_MESH",
      `The VTU file is compressed with ${root.compressor}. Save it with zlib or without compression.`,
    );
  }
  if (typeof DecompressionStream === "undefined") {
    throw new FEAScriptError(
      "UNSUPPORTED_MESH",
      "The VTU file is compressed, and this browser has no DecompressionStream. Save it without compression.",
    );
  }
  const blockCount = header(0);
  // Read the header first: a damaged count must not start a very long loop
  if ((3 + blockCount) * size > data.length) throw cutOff();
  let start = (3 + blockCount) * size;
  const compressed = [];
  for (let block = 0; block < blockCount; block++) {
    const length = header(3 + block);
    compressed.push(slice(start, length));
    start += length;
  }
  let blocks;
  try {
    blocks = await Promise.all(compressed.map(inflate));
  } catch {
    throw damaged(`${what} cannot be decompressed.`);
  }
  const bytes = new Uint8Array(blocks.reduce((sum, block) => sum + block.length, 0));
  let at = 0;
  blocks.forEach((block) => {
    bytes.set(block, at);
    at += block.length;
  });
  return bytes;
}

async function inflate(block) {
  const stream = new Blob([block]).stream().pipeThrough(new DecompressionStream("deflate"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function readBinaryNumbers(bytes, type, byteOrder) {
  const [size, method] = numberTypes[type];
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const littleEndian = byteOrder !== "BigEndian";
  return Array.from({ length: Math.floor(bytes.length / size) }, (_, index) =>
    Number(view[method](index * size, littleEndian)),
  );
}
