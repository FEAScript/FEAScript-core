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
import { toMeshObject } from "../io/gmshReader.js";
import { readGeometry, shown, translateOldMeshConfig } from "./geometry.js";
import {
  addCommonStructure,
  completeCommonStructure,
  hasCommonStructure,
  turnOldMesh,
} from "./meshFormat.js";
import { generateLineMesh, generateQuadrilateralMesh } from "./structuredMesh.js";
import { generateTriangleMesh } from "./triangleMesh.js";
import { FEAScriptError } from "../utilities/errors.js";
import { debugLog, warnOnce } from "../utilities/logging.js";

/**
 * Function to check the mesh configuration of setMeshConfig: the kind of elements, their order, and their
 * size or number
 * @param {object} meshConfig - `{ elements, elementOrder, size, divisions, minAngle, maxNodes }`
 * @returns {object} A copy with the defaults filled in
 * @throws {FEAScriptError} "INVALID_INPUT", listing every problem found
 */
export function readMeshConfig(meshConfig) {
  const problems = [];
  if (!meshConfig || typeof meshConfig !== "object" || Array.isArray(meshConfig)) {
    throw new FEAScriptError(
      "INVALID_INPUT",
      `The mesh configuration must be an object, e.g. { elements: "triangles", elementOrder: "quadratic", size: 0.1 }; got ${shown(
        meshConfig,
      )}.`,
    );
  }
  const known = ["elements", "elementOrder", "size", "divisions", "minAngle", "maxNodes"];
  Object.keys(meshConfig)
    .filter((key) => !known.includes(key))
    .forEach((key) => problems.push(`Unknown mesh setting ${key}. Settings: ${known.join(", ")}.`));
  const { elements, elementOrder = "linear", size, divisions, minAngle, maxNodes } = meshConfig;
  if (elements !== undefined && elements !== "quadrilaterals" && elements !== "triangles") {
    problems.push(`elements must be "quadrilaterals" or "triangles"; got ${shown(elements)}.`);
  }
  if (elementOrder !== "linear" && elementOrder !== "quadratic") {
    problems.push(`elementOrder must be "linear" or "quadratic"; got ${shown(elementOrder)}.`);
  }
  if (size === undefined && divisions === undefined) {
    problems.push(
      "The mesh needs a size (the length of an element side) or divisions (the number of elements).",
    );
  }
  if (size !== undefined && divisions !== undefined) {
    problems.push("Give the mesh a size or divisions, not both.");
  }
  if (size !== undefined && typeof size !== "function" && !(Number.isFinite(size) && size > 0)) {
    problems.push(`size must be a positive number or a function (x, y) => size; got ${shown(size)}.`);
  }
  if (elements === "triangles" && divisions !== undefined) {
    problems.push("divisions is for quadrilateral and 1D elements; give triangles a size.");
  }
  if (minAngle !== undefined && elements !== "triangles") {
    problems.push('minAngle is a setting of elements: "triangles".');
  }
  if (maxNodes !== undefined && elements !== "triangles") {
    problems.push('maxNodes is a setting of elements: "triangles".');
  }
  FEAScriptError.throwIfAny("INVALID_INPUT", problems);
  return { ...meshConfig, elementOrder };
}

/**
 * Function to generate the mesh of a geometry with a mesh configuration
 * @param {object} geometry - The geometry of setGeometry (raw or normalized)
 * @param {object} meshConfig - The mesh configuration of setMeshConfig
 * @returns {object} The mesh object, as setMesh takes it
 */
export function generateMesh(geometry, meshConfig) {
  const normalized = geometry?.kind ? geometry : readGeometry(geometry);
  const config = readMeshConfig(meshConfig);
  const { elements, elementOrder, size, divisions, minAngle, maxNodes } = config;
  if (normalized.meshDimension === "1D") {
    if (elements !== undefined) {
      debugLog(`elements: "${elements}" is ignored for a line, which has 1D elements`);
    }
    if (typeof size === "function") {
      throw new FEAScriptError("INVALID_INPUT", "size must be a number for a line.");
    }
    return generateLineMesh(normalized.length, { elementOrder, size, divisions });
  }
  if ((elements ?? "quadrilaterals") === "quadrilaterals") {
    return generateQuadrilateralMesh(normalized, { elementOrder, size, divisions });
  }
  return generateTriangleMesh(normalized, { elementOrder, size, minAngle, maxNodes });
}

/**
 * Function to check that a value is a mesh object in the common structure (see meshFormat.js), and to
 * convert to it a mesh of importGmshMesh, a mesh object of FEAScript 0.4, or a mesh in the common structure
 * alone (adding the fields of 0.4 that the solvers use)
 * @param {object} mesh - A mesh object, or the result of importGmshMesh
 * @returns {object} The mesh object
 * @throws {FEAScriptError} "INVALID_INPUT" for anything else
 */
export function readMesh(mesh) {
  if (!mesh || typeof mesh !== "object") {
    throw new FEAScriptError(
      "INVALID_INPUT",
      `setMesh takes the mesh of importMesh, generateTriangleMesh or generateQuadrilateralMesh; got ${shown(
        mesh,
      )}.`,
    );
  }
  // The raw import of FEAScript 0.4 (a mesh in the common format, from importGmshMesh, only has its fields as
  // deprecated getters, so it is not read through them)
  if (!hasCommonStructure(mesh) && (mesh.gmshV !== undefined || mesh.boundaryNodePairs !== undefined)) {
    return toMeshObject(mesh);
  }
  // A mesh in the common structure without the fields of FEAScript 0.4, e.g. built by hand or loaded from JSON
  if (hasCommonStructure(mesh) && mesh.nodalNumbering === undefined)
    return completeCommonStructure({ ...mesh });
  const problems = [];
  if (!Array.isArray(mesh.nodesXCoordinates)) problems.push("nodesXCoordinates is missing.");
  if (!Array.isArray(mesh.nodalNumbering)) problems.push("nodalNumbering is missing.");
  if (!mesh.boundaryElements || typeof mesh.boundaryElements !== "object") {
    problems.push("boundaryElements is missing.");
  }
  if (mesh.meshDimension !== "1D" && mesh.meshDimension !== "2D") {
    problems.push(`meshDimension must be "1D" or "2D"; got ${shown(mesh.meshDimension)}.`);
  }
  if (problems.length > 0) {
    throw new FEAScriptError(
      "INVALID_INPUT",
      `The mesh is not a FEAScript mesh object: ${problems.join(
        " ",
      )} Use importMesh, generateTriangleMesh or generateQuadrilateralMesh.`,
      problems,
    );
  }
  // A mesh object in the form of FEAScript 0.4, built by hand: add the common structure to a copy
  return hasCommonStructure(mesh) ? mesh : addCommonStructure(turnOldMesh({ ...mesh }));
}

/**
 * Function to get the mesh object of a model, or of the plain object that FEAScriptWorker.getModelInfo() returns
 * (with `mesh`, or `geometry` and `meshConfig`), so that plots work with both
 * @param {object} model - A FEAScriptModel or the model information of a worker
 * @returns {object} The mesh object
 */
export function getModelMesh(model) {
  if (typeof model.getMesh === "function") return model.getMesh();
  if (model.mesh) return model.mesh;
  if (model.geometry && model.meshConfig) return generateMesh(model.geometry, model.meshConfig);
  // Model information in the form of FEAScript 0.3, as built by hand for the plots: an imported mesh as
  // meshConfig.parsedMesh, or the structured mesh settings in meshConfig
  const oldMeshConfig = model.meshConfig;
  if (oldMeshConfig?.parsedMesh) {
    warnOldModelInformation();
    return readMesh(oldMeshConfig.parsedMesh);
  }
  if (oldMeshConfig?.meshDimension !== undefined || oldMeshConfig?.numElementsX !== undefined) {
    warnOldModelInformation();
    const { geometry, meshConfig } = translateOldMeshConfig(oldMeshConfig);
    return generateMesh(readGeometry(geometry), readMeshConfig(meshConfig));
  }
  throw new FEAScriptError(
    "INVALID_INPUT",
    "The model has no mesh to plot. Solve it first, or pass the model itself.",
  );
}

/**
 * Function to get the dimension of the mesh of a model, or of the model information of a worker
 * @param {object} model - A FEAScriptModel or the model information of a worker
 * @returns {string} "1D" or "2D"
 */
export function getModelMeshDimension(model) {
  if (typeof model.getMeshDimension === "function") return model.getMeshDimension();
  return (
    model.meshDimension ??
    model.mesh?.meshDimension ??
    model.geometry?.meshDimension ??
    // Model information in the form of FEAScript 0.3
    model.meshConfig?.meshDimension ??
    model.meshConfig?.parsedMesh?.meshDimension
  );
}

/**
 * Function to warn that model information in the form of FEAScript 0.3 is deprecated
 */
function warnOldModelInformation() {
  warnOnce(
    "oldModelInformation",
    "Model information with the mesh settings of FEAScript 0.3 in meshConfig (meshDimension, numElementsX, parsedMesh) is deprecated and will be removed in a future version. Pass the model itself, the information of FEAScriptWorker.getModelInfo(), or { solverConfig, mesh } with the mesh object.",
  );
}

/**
 * Function to prepare the mesh of a model for the finite element analysis
 * @param {object} model - The FEAScriptModel (its getMesh() gives the mesh object, generating it if needed), or
 *  the model information of a worker
 * @returns {object} An object containing all mesh-related data: the mesh object's fields, plus `nop` (the
 *  nodal numbering), `totalNodes` and `totalElements`
 */
export function prepareMesh(model) {
  const mesh = getModelMesh(model);
  const nop = mesh.nodalNumbering;
  const totalNodes = mesh.nodesXCoordinates.length;
  return {
    ...mesh,
    nodesYCoordinates: mesh.nodesYCoordinates,
    elementShape: mesh.elementShape ?? (mesh.meshDimension === "1D" ? "line" : "quad"),
    nop,
    totalElements: nop.length,
    totalNodes,
    totalNodesX: mesh.totalNodesX ?? totalNodes,
    totalNodesY: mesh.totalNodesY ?? 1,
    aliases: mesh.aliases ?? {},
    // Imported boundaries with node pairs that are not on an element side, keyed by boundary name
    incompleteBoundaries: mesh.incompleteBoundaries ?? {},
  };
}

/**
 * Function that finds the list of adjacent elements for each node in the mesh
 * @param {object} meshData - Object containing nodal numbering (NOP)
 * @returns {object} Object containing:
 *  - nodeNeighbors: Indices of neighboring elements per node
 *  - neighborCount: Total number of neighboring elements per node
 */
export function computeNodeNeighbors(meshData) {
  const { nop, nodesXCoordinates } = meshData;
  const totalNodes = nodesXCoordinates.length;
  const nodesPerElement = nop[0].length;

  // Initialize arrays
  const nodeNeighbors = Array.from({ length: totalNodes }, () => []);
  const neighborCount = Array(totalNodes).fill(0);

  // Loop through all elements
  for (let elemIndex = 0; elemIndex < nop.length; elemIndex++) {
    for (let localNodeIndex = 0; localNodeIndex < nodesPerElement; localNodeIndex++) {
      const nodeIndex = nop[elemIndex][localNodeIndex] - 1;

      // Increment the total number of neighboring elements for this node
      neighborCount[nodeIndex] = neighborCount[nodeIndex] + 1;

      // Store the element index as a neighbor of this node
      nodeNeighbors[nodeIndex].push(elemIndex);
    }
  }

  return { nodeNeighbors, neighborCount };
}

/**
 * Function to extracts boundary line segments for ray casting
 * @param {object} meshData - Object containing mesh data
 * @returns {array} Array of segments
 */
export function getBoundarySegments(meshData) {
  let boundaryNodesSegments = [];
  const {
    nodesXCoordinates,
    nodesYCoordinates,
    nop,
    boundaryElements,
    meshDimension,
    elementOrder,
    elementShape,
  } = meshData;
  const boundarySides = getBoundarySides(meshDimension, elementOrder, elementShape);

  // Iterate over all boundaries, and over all elements in each boundary
  Object.values(boundaryElements).forEach((elementsOnBoundary) => {
    elementsOnBoundary.forEach(([elementIndex, side]) => {
      const boundaryLocalNodeIndices = boundarySides[side];
      const currentElementNodesX = [];
      const currentElementNodesY = [];
      boundaryLocalNodeIndices.forEach((localNodeIndex) => {
        const globalNodeIndex = nop[elementIndex][localNodeIndex] - 1;
        currentElementNodesX.push(nodesXCoordinates[globalNodeIndex]);
        currentElementNodesY.push(nodesYCoordinates[globalNodeIndex]);
      });
      // Create segments for this element
      for (let k = 0; k < currentElementNodesX.length - 1; k++) {
        boundaryNodesSegments.push([
          [currentElementNodesX[k], currentElementNodesY[k]],
          [currentElementNodesX[k + 1], currentElementNodesY[k + 1]],
        ]);
      }
    });
  });
  return boundaryNodesSegments;
}
