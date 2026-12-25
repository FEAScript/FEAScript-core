/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2027 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

// Internal imports
import {
  prepareMesh,
  computeNodeNeighbors,
  getBoundarySegments,
  getModelMeshDimension,
} from "../mesh/meshUtils.js";
import { locatePointInElement } from "../elements/elementGeometry.js";
import { BasisFunctions } from "../elements/basisFunctions.js";
import { selectSolutionField } from "./solutionFields.js";
import { FEAScriptError } from "../utilities/errors.js";

/** @import { PlotModel, PlotResult } from "../types.js" */

/**
 * Function to evaluate a 2D solution at given points, e.g. to sample it on a grid of another program or to read
 * it along a line. Each point is located in the mesh and the nodal values of its element are interpolated with the
 * element basis functions, so the values are exact for the fields the elements reproduce (linear fields on linear
 * elements, quadratic fields on straight-sided quadratic elements)
 * @param {PlotModel} model - The FEAScriptModel, or the model information of a worker (FEAScriptWorker.getModelInfo())
 * @param {PlotResult} result - The result of solve(), with the solution vector and the node coordinates
 * @param {Array<[number, number]>} points - The points, as [x, y] pairs
 * @param {{ field?: string }} [options] - Evaluation options:
 *  - field: The named field to evaluate, for models with more than one unknown per node; defaults to the main field of the model
 * @returns {Float64Array} The value at each point, in the order of the points; NaN for a point outside the mesh
 *  (outside the domain or inside a hole). Points on the boundary count as inside
 * @throws {FEAScriptError} INVALID_INPUT
 */
export function evaluateSolution(model, result, points, options = {}) {
  const meshDimension = getModelMeshDimension(model);
  if (meshDimension !== "2D") {
    throw new FEAScriptError(
      "INVALID_INPUT",
      `evaluateSolution supports 2D meshes in this version; this model has a ${meshDimension} mesh.`,
    );
  }
  if (!Array.isArray(points)) {
    throw new FEAScriptError(
      "INVALID_INPUT",
      "evaluateSolution expects the points as an array of [x, y] pairs.",
    );
  }

  const { values: nodalValues } = selectSolutionField(model, result, options.field);
  const locate = createSolutionLocator(model, result.nodesCoordinates, nodalValues);
  const values = new Float64Array(points.length);
  for (let pointIndex = 0; pointIndex < points.length; pointIndex++) {
    const point = points[pointIndex];
    const x = point?.[0];
    const y = point?.[1];
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      throw new FEAScriptError(
        "INVALID_INPUT",
        `Point ${pointIndex} is ${JSON.stringify(
          point,
        )}; each point must be an [x, y] pair of finite numbers.`,
      );
    }
    values[pointIndex] = locate(x, y) ?? NaN;
  }
  return values;
}

/**
 * Function to prepare the location of points in a 2D mesh and the interpolation of nodal values there
 *
 * A point outside the boundary (ray casting) is rejected first. Otherwise the elements around the nodes of the
 * element that held the previous point are tried (quick search, for points that follow each other, as on a grid),
 * then the elements around the point (full search)
 * @param {PlotModel} model - The FEAScriptModel, or the model information of a worker
 * @param {{ nodesXCoordinates: ArrayLike<number>, nodesYCoordinates: ArrayLike<number> }} nodesCoordinates - The
 *  node coordinates of the result
 * @param {ArrayLike<number>} nodalValues - One value per mesh node
 * @returns {(x: number, y: number) => number | null} A function giving the interpolated value at a point, or null
 *  for a point outside the mesh
 */
export function createSolutionLocator(model, nodesCoordinates, nodalValues) {
  const locate = createPointLocator(prepareMesh(model), nodesCoordinates);
  return (x, y) => interpolate(locate(x, y), nodalValues);
}

function interpolate(location, values) {
  if (!location) return null;
  const { nodes, weights } = location;
  let value = 0;
  for (let i = 0; i < nodes.length; i++) value += values[nodes[i] - 1] * weights[i];
  return value;
}

// The located grid of each mesh, by its array of x-coordinates, which every solve on the same mesh shares. Only the
// geometry is kept: a new field or a new solve always reads its own nodal values
const grids = new WeakMap();

/**
 * Function to interpolate nodal values on a regular grid over a 2D mesh, for the contour plots. The longer side of
 * the domain gets 200 points, whatever the length unit. The grid points are located in the mesh once and reused for
 * other fields and solves on that mesh, so the coordinate arrays must not be changed in place between plots
 * @param {PlotModel} model - The FEAScriptModel, or the model information of a worker
 * @param {{ nodesXCoordinates: ArrayLike<number>, nodesYCoordinates: ArrayLike<number> }} coordinates - The node
 *  coordinates of the result
 * @param {ArrayLike<number>} values - One value per mesh node
 * @returns {object} The grid (minX, minY, deltaX, deltaY, visNodesX, visNodesY), the coordinates of its points
 *  (visNodeXCoordinates, visNodeYCoordinates; y varies fastest) and the values there (visSolution; null outside the
 *  mesh)
 */
export function interpolateGrid(model, coordinates, values) {
  const mesh = prepareMesh(model);
  const { nodesXCoordinates: xs, nodesYCoordinates: ys } = coordinates;
  let grid = grids.get(xs);
  if (!grid || grid.nop !== mesh.nop || grid.ys !== ys) {
    let minX = xs[0];
    let maxX = xs[0];
    let minY = ys[0];
    let maxY = ys[0];
    for (let i = 1; i < xs.length; i++) {
      minX = Math.min(minX, xs[i]);
      maxX = Math.max(maxX, xs[i]);
      minY = Math.min(minY, ys[i]);
      maxY = Math.max(maxY, ys[i]);
    }
    const width = maxX - minX;
    const height = maxY - minY;
    // Bound the grid by the longest side, independently of the physical length unit.
    const scale = 200 / Math.max(width, height);
    const visNodesX = Math.max(2, Math.round(width * scale));
    const visNodesY = Math.max(2, Math.round(height * scale));
    const deltaX = width / (visNodesX - 1);
    const deltaY = height / (visNodesY - 1);
    const visNodeXCoordinates = [];
    const visNodeYCoordinates = [];
    const locations = [];
    const boundary = getBoundarySegments(mesh);
    const locate = createPointLocator(mesh, coordinates, boundary);
    // A horizontal ray only crosses segments spanning its row.
    const rows = Array.from({ length: visNodesY }, () => []);
    for (const segment of boundary) {
      const [[x1, y1], [x2, y2]] = segment;
      const tolerance = 1e-9 * (Math.abs(x2 - x1) + Math.abs(y2 - y1));
      const first = Math.max(0, Math.floor((Math.min(y1, y2) - tolerance - minY) / deltaY));
      const last = Math.min(visNodesY - 1, Math.ceil((Math.max(y1, y2) + tolerance - minY) / deltaY));
      for (let row = first; row <= last; row++) rows[row].push(segment);
    }
    for (let ix = 0; ix < visNodesX; ix++) {
      for (let iy = 0; iy < visNodesY; iy++) {
        const x = minX + ix * deltaX;
        const y = minY + iy * deltaY;
        visNodeXCoordinates.push(x);
        visNodeYCoordinates.push(y);
        locations.push(locate(x, y, rows[iy]));
      }
    }
    grid = {
      ys,
      nop: mesh.nop,
      locations,
      layout: { minX, minY, deltaX, deltaY, visNodesX, visNodesY, visNodeXCoordinates, visNodeYCoordinates },
    };
    grids.set(xs, grid);
  }
  return { ...grid.layout, visSolution: grid.locations.map((point) => interpolate(point, values)) };
}

function createPointLocator(meshData, nodesCoordinates, boundarySegments = getBoundarySegments(meshData)) {
  const { nodesXCoordinates, nodesYCoordinates } = nodesCoordinates;
  const { nop, elementShape } = meshData;
  const basisFunctions = new BasisFunctions({
    meshDimension: "2D",
    elementOrder: meshData.elementOrder,
    elementShape,
  });
  const { nodeNeighbors, neighborCount } = computeNodeNeighbors(meshData);

  // Find the nodes and interpolation weights for a point, or give null if the point is not in it
  const locationInElement = (elementIndex, x, y) => {
    // All element nodes are passed, as the edges of quadratic elements may be curved
    const elementNodes = nop[elementIndex].map((globalNodeNumber) => [
      nodesXCoordinates[globalNodeNumber - 1],
      nodesYCoordinates[globalNodeNumber - 1],
    ]);
    const pointCheck = locatePointInElement(x, y, elementNodes, elementShape, basisFunctions);
    if (!pointCheck.inside) return null;
    const { basisFunction } = basisFunctions.getBasisFunctions(pointCheck.ksi, pointCheck.eta);
    return { nodes: nop[elementIndex], weights: basisFunction };
  };

  let elementsNear = null; // Made at the first full search, which a few points may never need
  let lastParentElement = 0;
  return (x, y, segments = boundarySegments) => {
    if (!pointInsidePolygon(x, y, segments)) return null;

    // Quick search: the elements around the nodes of the last element that held a point
    for (const globalNodeNumber of nop[lastParentElement]) {
      const globalNodeIndex = globalNodeNumber - 1;
      for (let neighborIndex = 0; neighborIndex < neighborCount[globalNodeIndex]; neighborIndex++) {
        const elementIndex = nodeNeighbors[globalNodeIndex][neighborIndex];
        const value = locationInElement(elementIndex, x, y);
        if (value !== null) {
          lastParentElement = elementIndex;
          return value;
        }
      }
    }

    // Full search: the elements whose box holds the point, in the order of the mesh
    elementsNear ??= createElementSearch(nop, nodesCoordinates);
    for (const elementIndex of elementsNear(x, y)) {
      const value = locationInElement(elementIndex, x, y);
      if (value !== null) {
        lastParentElement = elementIndex;
        return value;
      }
    }
    return null;
  };
}

/**
 * Function to prepare the search of the elements around a point. The domain is divided into about as many square
 * cells as there are elements, and each cell lists the elements whose box reaches it
 * @param {number[][]} nop - The nodes of each element, numbered from 1
 * @param {{ nodesXCoordinates: ArrayLike<number>, nodesYCoordinates: ArrayLike<number> }} nodesCoordinates - The
 *  node coordinates
 * @returns {(x: number, y: number) => Int32Array} A function giving the elements that may hold a point, in ascending
 *  order
 */
function createElementSearch(nop, { nodesXCoordinates, nodesYCoordinates }) {
  const boxes = new Float64Array(4 * nop.length); // minX, maxX, minY and maxY of each element
  const domain = [Infinity, -Infinity, Infinity, -Infinity];
  nop.forEach((elementNodes, elementIndex) => {
    let [minX, maxX, minY, maxY] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const globalNodeNumber of elementNodes) {
      const x = nodesXCoordinates[globalNodeNumber - 1];
      const y = nodesYCoordinates[globalNodeNumber - 1];
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }
    // The margin of locatePointInElement, as a curved edge may bulge past its nodes, and a little more for rounding
    const margin = 0.26 * Math.max(maxX - minX, maxY - minY);
    boxes.set([minX - margin, maxX + margin, minY - margin, maxY + margin], 4 * elementIndex);
    domain[0] = Math.min(domain[0], minX - margin);
    domain[1] = Math.max(domain[1], maxX + margin);
    domain[2] = Math.min(domain[2], minY - margin);
    domain[3] = Math.max(domain[3], maxY + margin);
  });

  const [left, right, bottom, top] = domain;
  const width = right - left;
  const height = top - bottom;
  // A long, thin domain gets cells along its length only, so their number stays about that of the elements
  const cellSize = Math.max(Math.sqrt((width * height) / nop.length), Math.max(width, height) / nop.length);
  const columns = Math.floor(width / cellSize) + 1;
  const rows = Math.floor(height / cellSize) + 1;
  const columnOf = (x) => Math.min(columns - 1, Math.max(0, Math.floor((x - left) / cellSize)));
  const rowOf = (y) => Math.min(rows - 1, Math.max(0, Math.floor((y - bottom) / cellSize)));
  const forEachCell = (visit) => {
    for (let elementIndex = 0; elementIndex < nop.length; elementIndex++) {
      const box = 4 * elementIndex;
      const lastColumn = columnOf(boxes[box + 1]);
      const lastRow = rowOf(boxes[box + 3]);
      for (let row = rowOf(boxes[box + 2]); row <= lastRow; row++) {
        for (let column = columnOf(boxes[box]); column <= lastColumn; column++) {
          visit(row * columns + column, elementIndex);
        }
      }
    }
  };

  // The elements of all cells in one list, cell after cell: those of a cell start at cellStart[cell]
  const cellStart = new Int32Array(rows * columns + 1);
  forEachCell((cell) => cellStart[cell + 1]++);
  for (let cell = 0; cell < rows * columns; cell++) cellStart[cell + 1] += cellStart[cell];
  const next = cellStart.slice();
  const elements = new Int32Array(cellStart[rows * columns]);
  forEachCell((cell, elementIndex) => (elements[next[cell]++] = elementIndex));

  return (x, y) => {
    const cell = rowOf(y) * columns + columnOf(x);
    return elements.subarray(cellStart[cell], cellStart[cell + 1]);
  };
}

/**
 * Function to check if a point is inside a polygon using ray casting algorithm
 * @param {number} x - X-coordinate of the point
 * @param {number} y - Y-coordinate of the point
 * @param {array} segments - Array of boundary segments
 * @returns {boolean} True if the point is inside the polygon
 */
function pointInsidePolygon(x, y, segments) {
  // Points on the boundary count as inside: ray casting alone keeps the bottom and left edges of a
  // domain but drops the top and right ones, so the plot would stop one grid step short there
  let inside = false;
  for (let i = 0; i < segments.length; i++) {
    const [[x1, y1], [x2, y2]] = segments[i];
    const dx = x2 - x1;
    const dy = y2 - y1;
    const tolerance = 1e-9 * (Math.abs(dx) + Math.abs(dy)); // Relative to the segment length
    if (
      x >= Math.min(x1, x2) - tolerance &&
      x <= Math.max(x1, x2) + tolerance &&
      y >= Math.min(y1, y2) - tolerance &&
      y <= Math.max(y1, y2) + tolerance &&
      Math.abs(dx * (y - y1) - dy * (x - x1)) <= tolerance * Math.hypot(dx, dy)
    ) {
      return true;
    }
    const intersect = y1 > y !== y2 > y && x < (dx * (y - y1)) / dy + x1;
    if (intersect) inside = !inside;
  }
  return inside;
}
