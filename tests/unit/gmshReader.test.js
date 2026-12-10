/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.4.3 | https://feascript.com
 *  MIT License © 2023–2026 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

/**
 * Unit tests for the Gmsh reader (importGmshMesh)
 *
 * Uses the test meshes of linear and quadratic quadrilaterals and triangles
 *
 * Covers:
 *  - Mesh settings detection: the mesh dimension and element order are read from the Gmsh element
 *    types, so a mesh configuration without meshDimension and elementOrder gives the same solution
 *    as one that sets them
 *  - Non-contiguous node tags: each mesh is copied with gaps in its node tags (same geometry and
 *    connectivity) and compared against the original
 *    - No extra (disconnected) nodes are created by the gaps
 *    - Element and boundary node references point to the same coordinates
 *    - The heat conduction solution (lusolve and jacobi) is the same at every element node
 *  - Incomplete boundary: a boundary node pair that is not on an element side makes a condition on that boundary
 *    throw a FEAScriptError (INVALID_INPUT); without a condition on it, the mesh still solves
 *
 * Run: node tests/unit/gmshReader.test.js (or npm test)
 */

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { FEAScriptModel } from "../../src/FEAScript.js";
import { importGmshMesh } from "../../src/io/gmshReader.js";
import { FEAScriptError } from "../../src/utilities/errors.js";
import { basicLog, errorLog } from "../../src/utilities/logging.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const meshesDirectory = path.join(__dirname, "../meshes");

const TOLERANCE = 1e-8;

basicLog("");
basicLog("================================");
basicLog("Unit tests: Gmsh reader");

let passed = 0;
let failed = 0;

function assert(condition, message) {
  if (!condition) {
    errorLog(`FAIL: ${message}`);
    failed++;
  } else {
    basicLog(`PASS: ${message}`);
    passed++;
  }
}

const meshCases = [
  {
    meshFile: "rect_quad_linear.msh",
    elementOrder: "linear",
    solverMethods: ["lusolve"],
  },
  {
    meshFile: "rect_quad_quadratic.msh",
    elementOrder: "quadratic",
    solverMethods: ["lusolve"],
  },
  {
    meshFile: "rect_triang_linear.msh",
    elementOrder: "linear",
    solverMethods: ["lusolve", "jacobi"],
  },
  {
    meshFile: "rect_triang_quadratic.msh",
    elementOrder: "quadratic",
    solverMethods: ["lusolve"],
  },
];

// The physical groups of the meshes: bottom, right, top and left (tags 1 to 4)
const boundaryConditions = {
  bottom: { type: "constantTemperature", temperature: 200 },
  right: { type: "constantTemperature", temperature: 200 },
  top: { type: "convection", h: 1, ambientTemperature: 20 },
  left: { type: "symmetry" },
};

const readMeshFile = (meshFile) => fs.readFileSync(path.join(meshesDirectory, meshFile), "utf8");

const parseMesh = (meshContent) => importGmshMesh({ text: async () => meshContent });

// Coordinates of the nodes referenced by a list of 1-based node numbers
const nodeCoordinates = (mesh, nodeNumbers) =>
  nodeNumbers.map((node) => [mesh.nodesXCoordinates[node - 1], mesh.nodesYCoordinates[node - 1]]);

const largestDifference = (a, b) => {
  const flatB = b.flat(Infinity);
  return Math.max(0, ...a.flat(Infinity).map((value, i) => Math.abs(value - flatB[i])));
};

function runSimulation(parsedMesh, solverMethod) {
  const model = new FEAScriptModel();
  model.setModelConfig("heatConduction", { solver: { method: solverMethod } });
  model.setMesh(parsedMesh);
  Object.entries(boundaryConditions).forEach(([boundaryKey, condition]) => {
    model.addBoundaryCondition(boundaryKey, condition);
  });
  return model.solve({ maxIterations: 200000, tolerance: 1e-10 });
}

// ─── Mesh settings detection ────────────────────────────────────

for (const { meshFile, elementOrder } of meshCases) {
  const meshContent = readMeshFile(meshFile);
  const parsed = await parseMesh(meshContent);
  assert(
    parsed.meshDimension === "2D",
    `${meshFile}: detected mesh dimension '2D' (got '${parsed.meshDimension}')`,
  );
  assert(
    parsed.elementOrder === elementOrder,
    `${meshFile}: detected element order '${elementOrder}' (got '${parsed.elementOrder}')`,
  );

  // The mesh object of the model holds the detected settings (e.g., for plotting), and names its boundaries
  // after the physical groups, with the tags minus one as aliases
  const model = new FEAScriptModel();
  model.setMesh(parsed);
  const mesh = model.getMesh();
  assert(
    model.getMeshDimension() === "2D" && mesh.elementOrder === elementOrder,
    `${meshFile}: mesh dimension '2D' and element order '${elementOrder}' detected (got '${model.getMeshDimension()}' and '${
      mesh.elementOrder
    }')`,
  );
  assert(
    JSON.stringify(Object.keys(mesh.boundaryElements)) ===
      JSON.stringify(["bottom", "right", "top", "left"]) &&
      JSON.stringify(mesh.aliases) === JSON.stringify({ 0: "bottom", 1: "right", 2: "top", 3: "left" }),
    `${meshFile}: boundaries named bottom, right, top, left with the aliases 0 to 3 (got ${Object.keys(
      mesh.boundaryElements,
    ).join(", ")})`,
  );

  // The deprecated keys (tag minus one) give the same solution as the names
  const namedSolution = runSimulation(await parseMesh(meshContent), "lusolve").solutionVector;
  const aliasModel = new FEAScriptModel();
  aliasModel.setModelConfig("heatConduction");
  aliasModel.setMesh(await parseMesh(meshContent));
  Object.entries({
    0: boundaryConditions.bottom,
    1: boundaryConditions.right,
    2: boundaryConditions.top,
    3: boundaryConditions.left,
  }).forEach(([key, condition]) => aliasModel.addBoundaryCondition(key, condition));
  const aliasSolution = aliasModel.solve().solutionVector;
  const solutionDifference = largestDifference(Array.from(aliasSolution), Array.from(namedSolution));
  assert(
    solutionDifference === 0,
    `${meshFile}: same solution with the deprecated numeric boundary keys (largest difference ${solutionDifference})`,
  );
}

// ─── Non-contiguous node tags ───────────────────────────────────

// Node tags above TAG_GAP_START are shifted by TAG_GAP, leaving tags that no node uses
const TAG_GAP_START = 10;
const TAG_GAP = 100;

/**
 * Function to copy a Gmsh (.msh v4.1 ASCII) file with gaps in its node tags
 * @param {string} meshContent - Content of the original mesh file
 * @returns {string} Content of the mesh file with shifted node tags
 */
function addNodeTagGaps(meshContent) {
  const shiftTag = (tag) => (tag > TAG_GAP_START ? tag + TAG_GAP : tag);
  const lines = meshContent.split("\n");
  const output = [];
  let lineIndex = 0;
  const nextParts = () => lines[lineIndex++].trim().split(/\s+/).map(Number);

  while (lineIndex < lines.length) {
    const line = lines[lineIndex++];
    output.push(line);

    if (line.trim() === "$Nodes") {
      const [numBlocks, numNodes, minTag, maxTag] = nextParts();
      output.push(`${numBlocks} ${numNodes} ${minTag} ${shiftTag(maxTag)}`);
      for (let block = 0; block < numBlocks; block++) {
        const blockHeader = nextParts();
        output.push(blockHeader.join(" "));
        const numBlockNodes = blockHeader[3];
        for (let i = 0; i < numBlockNodes; i++) output.push(String(shiftTag(nextParts()[0])));
        for (let i = 0; i < numBlockNodes; i++) output.push(lines[lineIndex++]);
      }
    } else if (line.trim() === "$Elements") {
      const elementsHeader = nextParts();
      output.push(elementsHeader.join(" "));
      for (let block = 0; block < elementsHeader[0]; block++) {
        const blockHeader = nextParts();
        output.push(blockHeader.join(" "));
        for (let i = 0; i < blockHeader[3]; i++) {
          const [elementTag, ...nodeTags] = nextParts();
          output.push([elementTag, ...nodeTags.map(shiftTag)].join(" "));
        }
      }
    }
  }

  return output.join("\n");
}

for (const { meshFile, solverMethods } of meshCases) {
  const meshContent = readMeshFile(meshFile);
  const original = await parseMesh(meshContent);
  const gapped = await parseMesh(addNodeTagGaps(meshContent));

  const originalElements = [
    ...original.nodalNumbering.quadElements,
    ...original.nodalNumbering.triangleElements,
  ];
  const gappedElements = [...gapped.nodalNumbering.quadElements, ...gapped.nodalNumbering.triangleElements];

  const numNodes = original.nodesXCoordinates.length;
  const definedNodes = gapped.nodesXCoordinates.filter((x) => x !== undefined).length;
  assert(
    gapped.nodesXCoordinates.length === numNodes && definedNodes === numNodes,
    `${meshFile}: ${numNodes} nodes with gapped tags (got ${gapped.nodesXCoordinates.length}, ${definedNodes} defined)`,
  );

  const elementDifference = largestDifference(
    gappedElements.map((element) => nodeCoordinates(gapped, element)),
    originalElements.map((element) => nodeCoordinates(original, element)),
  );
  assert(
    elementDifference === 0,
    `${meshFile}: element nodes have the same coordinates (largest difference ${elementDifference})`,
  );

  const boundaryTags = Object.keys(original.boundaryNodePairs);
  const boundaryDifference = largestDifference(
    boundaryTags.map((tag) => gapped.boundaryNodePairs[tag].map((pair) => nodeCoordinates(gapped, pair))),
    boundaryTags.map((tag) => original.boundaryNodePairs[tag].map((pair) => nodeCoordinates(original, pair))),
  );
  assert(
    boundaryDifference === 0,
    `${meshFile}: boundary nodes have the same coordinates (largest difference ${boundaryDifference})`,
  );

  // Each simulation parses its own copy of the mesh
  for (const solverMethod of solverMethods) {
    const originalSolution = runSimulation(await parseMesh(meshContent), solverMethod).solutionVector;
    const gappedSolution = runSimulation(
      await parseMesh(addNodeTagGaps(meshContent)),
      solverMethod,
    ).solutionVector;

    const allFinite = Array.from(gappedSolution).every(Number.isFinite);
    const solutionDifference = largestDifference(
      gappedElements.map((element) => element.map((node) => gappedSolution[node - 1])),
      originalElements.map((element) => element.map((node) => originalSolution[node - 1])),
    );
    assert(
      allFinite && gappedSolution.length === numNodes && solutionDifference < TOLERANCE,
      `${meshFile}, ${solverMethod}: same temperatures at the element nodes, largest difference ${solutionDifference.toExponential(
        3,
      )} (tolerance ${TOLERANCE})`,
    );
  }
}

// ─── Incomplete boundary ────────────────────────────────────────

{
  basicLog("");
  basicLog("[Incomplete boundary]");

  // Add to the right boundary (physical tag 2) the pair of opposite corners (0, 0) and (4, 2) of
  // the rectangle, nodes 1 and 3, which no element contains
  const incompleteMesh = async () => {
    const parsedMesh = await parseMesh(readMeshFile("rect_quad_linear.msh"));
    parsedMesh.boundaryNodePairs[2].push([1, 3]);
    return parsedMesh;
  };
  const solveWith = (parsedMesh, conditions) => {
    const model = new FEAScriptModel();
    model.setModelConfig("heatConduction");
    model.setMesh(parsedMesh);
    Object.entries(conditions).forEach(([key, condition]) => model.addBoundaryCondition(key, condition));
    try {
      model.solve();
      return null;
    } catch (failure) {
      return failure;
    }
  };

  const withCondition = solveWith(await incompleteMesh(), boundaryConditions);
  assert(
    withCondition instanceof FEAScriptError &&
      withCondition.code === "INVALID_INPUT" &&
      withCondition.message.includes('Boundary "right"') &&
      withCondition.message.includes("is incomplete") &&
      withCondition.message.includes("tag 2"),
    "a condition on an incomplete boundary throws INVALID_INPUT",
  );

  const { right: rightCondition, ...otherConditions } = boundaryConditions;
  assert(
    solveWith(await incompleteMesh(), otherConditions) === null,
    "a mesh with an incomplete boundary still solves without a condition on it",
  );
}

// ─── Reversed entities in physical groups ───────────────────────

{
  basicLog("");
  basicLog("[Reversed entities in physical groups]");

  /**
   * Negate the physical tag of a curve or surface in the $Entities section of a .msh v4.1 file,
   * matching what Gmsh writes for e.g. Physical Line("left") = {-4}; or Physical Surface("domain") = {-1};
   */
  function negateEntityPhysicalTag(meshContent, entityType, entityTag) {
    const lines = meshContent.split("\n");
    const output = [];
    let lineIndex = 0;

    while (lineIndex < lines.length) {
      const line = lines[lineIndex++];
      output.push(line);

      if (line.trim() === "$Entities") {
        const countsLine = lines[lineIndex++];
        output.push(countsLine);
        const [numPoints, numCurves, numSurfaces] = countsLine.trim().split(/\s+/).map(Number);

        for (let i = 0; i < numPoints; i++) output.push(lines[lineIndex++]);

        for (let i = 0; i < numCurves; i++) {
          const curveLine = lines[lineIndex++];
          const parts = curveLine.trim().split(/\s+/);
          if (entityType === "curve" && Number(parts[0]) === entityTag && Number(parts[7]) > 0) {
            parts[8] = String(-Math.abs(Number(parts[8])));
            output.push(parts.join(" "));
          } else {
            output.push(curveLine);
          }
        }

        for (let i = 0; i < numSurfaces; i++) {
          const surfaceLine = lines[lineIndex++];
          const parts = surfaceLine.trim().split(/\s+/);
          if (entityType === "surface" && Number(parts[0]) === entityTag && Number(parts[7]) > 0) {
            parts[8] = String(-Math.abs(Number(parts[8])));
            output.push(parts.join(" "));
          } else {
            output.push(surfaceLine);
          }
        }
      }
    }

    return output.join("\n");
  }

  const originalContent = readMeshFile("rect_quad_linear.msh");
  const originalParsed = await parseMesh(originalContent);
  const originalSolution = runSimulation(await parseMesh(originalContent), "lusolve").solutionVector;

  const reversedCurveContent = negateEntityPhysicalTag(originalContent, "curve", 4);
  const reversedCurveParsed = await parseMesh(reversedCurveContent);
  assert(
    JSON.stringify(reversedCurveParsed.boundaryNodePairs) ===
      JSON.stringify(originalParsed.boundaryNodePairs),
    "reversed curve produces the same boundaryNodePairs as non-reversed curve",
  );
  const reversedCurveSolution = runSimulation(reversedCurveParsed, "lusolve").solutionVector;
  assert(
    largestDifference(Array.from(reversedCurveSolution), Array.from(originalSolution)) === 0,
    "reversed curve produces the same simulation solution",
  );

  const reversedSurfaceContent = negateEntityPhysicalTag(originalContent, "surface", 1);
  const reversedSurfaceParsed = await parseMesh(reversedSurfaceContent);
  assert(
    JSON.stringify(reversedSurfaceParsed.nodalNumbering) === JSON.stringify(originalParsed.nodalNumbering),
    "reversed surface produces the same nodalNumbering as non-reversed surface",
  );
  const reversedSurfaceSolution = runSimulation(reversedSurfaceParsed, "lusolve").solutionVector;
  assert(
    largestDifference(Array.from(reversedSurfaceSolution), Array.from(originalSolution)) === 0,
    "reversed surface produces the same simulation solution",
  );
}

basicLog(`Gmsh reader tests: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
