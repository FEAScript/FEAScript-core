/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2026 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

// Internal imports
import { checkOptions, readGeometry, shown } from "./geometry.js";
import { addCommonStructure } from "./meshFormat.js";
import { FEAScriptError } from "../utilities/errors.js";
import { basicLog, debugLog } from "../utilities/logging.js";

/** @import { Geometry, Mesh } from "../types.js" */

/**
 * Structured meshes: a line of 1D elements, and a quadrilateral (a rectangle, a trapezoid or any convex
 * four-sided shape) mapped from a grid of quadrilateral elements. They return the common mesh structure (see
 * meshFormat.js), the form that `model.setMesh(mesh)` takes, with `aliases`: other keys accepted for the
 * boundaries (the numeric keys of FEAScript 0.3), with a warning
 */

/**
 * Function to read the number of divisions of an edge from the mesh configuration: `divisions`, or the edge
 * length over `size`
 */
function divisionCount(length, size, divisions, label, problems) {
  if (divisions !== undefined) {
    if (!(Number.isInteger(divisions) && divisions > 0)) {
      problems.push(`${label} must be a positive integer; got ${shown(divisions)}.`);
      return 1;
    }
    return divisions;
  }
  if (!(Number.isFinite(size) && size > 0)) {
    problems.push(`size must be a positive number, the length of an element side; got ${shown(size)}.`);
    return 1;
  }
  return Math.max(1, Math.round(length / size));
}

function checkElementOrder(elementOrder, problems) {
  if (elementOrder !== "linear" && elementOrder !== "quadratic") {
    problems.push(`elementOrder must be "linear" or "quadratic"; got ${shown(elementOrder)}.`);
  }
}

/**
 * Function to generate a mesh of a line, from x = 0 to x = length, with the boundaries "left" and "right"
 * @param {number} length - The length of the domain
 * @param {object} [options] - The mesh settings
 * @param {"linear" | "quadratic"} [options.elementOrder="linear"] - "linear" (2-node) or "quadratic" (3-node)
 *  elements
 * @param {number} [options.size] - The length of the elements (rounded to a whole number of elements)
 * @param {number} [options.divisions] - The number of elements, instead of `size`
 * @returns {Mesh} The mesh, for `model.setMesh(mesh)`
 * @throws {FEAScriptError} "INVALID_INPUT" for a setting out of range
 */
export function generateLineMesh(length, { elementOrder = "linear", size, divisions } = {}) {
  const problems = [];
  if (!(Number.isFinite(length) && length > 0)) {
    problems.push(`line must be a positive number, the length of the domain; got ${shown(length)}.`);
  }
  checkElementOrder(elementOrder, problems);
  const numElements = divisionCount(length, size, divisions, "divisions", problems);
  FEAScriptError.throwIfAny("INVALID_INPUT", problems);

  const quadratic = elementOrder === "quadratic";
  const totalNodes = quadratic ? 2 * numElements + 1 : numElements + 1;
  const nodesXCoordinates = [];
  const step = length / numElements / (quadratic ? 2 : 1);
  for (let nodeIndex = 0; nodeIndex < totalNodes; nodeIndex++) {
    nodesXCoordinates.push(nodeIndex * step);
  }
  nodesXCoordinates[totalNodes - 1] = length;

  /**
   * Linear 1D elements:  1 --- 2      Quadratic 1D elements:  1--2--3
   */
  const nodalNumbering = [];
  for (let elementIndex = 0; elementIndex < numElements; elementIndex++) {
    const first = quadratic ? 2 * elementIndex + 1 : elementIndex + 1;
    nodalNumbering.push(quadratic ? [first, first + 1, first + 2] : [first, first + 1]);
  }

  // Side 0 is the left node of an element, side 1 its right node
  const boundaryElements = { left: [[0, 0]], right: [[numElements - 1, 1]] };
  debugLog("Generated node X coordinates: " + JSON.stringify(nodesXCoordinates));
  basicLog(`Generated a line mesh of ${totalNodes} nodes and ${numElements} ${elementOrder} elements`);
  return addCommonStructure({
    meshDimension: "1D",
    elementOrder,
    elementShape: "line",
    nodesXCoordinates,
    nodesYCoordinates: undefined, // A line has no y coordinates, as in 0.3
    nodalNumbering,
    boundaryElements,
    aliases: { 0: "left", 1: "right" },
    totalNodesX: totalNodes,
    totalNodesY: 1,
  });
}

/**
 * Function to map a grid of nx by ny quadrilateral elements onto a convex four-sided shape by its corners (a
 * bilinear map of the unit square), so that the rows of nodes run from the edge P0-P1 to the edge P3-P2 and the
 * columns from the edge P3-P0 to the edge P1-P2. The nodes are numbered column by column, along y first: the node
 * (ix, iy) is ix * totalNodesY + iy. The elements are numbered the same way: the element (ex, ey) is ex * ny + ey
 * @param {number[][]} corners - The corners P0, P1, P2, P3, counter-clockwise
 * @param {number} numElementsX - The number of elements along P0-P1
 * @param {number} numElementsY - The number of elements along P0-P3
 * @param {boolean} quadratic - 9-node elements instead of 4-node ones
 * @returns {object} `{ nodesXCoordinates, nodesYCoordinates, nodalNumbering, totalNodesX, totalNodesY }`, with
 *  the node numbers in nodalNumbering starting at 1
 */
function mapGrid([P0, P1, P2, P3], numElementsX, numElementsY, quadratic) {
  const totalNodesX = quadratic ? 2 * numElementsX + 1 : numElementsX + 1;
  const totalNodesY = quadratic ? 2 * numElementsY + 1 : numElementsY + 1;
  const nodesXCoordinates = new Array(totalNodesX * totalNodesY);
  const nodesYCoordinates = new Array(totalNodesX * totalNodesY);
  for (let nodeIndexX = 0; nodeIndexX < totalNodesX; nodeIndexX++) {
    const s = nodeIndexX / (totalNodesX - 1);
    for (let nodeIndexY = 0; nodeIndexY < totalNodesY; nodeIndexY++) {
      const t = nodeIndexY / (totalNodesY - 1);
      const node = nodeIndexX * totalNodesY + nodeIndexY;
      // Bilinear map of the unit square onto the shape
      nodesXCoordinates[node] =
        (1 - s) * (1 - t) * P0[0] + s * (1 - t) * P1[0] + s * t * P2[0] + (1 - s) * t * P3[0];
      nodesYCoordinates[node] =
        (1 - s) * (1 - t) * P0[1] + s * (1 - t) * P1[1] + s * t * P2[1] + (1 - s) * t * P3[1];
    }
  }

  const nodalNumbering = [];
  if (!quadratic) {
    /**
     * Linear quadrilateral elements:
     *   1 --- 3
     *   |     |
     *   0 --- 2
     */
    let rowCounter = 0;
    let columnCounter = 2;
    for (let elementIndex = 0; elementIndex < numElementsX * numElementsY; elementIndex++) {
      rowCounter += 1;
      const first = elementIndex + columnCounter - 1;
      nodalNumbering.push([first, first + 1, first + numElementsY + 1, first + numElementsY + 2]);
      if (rowCounter === numElementsY) {
        columnCounter += 1;
        rowCounter = 0;
      }
    }
  } else {
    /**
     * Quadratic quadrilateral elements:
     *   2--5--8
     *   |     |
     *   1  4  7
     *   |     |
     *   0--3--6
     */
    for (let elementIndexX = 1; elementIndexX <= numElementsX; elementIndexX++) {
      for (let elementIndexY = 1; elementIndexY <= numElementsY; elementIndexY++) {
        const element = [];
        for (let column = 1; column <= 3; column++) {
          const first = totalNodesY * (2 * elementIndexX + column - 3) + 2 * elementIndexY - 1;
          element.push(first, first + 1, first + 2);
        }
        nodalNumbering.push(element);
      }
    }
  }

  return { nodesXCoordinates, nodesYCoordinates, nodalNumbering, totalNodesX, totalNodesY };
}

/**
 * Function to generate a mesh of quadrilateral elements in a four-sided shape: a grid of nx by ny elements
 * mapped onto the shape by its corners (a bilinear map), so that the rows of nodes run from the bottom side
 * to the top side and the columns from the left side to the right side. The nodes are numbered column by
 * column, along y first
 * @param {Geometry} geometry - The geometry (see geometry.js): a rectangle, or one shape of exactly four points
 *  without holes or points
 * @param {object} [options] - The mesh settings
 * @param {"linear" | "quadratic"} [options.elementOrder="linear"] - "linear" (4-node) or "quadratic" (9-node)
 *  elements
 * @param {number} [options.size] - The length of an element side; each side of the shape is divided into
 *  round(length / size) elements, the longer of two opposite sides deciding
 * @param {[number, number]} [options.divisions] - [nx, ny], the number of elements along the bottom and the left
 *  side, instead of `size`
 * @returns {Mesh} The mesh, for `model.setMesh(mesh)`
 * @throws {FEAScriptError} "INVALID_INPUT" for a shape that is not a quadrilateral or a setting out of range
 */
export function generateQuadrilateralMesh(geometry, options) {
  checkOptions("generateQuadrilateralMesh", options, ["size", "divisions", "elementOrder"], "quadrilaterals");
  const { elementOrder = "linear", size, divisions } = options ?? {};
  const normalized = geometry?.kind ? geometry : readGeometry(geometry);
  if (normalized.kind === "blocks") return generateBlockMesh(normalized, { elementOrder, size, divisions });
  const problems = [];
  if (normalized.meshDimension !== "2D") {
    problems.push(
      "Quadrilateral elements need a 2D geometry: a rectangle, a shape of four points or blocks.",
    );
  } else {
    const shape = normalized.shapes[0];
    if (shape.points.length !== 4) {
      problems.push(
        `Quadrilateral elements need a shape of exactly 4 points in this version; the shape has ${shape.points.length}. Use elements: "triangles" for other shapes, or split the domain into quadrilateral blocks: { blocks: [...] }.`,
      );
    }
    if (normalized.holes.length > 0) {
      problems.push(
        'Quadrilateral elements cannot mesh a shape with holes in this version; use elements: "triangles".',
      );
    }
    if (normalized.points.length > 0) {
      problems.push('Quadrilateral elements cannot embed points in this version; use elements: "triangles".');
    }
  }
  checkElementOrder(elementOrder, problems);
  if (typeof size === "function") {
    problems.push(
      'size as a function of position is for elements: "triangles" in this version; give quadrilateral elements a number, or divisions: [nx, ny].',
    );
  }
  if (divisions !== undefined && !(Array.isArray(divisions) && divisions.length === 2)) {
    problems.push(`divisions must be [nx, ny] for quadrilateral elements; got ${shown(divisions)}.`);
  }
  FEAScriptError.throwIfAny("INVALID_INPUT", problems);

  // The corners, counter-clockwise from the first point: bottom side P0 to P1, right P1 to P2, top P2 to P3,
  // left P3 to P0 (the names of the sides are those of the edges, whatever their direction)
  const shape = normalized.shapes[0];
  let corners = shape.points.map((point) => point.slice());
  let names = shape.names.slice();
  const signedArea = corners.reduce((sum, [x, y], i) => {
    const [nx, ny] = corners[(i + 1) % 4];
    return sum + x * ny - nx * y;
  }, 0);
  if (signedArea < 0) {
    // Clockwise input: reverse the points so that the mapping keeps a positive Jacobian. The edge i of the
    // reversed polygon is the edge from point i + 1 to point i of the input
    corners = [corners[0], corners[3], corners[2], corners[1]];
    names = [names[3], names[2], names[1], names[0]];
  }
  // A convex check: every corner turns the same way
  for (let i = 0; i < 4; i++) {
    const [ax, ay] = corners[i];
    const [bx, by] = corners[(i + 1) % 4];
    const [cx, cy] = corners[(i + 2) % 4];
    if ((bx - ax) * (cy - by) - (by - ay) * (cx - bx) <= 0) {
      throw new FEAScriptError(
        "INVALID_INPUT",
        `Quadrilateral elements need a convex shape; the corner (${bx}, ${by}) turns inwards. Use elements: "triangles" for this shape.`,
      );
    }
  }
  const [P0, P1, P2, P3] = corners;
  const length = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
  const numElementsX = divisionCount(
    Math.max(length(P0, P1), length(P3, P2)),
    size,
    divisions?.[0],
    "divisions[0]",
    problems,
  );
  const numElementsY = divisionCount(
    Math.max(length(P1, P2), length(P0, P3)),
    size,
    divisions?.[1],
    "divisions[1]",
    problems,
  );
  FEAScriptError.throwIfAny("INVALID_INPUT", problems);

  const quadratic = elementOrder === "quadratic";
  const { nodesXCoordinates, nodesYCoordinates, nodalNumbering, totalNodesX, totalNodesY } = mapGrid(
    [P0, P1, P2, P3],
    numElementsX,
    numElementsY,
    quadratic,
  );

  // The sides of the reference element: 0 bottom, 1 left, 2 top, 3 right. The side names are the edge names of
  // the shape: edge 0 (P0 to P1) is the bottom, edge 1 the right, edge 2 the top and edge 3 the left
  const sideNames = { 0: names[0], 3: names[1], 2: names[2], 1: names[3] };
  const boundaryElements = {};
  normalized.boundaryNames.forEach((name) => {
    boundaryElements[name] = [];
  });
  for (let elementIndexX = 0; elementIndexX < numElementsX; elementIndexX++) {
    for (let elementIndexY = 0; elementIndexY < numElementsY; elementIndexY++) {
      const elementIndex = elementIndexX * numElementsY + elementIndexY;
      if (elementIndexY === 0) boundaryElements[sideNames[0]].push([elementIndex, 0]);
      if (elementIndexX === 0) boundaryElements[sideNames[1]].push([elementIndex, 1]);
      if (elementIndexY === numElementsY - 1) boundaryElements[sideNames[2]].push([elementIndex, 2]);
      if (elementIndexX === numElementsX - 1) boundaryElements[sideNames[3]].push([elementIndex, 3]);
    }
  }

  debugLog("Generated node X coordinates: " + JSON.stringify(nodesXCoordinates));
  debugLog("Generated node Y coordinates: " + JSON.stringify(nodesYCoordinates));
  basicLog(
    `Generated a quadrilateral mesh of ${nodesXCoordinates.length} nodes and ${nodalNumbering.length} ${elementOrder} elements (${numElementsX} by ${numElementsY})`,
  );
  return addCommonStructure({
    meshDimension: "2D",
    elementOrder,
    elementShape: "quad",
    nodesXCoordinates,
    nodesYCoordinates,
    nodalNumbering,
    boundaryElements,
    aliases: { ...normalized.aliases },
    totalNodesX,
    totalNodesY,
  });
}

/**
 * Function to generate a mesh of quadrilateral elements in a domain made of blocks (see readBlocks in
 * geometry.js): each block is meshed as a four-sided shape (see generateQuadrilateralMesh), and the nodes of the
 * edges the blocks share are merged, so that the mesh is conforming. Two blocks that share an edge have the same
 * number of elements along it, and so do the opposite edges of a block: these edges form chains through the
 * domain, each with one number of elements
 * @param {object} geometry - The normalized geometry, of kind "blocks"
 * @param {object} options - The mesh settings
 * @param {"linear" | "quadratic"} options.elementOrder - The element order
 * @param {number} [options.size] - The length of an element side; each chain of edges takes the largest
 *  round(length / size) of its edges
 * @param {Array} [options.divisions] - [nx, ny] for every block, or a list of one [nx, ny] per block: the number
 *  of elements along the edges P0-P1 and P0-P3 of the block (its first edge and its last, counter-clockwise)
 * @returns {Mesh} The mesh, for `model.setMesh(mesh)`
 * @throws {FEAScriptError} "INVALID_INPUT" for divisions that do not match along shared edges, or a setting out
 *  of range
 */
function generateBlockMesh(geometry, { elementOrder, size, divisions }) {
  const blocks = geometry.blocks;
  const problems = [];
  checkElementOrder(elementOrder, problems);
  if (typeof size === "function") {
    problems.push(
      'size as a function of position is for elements: "triangles" in this version; give quadrilateral blocks a number, or divisions.',
    );
  }
  const isPair = (value) => Array.isArray(value) && value.length === 2 && !Array.isArray(value[0]);
  let blockDivisions = null;
  if (divisions !== undefined) {
    if (isPair(divisions)) {
      blockDivisions = blocks.map(() => divisions);
    } else if (Array.isArray(divisions) && divisions.length === blocks.length && divisions.every(isPair)) {
      blockDivisions = divisions;
    } else {
      problems.push(
        `divisions must be [nx, ny] for every block, or a list of ${
          blocks.length
        } pairs [nx, ny], one per block; got ${shown(divisions)}.`,
      );
    }
  }
  FEAScriptError.throwIfAny("INVALID_INPUT", problems);

  // The edges of block b: 4 b + i, edge i from corner i to corner i + 1. Edges 0 and 2 of a block take nx
  // elements, edges 1 and 3 take ny. Join, in chains, the opposite edges of each block and the shared edges
  const edgeCount = 4 * blocks.length;
  const parent = Array.from({ length: edgeCount }, (_, i) => i);
  const find = (i) => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  };
  const join = (i, j) => {
    parent[find(i)] = find(j);
  };
  blocks.forEach((block, b) => {
    join(4 * b, 4 * b + 2);
    join(4 * b + 1, 4 * b + 3);
    block.neighbours.forEach((neighbour, i) => {
      if (neighbour) join(4 * b + i, 4 * neighbour.block + neighbour.edge);
    });
  });
  const edgeText = (e) => {
    const block = blocks[Math.floor(e / 4)];
    const i = e % 4;
    const [ax, ay] = block.corners[i];
    const [bx, by] = block.corners[(i + 1) % 4];
    return `the edge of ${block.label} from (${ax}, ${ay}) to (${bx}, ${by})`;
  };

  // The number of elements of each chain
  const chainCount = new Map();
  const chainEdge = new Map();
  for (let e = 0; e < edgeCount; e++) {
    const b = Math.floor(e / 4);
    const i = e % 4;
    const root = find(e);
    let count;
    if (blockDivisions) {
      count = blockDivisions[b][i % 2];
      if (!(Number.isInteger(count) && count > 0)) {
        if (i < 2) {
          problems.push(
            `divisions${
              divisions === blockDivisions ? `[${b}]` : ""
            }[${i}] must be a positive integer; got ${shown(count)}.`,
          );
        }
        continue;
      }
      if (chainCount.has(root) && chainCount.get(root) !== count) {
        if (i < 2) {
          problems.push(
            `${edgeText(e)} has ${count} elements, but ${edgeText(
              chainEdge.get(root),
            )}, which must have as many (they are opposite edges of a block or a shared edge, or joined through them), has ${chainCount.get(
              root,
            )}.`,
          );
        }
        continue;
      }
      if (!chainCount.has(root)) {
        chainCount.set(root, count);
        chainEdge.set(root, e);
      }
    } else {
      const [ax, ay] = blocks[b].corners[i];
      const [bx, by] = blocks[b].corners[(i + 1) % 4];
      count = divisionCount(Math.hypot(bx - ax, by - ay), size, undefined, "", problems);
      chainCount.set(root, Math.max(chainCount.get(root) ?? 0, count));
    }
  }
  FEAScriptError.throwIfAny("INVALID_INPUT", [...new Set(problems)]);

  // Mesh each block, then merge the nodes of the shared edges
  const quadratic = elementOrder === "quadratic";
  const X = [];
  const Y = [];
  const elements = [];
  const grids = blocks.map((block, b) => {
    const nx = chainCount.get(find(4 * b));
    const ny = chainCount.get(find(4 * b + 1));
    const grid = mapGrid(block.corners, nx, ny, quadratic);
    const offset = X.length;
    X.push(...grid.nodesXCoordinates);
    Y.push(...grid.nodesYCoordinates);
    const firstElement = elements.length;
    grid.nodalNumbering.forEach((element) => elements.push(element.map((node) => offset + node - 1)));
    return { ...grid, nx, ny, offset, firstElement };
  });

  // The nodes of edge i of block b, in the direction of the edge
  const edgeNodes = (b, i) => {
    const { totalNodesX: TX, totalNodesY: TY, offset } = grids[b];
    const nodes = [];
    if (i === 0) for (let ix = 0; ix < TX; ix++) nodes.push(offset + ix * TY);
    if (i === 1) for (let iy = 0; iy < TY; iy++) nodes.push(offset + (TX - 1) * TY + iy);
    if (i === 2) for (let ix = TX - 1; ix >= 0; ix--) nodes.push(offset + ix * TY + TY - 1);
    if (i === 3) for (let iy = TY - 1; iy >= 0; iy--) nodes.push(offset + iy);
    return nodes;
  };
  const nodeParent = Array.from({ length: X.length }, (_, i) => i);
  const findNode = (i) => {
    while (nodeParent[i] !== i) {
      nodeParent[i] = nodeParent[nodeParent[i]];
      i = nodeParent[i];
    }
    return i;
  };
  const joinNodes = (i, j) => {
    const a = findNode(i);
    const c = findNode(j);
    if (a !== c) nodeParent[Math.max(a, c)] = Math.min(a, c);
  };
  blocks.forEach((block, b) => {
    block.neighbours.forEach((neighbour, i) => {
      if (!neighbour || neighbour.block < b) return;
      // Both blocks are counter-clockwise, so a shared edge runs one way in one block and the other way in the
      // other
      const mine = edgeNodes(b, i);
      const theirs = edgeNodes(neighbour.block, neighbour.edge);
      mine.forEach((node, k) => joinNodes(node, theirs[theirs.length - 1 - k]));
    });
  });
  // Corners that blocks share without sharing an edge there (blocks that only touch at a corner)
  const cornerNode = new Map();
  blocks.forEach((block, b) => {
    const { totalNodesX: TX, totalNodesY: TY, offset } = grids[b];
    const nodes = [offset, offset + (TX - 1) * TY, offset + TX * TY - 1, offset + TY - 1];
    block.corners.forEach(([x, y], i) => {
      const key = `${x},${y}`;
      if (cornerNode.has(key)) joinNodes(cornerNode.get(key), nodes[i]);
      else cornerNode.set(key, nodes[i]);
    });
  });

  // Number the merged nodes in the order they first appear
  const number = new Array(X.length).fill(-1);
  const nodesXCoordinates = [];
  const nodesYCoordinates = [];
  for (let i = 0; i < X.length; i++) {
    const root = findNode(i);
    if (number[root] === -1) {
      number[root] = nodesXCoordinates.length;
      nodesXCoordinates.push(X[root]);
      nodesYCoordinates.push(Y[root]);
    }
    number[i] = number[root];
  }
  const nodalNumbering = elements.map((element) => element.map((node) => number[node] + 1));

  // The outer edges, by name: sides of the reference element 0 bottom (edge 0), 1 left (edge 3), 2 top (edge 2)
  // and 3 right (edge 1)
  const boundaryElements = {};
  geometry.boundaryNames.forEach((name) => {
    boundaryElements[name] = [];
  });
  grids.forEach(({ nx, ny, firstElement }, b) => {
    const names = blocks[b].names;
    for (let ex = 0; ex < nx; ex++) {
      for (let ey = 0; ey < ny; ey++) {
        const element = firstElement + ex * ny + ey;
        if (ey === 0 && names[0] !== null) boundaryElements[names[0]].push([element, 0]);
        if (ex === 0 && names[3] !== null) boundaryElements[names[3]].push([element, 1]);
        if (ey === ny - 1 && names[2] !== null) boundaryElements[names[2]].push([element, 2]);
        if (ex === nx - 1 && names[1] !== null) boundaryElements[names[1]].push([element, 3]);
      }
    }
  });

  basicLog(
    `Generated a quadrilateral mesh of ${nodesXCoordinates.length} nodes and ${nodalNumbering.length} ${elementOrder} elements in ${blocks.length} blocks`,
  );
  return addCommonStructure({
    meshDimension: "2D",
    elementOrder,
    elementShape: "quad",
    nodesXCoordinates,
    nodesYCoordinates,
    nodalNumbering,
    boundaryElements,
    aliases: {},
    totalNodesX: nodesXCoordinates.length,
    totalNodesY: nodesXCoordinates.length,
  });
}
