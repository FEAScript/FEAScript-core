/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2027 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

/**
 * Regression test for the 2D structural plate model (StructuralPlate)
 *
 * Replicates the setup from examples/structuralPlate/structuralPlate2D/structuralPlate2D.js — Example 10.1
 * from J.N. Reddy, "An Introduction to the Finite Element Method", 2nd ed., McGraw-Hill, 1993 — and asserts:
 *   1) the mesh is the one of the book, two triangles split along the diagonal 1-3
 *   2) the assembled stiffness matrix and load vector against Eq. (10.45)
 *   3) the displacements against known-good baseline values and against Table 10.1
 *   4) global force and moment equilibrium of the resulting FE solution
 *   5) the displacements of rectangular elements against Tables 10.1 and 10.2
 *   6) a uniform stress patch test, which every element type and order must reproduce exactly
 *
 * The test takes the inches and pounds of the book with setUnits, so its numbers are those printed there. The
 * example gives the same data in SI units
 *
 * Run: node tests/regression/structuralPlate/regression.test.js (or npm test)
 */

import { FEAScriptModel } from "../../../src/FEAScript.js";
import { generateMesh, prepareMesh } from "../../../src/mesh/meshUtils.js";
import { assembleStructuralPlateMat } from "../../../src/physics/structuralPlate.js";
import { basicLog, errorLog } from "../../../src/utilities/logging.js";

// Problem data of the book, in its units
const units = { length: "in", youngsModulus: "psi", distributedLoad: "lbf/in" };
const width = 120; // in
const height = 160; // in
const plateThickness = 0.036; // in
const youngsModulus = 30e6; // psi
const poissonsRatio = 0.25;
const edgeLoad = 10; // lb/in

const coefficientFunctions = {
  E: (x, y) => youngsModulus,
  nu: (x, y) => poissonsRatio,
  thickness: (x, y) => plateThickness,
};

// Eq. (10.45): the equations of nodes 2 and 3, in lb/in and lb
const EXPECTED_MATRIX = [
  [93.0e4, -36.0e4, -16.2e4, 14.4e4],
  [-36.0e4, 72.0e4, 21.6e4, -43.2e4],
  [-16.2e4, 21.6e4, 93.0e4, 0.0],
  [14.4e4, -43.2e4, 0.0, 72.0e4],
];
const EXPECTED_LOADS = [800, 0, 800, 0];
const MATRIX_TOLERANCE = 1e-6; // lb/in and lb. The rounded values printed in the book are exact here

// Baseline displacements in inches (see README.md for derivation and verification)
const EXPECTED = {
  u2: 0.00112911143839,
  v2: 0.0001963672066765,
  u3: 0.001011291114384,
  v3: -0.0001080019636721,
};
const TOLERANCE = 4e-12;

// The two triangles of the book (Fig. 10.5), given by hand since the mesh generator does not make a mesh this
// coarse. Reddy numbers the nodes and elements from 1 and FEAScript from 0, so each number is one less than in the
// book
const bookMesh = {
  version: 1,
  dimension: 2,
  nodes: { x: [0, width, width, 0], y: [0, 0, height, height] },
  elementBlocks: [
    {
      type: "triangle",
      order: "linear",
      // The nodes of each triangle, 1-2-3 and 1-3-4 in the book. Their order gives the sides their numbers, so
      // boundaries must follow it: a mismatch gives wrong displacements without an error.
      // FEAScript runs around a triangle the other way, so setMesh turns both, sides included, and logs it
      connectivity: [
        [0, 1, 2],
        [0, 2, 3],
      ],
    },
  ],
  // The triangle edges on each boundary, as [element, side]. In a triangle with the nodes [a, b, c], side 0 is
  // the edge a-c, side 1 is a-b and side 2 is b-c
  boundaries: {
    bottom: { sides: [[0, 1]] }, // Element 0, edge between nodes 0 and 1
    right: { sides: [[0, 2]] }, // Element 0, edge between nodes 1 and 2
    top: { sides: [[1, 2]] }, // Element 1, edge between nodes 2 and 3
    left: { sides: [[1, 0]] }, // Element 1, edge between nodes 0 and 3
  },
};
const quadrilaterals = (divisions) => ({ elements: "quadrilaterals", elementOrder: "linear", divisions });

// Solves on a given mesh, or on the one generated from a meshConfig
function runSimulation({ mesh, meshConfig }) {
  const model = new FEAScriptModel();

  model.setModelConfig("structuralPlate", { solver: { method: "lusolve" }, coefficientFunctions });
  model.setUnits(units);
  if (mesh) {
    model.setMesh(mesh);
  } else {
    model.setGeometry({ rectangle: [width, height] });
    model.setMeshConfig(meshConfig);
  }

  model.addBoundaryCondition("left", { type: "fixed" });
  model.addBoundaryCondition("right", { type: "edgeLoad", px: edgeLoad, py: 0 });

  return { model, result: model.solve() };
}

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

basicLog("");
basicLog("================================");
basicLog("Starting regression test for the 2D structural plate model...");

const { model, result } = runSimulation({ mesh: bookMesh });
const { solutionVector, fields } = result;
const meshData = prepareMesh(model);
const { nodesXCoordinates, nodesYCoordinates, nop } = meshData;

basicLog("");
basicLog("[1] Mesh of Example 10.1");

// Node numbers of the book: 1 bottom left, 2 bottom right, 3 top right, 4 top left
assert(
  Array.from(nodesXCoordinates).join() === [0, width, width, 0].join() &&
    Array.from(nodesYCoordinates).join() === [0, 0, height, height].join(),
  "the 4 nodes are at the corners, numbered as in the book",
);
assert(
  nop.length === 2 && nop.every((elementNodes) => elementNodes.includes(1) && elementNodes.includes(3)),
  `2 triangles share the diagonal 1-3, got elements ${JSON.stringify(nop)}`,
);

// Assemble without the support, as the book deletes the rows and columns of the fixed nodes 1 and 4. The assembly
// converts no units, so with the data in inches and pounds the matrix is in lb/in, as in the book
basicLog("");
basicLog("[2] Stiffness matrix and load vector of Eq. (10.45)");

const { jacobianMatrix: Kraw, residualVector: Fraw } = assembleStructuralPlateMat(
  meshData,
  { right: ["edgeLoad", edgeLoad, 0] },
  coefficientFunctions,
);
const denseMatrix = Kraw.toDense();
const freeDOFs = [2, 3, 4, 5]; // [U2, V2, U3, V3]

EXPECTED_MATRIX.forEach((expectedRow, i) => {
  const row = freeDOFs.map((freeDOF) => denseMatrix[freeDOFs[i]][freeDOF]);
  assert(
    row.every((value, j) => Math.abs(value - expectedRow[j]) < MATRIX_TOLERANCE),
    `row ${i + 1} of the matrix: expected [${expectedRow}] lb/in, got [${row}]`,
  );
});
const loads = freeDOFs.map((freeDOF) => Fraw[freeDOF]);
assert(
  loads.every((value, i) => Math.abs(value - EXPECTED_LOADS[i]) < MATRIX_TOLERANCE),
  `load vector: expected [${EXPECTED_LOADS}] lb, got [${loads}]`,
);

basicLog("");
basicLog("[3] Baseline displacement values");

const [u1, u2, u3, u4] = fields.u;
const [v1, v2, v3, v4] = fields.v;

assert(
  [u1, v1, u4, v4].every((value) => value === 0),
  "nodes 1 and 4 (fixed edge): zero displacement",
);
assert(Math.abs(u2 - EXPECTED.u2) < TOLERANCE, `u2: expected ${EXPECTED.u2}, got ${u2}`);
assert(Math.abs(v2 - EXPECTED.v2) < TOLERANCE, `v2: expected ${EXPECTED.v2}, got ${v2}`);
assert(Math.abs(u3 - EXPECTED.u3) < TOLERANCE, `u3: expected ${EXPECTED.u3}, got ${u3}`);
assert(Math.abs(v3 - EXPECTED.v3) < TOLERANCE, `v3: expected ${EXPECTED.v3}, got ${v3}`);

basicLog("");
basicLog("[3b] Named fields u, v and displacementMagnitude");

// The solution vector [u1, v1, u2, v2, ...] stays in SI units, as solved, and the fields are in inches
const INCH = 0.0254; // m
const splitsSolution = (field, offset) =>
  field.every((value, i) => Math.abs(value - solutionVector[2 * i + offset] / INCH) < TOLERANCE);
assert(splitsSolution(fields.u, 0), `field u: the u of the solution vector, got [${Array.from(fields.u)}]`);
assert(splitsSolution(fields.v, 1), `field v: the v of the solution vector, got [${Array.from(fields.v)}]`);
assert(
  Math.abs(fields.displacementMagnitude[1] - Math.sqrt(u2 ** 2 + v2 ** 2)) < TOLERANCE,
  `field displacementMagnitude: sqrt(u² + v²) at node 2, got ${fields.displacementMagnitude[1]}`,
);

// The reactions at the fixed edge are what is left of K u - F, with the system assembled without the support
basicLog("");
basicLog("[4] Global force and moment equilibrium");

function matVec(matrix, vector) {
  return matrix.map((row) => row.reduce((sum, value, colIndex) => sum + value * vector[colIndex], 0));
}
const displacements = [u1, v1, u2, v2, u3, v3, u4, v4];
const reactions = matVec(denseMatrix, displacements).map((value, i) => value - Fraw[i]);
const [reactionX1, reactionY1] = reactions;
const [reactionX4, reactionY4] = reactions.slice(6);

const totalLoad = edgeLoad * height;
const sumForcesX = reactionX1 + reactionX4 + totalLoad;
const sumForcesY = reactionY1 + reactionY4;
// About node 1: a force along x at height y has the moment -y F. The load acts at mid-height
const sumMomentsAboutNode1 = -height * reactionX4 - (height / 2) * totalLoad;

const equilibriumTolerance = 1e-6;
assert(Math.abs(sumForcesX) < equilibriumTolerance, `Force equilibrium along x holds (sum=${sumForcesX})`);
assert(Math.abs(sumForcesY) < equilibriumTolerance, `Force equilibrium along y holds (sum=${sumForcesY})`);
assert(
  Math.abs(sumMomentsAboutNode1) < equilibriumTolerance,
  `Moment equilibrium about node 1 holds (sum=${sumMomentsAboutNode1})`,
);

basicLog("");
basicLog("[5] Displacements of Tables 10.1 and 10.2 at the corner (120, 0) in");

// Displacements in 1e-4 in, with the digits printed in the book
const tableCases = [
  { label: "2 triangles", mesh: bookMesh, expectedU: 11.291, expectedV: 1.9637 },
  { label: "1 × 1 rectangle", meshConfig: quadrilaterals([1, 1]), expectedU: 10.853, expectedV: 2.3256 },
  { label: "2 × 2 rectangles", meshConfig: quadrilaterals([2, 2]), expectedU: 11.078, expectedV: 2.0212 },
  { label: "4 × 4 rectangles", meshConfig: quadrilaterals([4, 4]), expectedU: 11.15, expectedV: 2.0094 },
];
const TABLE_TOLERANCE = { u: 5.1e-4, v: 5.1e-5 }; // Half of the last printed digit

tableCases.forEach(({ label, mesh, meshConfig, expectedU, expectedV }) => {
  const { fields: tableFields, mesh: solvedMesh } = runSimulation({ mesh, meshConfig }).result;
  const { x: nodesX, y: nodesY } = solvedMesh.nodes;
  const cornerIndex = nodesX.findIndex((x, i) => Math.abs(x - width) < 1e-10 && Math.abs(nodesY[i]) < 1e-10);
  const cornerU = tableFields.u[cornerIndex] * 1e4;
  const cornerV = tableFields.v[cornerIndex] * 1e4;
  assert(
    Math.abs(cornerU - expectedU) < TABLE_TOLERANCE.u,
    `${label}: u expected ${expectedU}e-4 in, got ${cornerU}e-4 in`,
  );
  assert(
    Math.abs(cornerV - expectedV) < TABLE_TOLERANCE.v,
    `${label}: v expected ${expectedV}e-4 in, got ${cornerV}e-4 in`,
  );
});

// Under a uniform stress the displacements are linear in x and y. The nodal forces K u of that exact solution
// must then balance the loads of the four edges at every node, so no support is needed
basicLog("");
basicLog("[6] Patch test: uniform stress");

const sigmaX = 3000; // psi
const sigmaY = -1000;
const sigmaXY = 2000;
const strainX = (sigmaX - poissonsRatio * sigmaY) / youngsModulus;
const strainY = (sigmaY - poissonsRatio * sigmaX) / youngsModulus;
const shearStrain = (sigmaXY * 2 * (1 + poissonsRatio)) / youngsModulus;

const patchBoundaryConditions = {
  right: ["edgeLoad", sigmaX * plateThickness, sigmaXY * plateThickness],
  left: ["edgeLoad", -sigmaX * plateThickness, -sigmaXY * plateThickness],
  top: ["edgeLoad", sigmaXY * plateThickness, sigmaY * plateThickness],
  bottom: ["edgeLoad", -sigmaXY * plateThickness, -sigmaY * plateThickness],
};
const PATCH_TOLERANCE = 1e-9; // Largest nodal imbalance, relative to the largest nodal load

const patchMeshes = [
  { elements: "triangles", elementOrder: "linear", size: 40 },
  { elements: "triangles", elementOrder: "quadratic", size: 40 },
  { elements: "quadrilaterals", elementOrder: "linear", divisions: [3, 4] },
  { elements: "quadrilaterals", elementOrder: "quadratic", divisions: [3, 4] },
];

patchMeshes.forEach((meshConfig) => {
  const patchMeshData = prepareMesh({ mesh: generateMesh({ rectangle: [width, height] }, meshConfig) });
  const { jacobianMatrix, residualVector } = assembleStructuralPlateMat(
    patchMeshData,
    patchBoundaryConditions,
    coefficientFunctions,
  );

  const exactSolution = Array.from(patchMeshData.nodesXCoordinates).flatMap((x, i) => {
    const y = patchMeshData.nodesYCoordinates[i];
    return [strainX * x + shearStrain * y, strainY * y];
  });
  const nodalForces = matVec(jacobianMatrix.toDense(), exactSolution);
  const largestLoad = Math.max(...residualVector.map(Math.abs));
  const largestImbalance = Math.max(...nodalForces.map((force, i) => Math.abs(force - residualVector[i])));
  const patchError = largestImbalance / largestLoad;
  assert(
    patchError < PATCH_TOLERANCE,
    `${meshConfig.elementOrder} ${meshConfig.elements}: largest nodal imbalance ${patchError.toExponential(
      3,
    )} (tolerance ${PATCH_TOLERANCE})`,
  );
});

basicLog("");
if (failed > 0) {
  errorLog(`${passed} passed, ${failed} failed.`);
} else {
  basicLog(`${passed} passed, ${failed} failed.`);
}
basicLog("================================");
if (failed > 0) process.exit(1);
