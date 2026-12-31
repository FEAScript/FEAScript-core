/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2027 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

/**
 * Regression test for HeatConduction2DFin
 *
 * Replicates the physical setup from heatConduction2DFin.js (structured mesh) and
 * heatConduction2DFinGmsh.js (Gmsh meshes) for linear and quadratic quadrilaterals and triangles
 * and every applicable solver method (lusolve, frontal, jacobi, pcg, pcg with
 * the "amg" preconditioner, gmres)
 *
 * Covers:
 *  - Temperature at (x=0, y=2) and nodal mean temperature against known good values
 *  - Patch test on the Gmsh meshes: 1D conduction with convection, reproduced exactly (T = 200 - 60y)
 *    by the direct solvers
 *
 * Run: node tests/regression/heatConduction2DFin/regression.test.js (or npm test)
 */

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { FEAScriptModel } from "../../../src/FEAScript.js";
import { importGmshMesh } from "../../../src/io/gmshReader.js";
import { basicLog, errorLog } from "../../../src/utilities/logging.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const meshesDirectory = path.join(__dirname, "../../meshes");

const EXPECTED_X = 0;
const EXPECTED_Y = 2;
const TOLERANCE = 1e-4;
const PATCH_TOLERANCE = 1e-10;

// The same boundary names for the structured and the Gmsh meshes
const boundaryConditions = {
  bottom: { type: "constantTemperature", temperature: 200 },
  left: { type: "symmetry" },
  top: { type: "convection", h: 1, ambientTemperature: 20 },
  right: { type: "constantTemperature", temperature: 200 },
};

// Patch test (Gmsh meshes): insulated sides give 1D conduction with T(0) = 200 and -dT/dy = h (T - T∞)
// at y = 2. The exact solution T = 200 - 60y is linear, so every element type must reproduce it
const patchBoundaryConditions = {
  bottom: { type: "constantTemperature", temperature: 200 },
  right: { type: "symmetry" },
  top: { type: "convection", h: 1, ambientTemperature: 20 },
  left: { type: "symmetry" },
};

const structuredMesh = (elementOrder) => ({
  geometry: { rectangle: [4, 2] },
  meshConfig: { elements: "quadrilaterals", elementOrder, divisions: [8, 4] },
});

// The Jacobi method requires diagonally dominant matrices, so it is used with linear elements only,
// and not with the distorted elements of the Gmsh linear quadrilateral mesh
const cases = [
  {
    label: "8 × 4 linear quadrilaterals",
    mesh: structuredMesh("linear"),
    solverMethods: ["lusolve", "frontal", "jacobi", "pcg", "pcg/amg", "gmres"],
    expectedT: 81.18725,
    expectedMeanT: 154.46251,
  },
  {
    label: "8 × 4 quadratic quadrilaterals",
    mesh: structuredMesh("quadratic"),
    solverMethods: ["lusolve", "frontal", "pcg", "pcg/amg", "gmres"],
    expectedT: 81.31873,
    expectedMeanT: 153.8364,
  },
  {
    label: "Gmsh linear quadrilaterals (rect_quad_linear.msh)",
    meshFile: "rect_quad_linear.msh",
    elementOrder: "linear",
    solverMethods: ["lusolve", "frontal", "pcg", "pcg/amg", "gmres"],
    expectedT: 81.22583,
    expectedMeanT: 155.7903,
  },
  {
    label: "Gmsh quadratic quadrilaterals (rect_quad_quadratic.msh)",
    meshFile: "rect_quad_quadratic.msh",
    elementOrder: "quadratic",
    solverMethods: ["lusolve", "frontal", "pcg", "pcg/amg", "gmres"],
    expectedT: 81.32071,
    expectedMeanT: 154.97068,
  },
  {
    label: "Gmsh linear triangles (rect_triang_linear.msh)",
    meshFile: "rect_triang_linear.msh",
    elementOrder: "linear",
    solverMethods: ["lusolve", "frontal", "jacobi", "pcg", "pcg/amg", "gmres"],
    expectedT: 81.19625,
    expectedMeanT: 154.83616,
  },
  {
    label: "Gmsh quadratic triangles (rect_triang_quadratic.msh)",
    meshFile: "rect_triang_quadratic.msh",
    elementOrder: "quadratic",
    solverMethods: ["lusolve", "frontal", "pcg", "pcg/amg", "gmres"],
    expectedT: 81.32257,
    expectedMeanT: 154.05011,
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

function runSimulation(meshSource, boundaryConditions, solverMethod) {
  const model = new FEAScriptModel();

  const [method, preconditioner] = solverMethod.split("/"); // e.g. "pcg/amg"
  model.setModelConfig("heatConduction", {
    solver: preconditioner ? { method, preconditioner } : { method },
  });
  setMeshSource(model, meshSource);
  Object.entries(boundaryConditions).forEach(([boundaryKey, condition]) => {
    model.addBoundaryCondition(boundaryKey, condition);
  });

  const { solutionVector, nodesCoordinates } = model.solve({ maxIterations: 200000, tolerance: 1e-8 });

  return {
    temperatures: Array.from(solutionVector),
    nodesXCoordinates: nodesCoordinates.nodesXCoordinates,
    nodesYCoordinates: nodesCoordinates.nodesYCoordinates,
  };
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
basicLog("Starting regression test for solid heat transfer in a 2D fin...");

for (const testCase of cases) {
  const meshConfig = await getMeshSource(testCase);

  for (const solverMethod of testCase.solverMethods) {
    const label = `${testCase.label}, ${solverMethod}`;
    const { temperatures, nodesXCoordinates, nodesYCoordinates } = runSimulation(
      meshConfig,
      boundaryConditions,
      solverMethod,
    );

    // Locate the node at (x=0, y=2) by searching coordinates.
    // This is robust against changes in mesh ordering conventions.
    const nodeIndex = nodesXCoordinates.findIndex(
      (x, i) => Math.abs(x - EXPECTED_X) < 1e-10 && Math.abs(nodesYCoordinates[i] - EXPECTED_Y) < 1e-10,
    );
    assert(nodeIndex !== -1, `${label}: found node at (x=${EXPECTED_X}, y=${EXPECTED_Y})`);

    const T = temperatures[nodeIndex];
    assert(
      Math.abs(T - testCase.expectedT) < TOLERANCE,
      `${label}: temperature at (x=${EXPECTED_X}, y=${EXPECTED_Y}): expected ${testCase.expectedT}, got ${T} (tolerance ${TOLERANCE})`,
    );

    const meanT = temperatures.reduce((sum, value) => sum + value, 0) / temperatures.length;
    assert(
      Math.abs(meanT - testCase.expectedMeanT) < TOLERANCE,
      `${label}: nodal mean temperature: expected ${testCase.expectedMeanT}, got ${meanT} (tolerance ${TOLERANCE})`,
    );
  }

  // Patch test with the direct solvers on the Gmsh meshes
  if (testCase.meshFile) {
    for (const solverMethod of ["lusolve", "frontal"]) {
      const { temperatures, nodesYCoordinates } = runSimulation(
        meshConfig,
        patchBoundaryConditions,
        solverMethod,
      );
      const patchError = Math.max(
        ...temperatures.map((value, i) => Math.abs(value - (200 - 60 * nodesYCoordinates[i]))),
      );
      assert(
        patchError < PATCH_TOLERANCE,
        `${testCase.label}, ${solverMethod}: patch test, largest nodal deviation ${patchError.toExponential(
          3,
        )} (tolerance ${PATCH_TOLERANCE})`,
      );
    }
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
