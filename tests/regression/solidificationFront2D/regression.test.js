/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2027 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

/**
 * Regression test for SolidificationFront2D
 *
 * Replicates the physical setup from solidificationFront2D.js for linear and quadratic
 * quadrilaterals (structured and Gmsh meshes) and triangles (Gmsh meshes) and every applicable
 * solver method (lusolve, frontal, gmres), and asserts the value at (x=2, y=2) and the nodal mean value
 * against known good values
 *
 * Run: node tests/regression/solidificationFront2D/regression.test.js (or npm test)
 */

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { FEAScriptModel } from "../../../src/FEAScript.js";
import { importGmshMesh } from "../../../src/io/gmshReader.js";
import { basicLog, errorLog } from "../../../src/utilities/logging.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const meshesDirectory = path.join(__dirname, "../../meshes");

const EXPECTED_X = 2;
const EXPECTED_Y = 2;
const TOLERANCE = 1e-4;
const solverMethods = ["lusolve", "frontal", "gmres"];

const structuredMesh = (elementOrder) => ({
  geometry: { rectangle: [4, 2] },
  meshConfig: { elements: "quadrilaterals", elementOrder, divisions: [12, 8] },
});

const cases = [
  {
    label: "12 × 8 linear quadrilaterals",
    mesh: structuredMesh("linear"),
    expectedU: 1.9612,
    expectedMeanU: 0.59658,
  },
  {
    label: "12 × 8 quadratic quadrilaterals",
    mesh: structuredMesh("quadratic"),
    expectedU: 1.98119,
    expectedMeanU: 0.6286,
  },
  {
    label: "Gmsh linear quadrilaterals (rect_quad_linear.msh)",
    meshFile: "rect_quad_linear.msh",
    elementOrder: "linear",
    expectedU: 1.89534,
    expectedMeanU: 0.53004,
  },
  {
    label: "Gmsh quadratic quadrilaterals (rect_quad_quadratic.msh)",
    meshFile: "rect_quad_quadratic.msh",
    elementOrder: "quadratic",
    expectedU: 1.95905,
    expectedMeanU: 0.59014,
  },
  {
    label: "Gmsh linear triangles (rect_triang_linear.msh)",
    meshFile: "rect_triang_linear.msh",
    elementOrder: "linear",
    expectedU: 1.8921,
    expectedMeanU: 0.54573,
  },
  {
    label: "Gmsh quadratic triangles (rect_triang_quadratic.msh)",
    meshFile: "rect_triang_quadratic.msh",
    elementOrder: "quadratic",
    expectedU: 1.96578,
    expectedMeanU: 0.59833,
  },
];

async function getMeshSource({ mesh, meshFile }) {
  if (mesh) return mesh;
  const meshContent = fs.readFileSync(path.join(meshesDirectory, meshFile), "utf8");
  return { mesh: await importGmshMesh({ text: async () => meshContent }) };
}

// A mesh source is either a geometry with its mesh configuration, or a mesh object (e.g. imported from Gmsh)
function setMeshSource(model, source) {
  if (source.mesh) {
    model.setMesh(source.mesh);
  } else {
    model.setGeometry(source.geometry);
    model.setMeshConfig(source.meshConfig);
  }
}

function runSimulation(meshSource, solverMethod) {
  const model = new FEAScriptModel();

  model.setModelConfig("frontPropagation", { solver: { method: solverMethod } });
  setMeshSource(model, meshSource);

  // Fixed bottom, left and right sides, free top side; the boundary names are the same for both mesh kinds
  model.addBoundaryCondition("bottom", { type: "constantValue", value: 0 });
  model.addBoundaryCondition("left", { type: "constantValue", value: 0 });
  model.addBoundaryCondition("top", { type: "zeroGradient" });
  model.addBoundaryCondition("right", { type: "constantValue", value: 0 });

  return model.solve();
}

function assert(condition, message) {
  if (!condition) {
    errorLog(`FAIL: ${message}`);
    failed++;
  } else {
    basicLog(`PASS: ${message}`);
    passed++;
  }
}

let passed = 0;
let failed = 0;

basicLog("");
basicLog("================================");
basicLog("Starting regression test for the solidification front in 2D...");

for (const testCase of cases) {
  const meshConfig = await getMeshSource(testCase);

  for (const solverMethod of solverMethods) {
    const label = `${testCase.label}, ${solverMethod}`;
    const { solutionVector, nodesCoordinates } = runSimulation(meshConfig, solverMethod);
    const { nodesXCoordinates, nodesYCoordinates } = nodesCoordinates;
    const values = Array.from(solutionVector);

    const nodeIndex = nodesXCoordinates.findIndex(
      (x, i) => Math.abs(x - EXPECTED_X) < 1e-10 && Math.abs(nodesYCoordinates[i] - EXPECTED_Y) < 1e-10,
    );
    assert(nodeIndex !== -1, `${label}: found node at (x=${EXPECTED_X}, y=${EXPECTED_Y})`);

    const u = values[nodeIndex];
    assert(
      Math.abs(u - testCase.expectedU) < TOLERANCE,
      `${label}: value at (x=${EXPECTED_X}, y=${EXPECTED_Y}): expected ${testCase.expectedU}, got ${u} (tolerance ${TOLERANCE})`,
    );

    const meanU = values.reduce((sum, value) => sum + value, 0) / values.length;
    assert(
      Math.abs(meanU - testCase.expectedMeanU) < TOLERANCE,
      `${label}: nodal mean value: expected ${testCase.expectedMeanU}, got ${meanU} (tolerance ${TOLERANCE})`,
    );
  }
}

basicLog("");
if (failed > 0) {
  errorLog(`${passed} passed, ${failed} failed.`);
} else {
  basicLog(`${passed} passed, ${failed} failed.`);
}
basicLog("================================");
if (failed > 0) process.exit(1);
