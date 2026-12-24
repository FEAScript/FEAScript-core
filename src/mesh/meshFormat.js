/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2027 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

// Internal imports
import { getBoundarySides } from "../elements/basisFunctions.js";
import { shown } from "./geometry.js";
import { FEAScriptError } from "../utilities/errors.js";
import { basicLog } from "../utilities/logging.js";

/**
 * The common mesh structure, returned by every mesher and reader and taken by `model.setMesh(mesh)`:
 *
 *  {
 *    version: 1,
 *    dimension: 2,                                  // 1 or 2 (3 is reserved; 0.5.0 solves 1D and 2D)
 *    nodes: { x: [...], y: [...], z: null },         // y is null in 1D, z is null in 1D and 2D
 *    elementBlocks: [                               // the domain elements, one block per element type
 *      { type: "triangle", order: "quadratic", dimension: 2, connectivity: [[n0, n1, ...], ...] },
 *    ],
 *    boundaries: {                                  // keyed by name, e.g. "inlet"
 *      inlet: { dimension: 1, sides: [[element, side], ...], nodes: [n, ...] },
 *    },
 *    nodeSets: { name: [n, ...] },
 *    elementSets: { name: [element, ...] },
 *  }
 *
 * Every index is 0-based: a node is its position in nodes.x, an element its position in the element blocks
 * taken one after another. A boundary has the dimension of an element side: edges (1) of 2D elements, points (0)
 * of 1D elements, and later faces (2) of 3D elements. Its `sides` are the element sides on it, its `nodes` the
 * nodes of those sides, in increasing order.
 *
 * The element types, with the local node order of `connectivity` and the sides of the reference element (the
 * reference coordinates are (ksi) or (ksi, eta), from 0 to 1):
 *
 *  line, linear (2 nodes)       0 --- 1                       sides: 0 = node 0, 1 = node 1
 *  line, quadratic (3 nodes)    0 -- 1 -- 2                   sides: 0 = node 0, 1 = node 2
 *
 *  quadrilateral, linear        1 --- 3       quadratic       2 -- 5 -- 8
 *  (4 nodes)                    |     |       (9 nodes)       |         |
 *                               0 --- 2                       1    4    7
 *                                                             |         |
 *                                                             0 -- 3 -- 6
 *   sides: 0 bottom (eta = 0), 1 left (ksi = 0), 2 top (eta = 1), 3 right (ksi = 1)
 *
 *  triangle, linear             1             quadratic       2
 *  (3 nodes)                    | \           (6 nodes)       | \
 *                               |   \                         1   4
 *                               0 --- 2                       |     \
 *                                                             0--3--5
 *   sides: 0 bottom (eta = 0), 1 left (ksi = 0), 2 the hypotenuse
 *
 * Tetrahedra and hexahedra will follow with 3D. Readers leave out elements of other types.
 *
 * The fields of FEAScript 0.4 (nodesXCoordinates, nodesYCoordinates, nodalNumbering with nodes numbered from 1,
 * boundaryElements, meshDimension, elementOrder, elementShape) stay on the mesh object, made from the common
 * structure, so code written for 0.4 keeps working. They are deprecated and will be removed in 0.7.0 at the
 * earliest.
 */

/** The version of the mesh format, kept in saved meshes so that they can be read by later versions */
export const MESH_FORMAT_VERSION = 1;

/**
 * The element types: their dimension, and their number of nodes by order
 */
export const ELEMENT_TYPES = {
  line: { dimension: 1, nodeCount: { linear: 2, quadratic: 3 }, shape: "line" },
  triangle: { dimension: 2, nodeCount: { linear: 3, quadratic: 6 }, shape: "triangle" },
  quadrilateral: { dimension: 2, nodeCount: { linear: 4, quadratic: 9 }, shape: "quad" },
};

/** The element type of an elementShape of FEAScript 0.4 */
const typeOfShape = { line: "line", triangle: "triangle", quad: "quadrilateral" };

/**
 * Function to tell whether a mesh object has the common structure
 * @param {object} mesh - A mesh object
 * @returns {boolean} True when it has elementBlocks and nodes
 */
export function hasCommonStructure(mesh) {
  return Array.isArray(mesh?.elementBlocks) && mesh.nodes !== undefined && mesh.nodes !== null;
}

/**
 * Function to get the nodes of the element sides on a boundary, in increasing order
 * @param {Array<Array<number>>} connectivity - The element nodes (0-based)
 * @param {Array<[number, number]>} sides - The [element, side] pairs
 * @param {object} sideNodes - For each side number, its local nodes
 * @returns {number[]} The nodes (0-based)
 */
function nodesOfSides(connectivity, sides, sideNodes) {
  const nodes = new Set();
  sides.forEach(([element, side]) => {
    sideNodes[side].forEach((localNode) => nodes.add(connectivity[element][localNode]));
  });
  return [...nodes].sort((a, b) => a - b);
}

/**
 * Function to add the common structure to a mesh object with the fields of FEAScript 0.4. The fields of 0.4 are
 * kept as they are; the coordinate arrays are shared, not copied
 * @param {object} mesh - The mesh object, with nodesXCoordinates, nodalNumbering (from 1), boundaryElements,
 *  meshDimension, elementOrder and elementShape
 * @param {object} [sets] - Named sets of the mesh
 * @param {Record<string, number[]>} [sets.nodeSets] - Nodes by set name (0-based)
 * @param {Record<string, number[]>} [sets.elementSets] - Elements by set name (0-based)
 * @returns {object} The same mesh object, with the common structure added
 */
export function addCommonStructure(mesh, { nodeSets, elementSets } = {}) {
  const dimension = mesh.meshDimension === "1D" ? 1 : 2;
  const shape = mesh.elementShape ?? (dimension === 1 ? "line" : "quad");
  const type = typeOfShape[shape];
  const order = mesh.elementOrder ?? "linear";
  const connectivity = mesh.nodalNumbering.map((element) => element.map((node) => node - 1));
  const sideNodes = getBoundarySides(mesh.meshDimension, order, shape);

  const boundaries = {};
  Object.entries(mesh.boundaryElements).forEach(([name, sides]) => {
    boundaries[name] = {
      dimension: dimension - 1,
      sides,
      nodes: nodesOfSides(connectivity, sides, sideNodes),
    };
  });

  mesh.version = MESH_FORMAT_VERSION;
  mesh.dimension = dimension;
  mesh.nodes = {
    x: mesh.nodesXCoordinates,
    y: dimension === 1 ? null : mesh.nodesYCoordinates,
    z: null,
  };
  mesh.elementBlocks = [{ type, order, dimension, connectivity }];
  mesh.boundaries = boundaries;
  mesh.nodeSets = nodeSets ?? mesh.nodeSets ?? {};
  mesh.elementSets = elementSets ?? mesh.elementSets ?? {};
  return mesh;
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

// How to turn an element: where each local node comes from, by the number of nodes, and the new number of each side.
// The first node stays in 2D, where ksi and eta change places. The corners are in turn around the element
const turning = {
  line: { nodes: { 2: [1, 0], 3: [2, 1, 0] }, sides: [1, 0] },
  triangle: {
    corners: { 3: [0, 2, 1], 6: [0, 5, 2] },
    nodes: { 3: [0, 2, 1], 6: [0, 3, 5, 1, 4, 2] },
    sides: [1, 0, 2],
  },
  quadrilateral: {
    corners: { 4: [0, 2, 3, 1], 9: [0, 6, 8, 2] },
    nodes: { 4: [0, 2, 1, 3], 9: [0, 3, 6, 1, 4, 7, 2, 5, 8] },
    sides: [1, 0, 3, 2],
  },
};

/**
 * Function to turn the elements of a mesh built by hand that run the wrong way: clockwise in 2D, or towards smaller x
 * in 1D. They would enter the system with the wrong sign, and give a wrong solution without an error
 * @param {string} type - The element type
 * @param {ArrayLike<number>} x - The x coordinates of the nodes
 * @param {ArrayLike<number> | null} y - The y coordinates, in 2D
 * @param {number[][]} connectivity - The element nodes (0-based)
 * @param {Record<string, Array<[number, number]>>} sides - The [element, side] pairs of each boundary
 * @returns {{ connectivity: number[][], sides: Record<string, Array<[number, number]>>, flat: number }} The nodes and
 *  sides, new arrays where an element was turned, and the first element without area or length (-1 for none)
 */
export function turnElements(type, x, y, connectivity, sides) {
  const { corners, nodes: orders, sides: sideNumbers } = turning[type];
  const turned = new Set();
  let flat = -1;
  const nodes = connectivity.map((element, index) => {
    const order = orders[element.length];
    if (!order) return element;
    const locals = corners?.[element.length];
    const size = locals
      ? cornerArea(
          locals.map((local) => element[local]),
          x,
          y,
        )
      : x[element.at(-1)] - x[element[0]];
    if (size === 0 && flat < 0) flat = index;
    if (!(size < 0)) return element;
    turned.add(index);
    return order.map((local) => element[local]);
  });
  if (turned.size === 0) return { connectivity, sides, flat };
  basicLog(
    `${turned.size} elements of the mesh ran the wrong way (clockwise, or towards smaller x) and were turned`,
  );
  const newSides = Object.entries(sides).map(([name, pairs]) => [
    name,
    pairs.map(([element, side]) => [element, turned.has(element) ? sideNumbers[side] : side]),
  ]);
  return { connectivity: nodes, sides: Object.fromEntries(newSides), flat };
}

/**
 * Function to turn the elements of a mesh object in the form of FEAScript 0.4, see turnElements
 * @param {object} mesh - The mesh object, which is changed
 * @returns {object} The same mesh object
 */
export function turnOldMesh(mesh) {
  const { nodesXCoordinates: x, nodesYCoordinates: y, nodalNumbering, boundaryElements } = mesh;
  const type = typeOfShape[mesh.elementShape ?? (mesh.meshDimension === "1D" ? "line" : "quad")];
  const connectivity = nodalNumbering.map((element) => element.map((node) => node - 1));
  const turned = turnElements(type, x, y, connectivity, boundaryElements);
  if (turned.connectivity !== connectivity) {
    mesh.nodalNumbering = turned.connectivity.map((element) => element.map((node) => node + 1));
    mesh.boundaryElements = turned.sides;
  }
  return mesh;
}

/**
 * Function to check a mesh in the common structure, e.g. one built by hand or loaded from JSON, and to add the
 * fields of FEAScript 0.4 that the solvers use
 * @param {object} mesh - The mesh object, with version, dimension, nodes, elementBlocks and boundaries
 * @returns {object} The same mesh object, checked, with the fields of 0.4 added
 * @throws {FEAScriptError} "INVALID_INPUT" listing every problem found, or "UNSUPPORTED_MESH" for a mesh this
 *  version cannot solve
 */
export function completeCommonStructure(mesh) {
  const problems = [];
  const { version, dimension, nodes, elementBlocks } = mesh;
  // Copies, as the mesh of the caller stays as it is
  const boundaries = Object.fromEntries(
    Object.entries(mesh.boundaries ?? {}).map(([name, boundary]) => [name, { ...boundary }]),
  );
  if (version !== undefined && version > MESH_FORMAT_VERSION) {
    problems.push(
      `The mesh has format version ${shown(
        version,
      )}; this version of FEAScript reads version ${MESH_FORMAT_VERSION}. Update FEAScript.`,
    );
  }
  if (dimension === 3) {
    throw new FEAScriptError(
      "UNSUPPORTED_MESH",
      "3D meshes are not supported yet; this version solves 1D and 2D.",
    );
  }
  if (dimension !== 1 && dimension !== 2) problems.push(`dimension must be 1 or 2; got ${shown(dimension)}.`);
  const totalNodes = nodes?.x?.length;
  if (!Number.isInteger(totalNodes)) problems.push("nodes.x is missing.");
  if (dimension === 2 && nodes?.y?.length !== totalNodes) {
    problems.push("nodes.y must have one coordinate per node in a 2D mesh.");
  }
  // JSON writes NaN as null, which would be taken as 0
  ["x", "y"].slice(0, dimension).forEach((axis) => {
    const bad = Array.from(nodes?.[axis] ?? []).findIndex((value) => !Number.isFinite(value));
    if (bad >= 0)
      problems.push(`nodes.${axis} must hold finite numbers; node ${bad} has ${shown(nodes[axis][bad])}.`);
  });
  if (elementBlocks.length !== 1) {
    FEAScriptError.throwIfAny("INVALID_INPUT", problems);
    throw new FEAScriptError(
      "UNSUPPORTED_MESH",
      elementBlocks.length === 0
        ? "The mesh has no element blocks."
        : `The mesh has ${elementBlocks.length} element blocks; mixed element types are not supported yet.`,
    );
  }
  const [block] = elementBlocks;
  const elementType = ELEMENT_TYPES[block.type];
  const nodeCount = elementType?.nodeCount[block.order];
  if (!elementType) {
    problems.push(
      `Element type must be one of ${Object.keys(ELEMENT_TYPES).join(", ")}; got ${shown(block.type)}.`,
    );
  } else if (!nodeCount) {
    problems.push(`Element order must be "linear" or "quadratic"; got ${shown(block.order)}.`);
  } else if (elementType.dimension !== dimension) {
    problems.push(`${block.type} elements are ${elementType.dimension}D, but the mesh is ${dimension}D.`);
  }
  if (!Array.isArray(block.connectivity) || block.connectivity.length === 0) {
    problems.push("The element block has no connectivity.");
  }
  FEAScriptError.throwIfAny("INVALID_INPUT", problems);

  block.connectivity.forEach((element, index) => {
    if (problems.length >= 5) return;
    if (element.length !== nodeCount) {
      problems.push(
        `Element ${index} has ${element.length} nodes; ${block.order} ${block.type} elements have ${nodeCount}.`,
      );
    } else if (element.some((node) => !(Number.isInteger(node) && node >= 0 && node < totalNodes))) {
      problems.push(`Element ${index} has a node outside 0 to ${totalNodes - 1}: ${shown(element)}.`);
    }
  });
  const meshDimension = `${dimension}D`;
  const elementShape = elementType.shape;
  const sideNodes = getBoundarySides(meshDimension, block.order, elementShape);
  const boundaryElements = {};
  Object.entries(boundaries).forEach(([name, boundary]) => {
    const sides = boundary?.sides ?? [];
    const bad = sides.find(([element, side]) => !(block.connectivity[element] && sideNodes[side]));
    if (bad) problems.push(`Boundary "${name}" has a side that is not on an element: ${shown(bad)}.`);
    boundaryElements[name] = sides;
  });
  const checkSets = (sets, label, count) =>
    Object.entries(sets ?? {}).forEach(([name, members]) => {
      if (
        !Array.isArray(members) ||
        members.some((member) => !(Number.isInteger(member) && member >= 0 && member < count))
      ) {
        problems.push(
          `${label} "${name}" must list ${label === "Node set" ? "nodes" : "elements"} from 0 to ${
            count - 1
          }.`,
        );
      }
    });
  checkSets(mesh.nodeSets, "Node set", totalNodes);
  checkSets(mesh.elementSets, "Element set", block.connectivity.length);
  FEAScriptError.throwIfAny("INVALID_INPUT", problems);

  // A node that no element uses would leave an empty row in the system
  const used = new Set(block.connectivity.flat());
  if (used.size < totalNodes) {
    const loose = Array.from(nodes.x).findIndex((_, node) => !used.has(node));
    problems.push(
      `${totalNodes - used.size} of the nodes are in no element (the first is node ${loose}); remove them.`,
    );
  }
  const { connectivity, sides, flat } = turnElements(
    block.type,
    nodes.x,
    nodes.y,
    block.connectivity,
    boundaryElements,
  );
  if (flat >= 0)
    problems.push(`Element ${flat} has no ${dimension === 1 ? "length" : "area"}; check its nodes.`);
  FEAScriptError.throwIfAny("INVALID_INPUT", problems);
  if (connectivity !== block.connectivity) {
    mesh.elementBlocks = [{ ...block, connectivity }];
    Object.entries(boundaries).forEach(([name, boundary]) => (boundary.sides = sides[name]));
  }

  Object.entries(boundaries).forEach(([, boundary]) => {
    boundary.dimension ??= dimension - 1;
    boundary.nodes ??= nodesOfSides(connectivity, boundary.sides ?? [], sideNodes);
  });
  mesh.version ??= MESH_FORMAT_VERSION;
  mesh.boundaries = boundaries;
  mesh.nodeSets ??= {};
  mesh.elementSets ??= {};
  mesh.meshDimension = meshDimension;
  mesh.elementOrder = block.order;
  mesh.elementShape = elementShape;
  mesh.nodesXCoordinates = nodes.x;
  mesh.nodesYCoordinates = dimension === 1 ? undefined : nodes.y;
  mesh.nodalNumbering = connectivity.map((element) => element.map((node) => node + 1));
  mesh.boundaryElements = sides;
  mesh.aliases ??= {};
  mesh.totalNodesX ??= totalNodes;
  mesh.totalNodesY ??= 1;
  return mesh;
}
