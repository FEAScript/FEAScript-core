/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2027 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

/**
 * Analytical test for HeatConduction2DHollowCylinder
 *
 * A quarter of a hollow cylinder with a constant temperature on the inner arc, convection on the
 * outer arc and symmetry on the two straight sides. The radial temperature profile is closed-form,
 * and the curved outer arc checks the convection boundary term on curved triangle edges.
 *
 * Run: node tests/verification/analytical/heatConduction2DHollowCylinder/analytical.test.js (or npm test)
 */

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { FEAScriptModel } from "../../../../src/FEAScript.js";
import { importGmshMesh } from "../../../../src/io/gmshReader.js";
import { basicLog, errorLog } from "../../../../src/utilities/logging.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const meshesDirectory = path.join(__dirname, "../../../meshes");

const INNER_RADIUS = 1;
const OUTER_RADIUS = 2;
const CONDUCTIVITY = 2;
const INNER_TEMPERATURE = 100;
const CONVECTION_COEFFICIENT = 5;
const AMBIENT_TEMPERATURE = 20;

function analyticalTemperature(radius) {
  return (
    INNER_TEMPERATURE -
    ((INNER_TEMPERATURE - AMBIENT_TEMPERATURE) * Math.log(radius / INNER_RADIUS)) /
      (Math.log(OUTER_RADIUS / INNER_RADIUS) + CONDUCTIVITY / (CONVECTION_COEFFICIENT * OUTER_RADIUS))
  );
}

async function runSimulation(meshFile) {
  const meshContent = fs.readFileSync(path.join(meshesDirectory, meshFile), "utf8");
  const model = new FEAScriptModel();

  model.setModelConfig("heatConduction", {
    solver: { method: "lusolve" },
    coefficientFunctions: { thermalConductivity: CONDUCTIVITY },
  });
  model.setMesh(await importGmshMesh({ text: async () => meshContent }));
  model.addBoundaryCondition("inner", {
    type: "constantTemperature",
    temperature: INNER_TEMPERATURE,
  });
  model.addBoundaryCondition("outer", {
    type: "convection",
    h: CONVECTION_COEFFICIENT,
    ambientTemperature: AMBIENT_TEMPERATURE,
  });
  model.addBoundaryCondition("sides", { type: "symmetry" });

  const { solutionVector, nodesCoordinates } = model.solve();

  return {
    temperatures: Array.from(solutionVector),
    nodesXCoordinates: nodesCoordinates.nodesXCoordinates,
    nodesYCoordinates: nodesCoordinates.nodesYCoordinates,
  };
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

function largestError({ temperatures, nodesXCoordinates, nodesYCoordinates }) {
  let maxError = 0;
  for (let nodeIndex = 0; nodeIndex < temperatures.length; nodeIndex++) {
    const radius = Math.hypot(nodesXCoordinates[nodeIndex], nodesYCoordinates[nodeIndex]);
    maxError = Math.max(maxError, Math.abs(temperatures[nodeIndex] - analyticalTemperature(radius)));
  }
  return maxError;
}

basicLog("");
basicLog("================================");
basicLog("Starting analytical test for solid heat transfer in 2D (hollow cylinder)...");

const cases = [
  { label: "P1 triangles", meshFile: "hollow_cylinder_triang_linear.msh", tolerance: 0.1 },
  { label: "P2 triangles", meshFile: "hollow_cylinder_triang_quadratic.msh", tolerance: 0.01 },
  {
    label: "P2 triangles, refined",
    meshFile: "hollow_cylinder_triang_quadratic_fine.msh",
    tolerance: 0.001,
  },
];

const errors = [];
for (const { label, meshFile, tolerance } of cases) {
  const result = await runSimulation(meshFile);
  const maxError = largestError(result);
  errors.push(maxError);
  assert(
    maxError < tolerance,
    `${label}: largest nodal deviation ${maxError.toExponential(3)} (tolerance ${tolerance})`,
  );
}

assert(
  errors[2] < errors[1] && errors[1] < errors[0],
  `the error falls with the mesh refined: ${errors.map((error) => error.toExponential(3)).join(", ")}`,
);

basicLog("");
if (failed > 0) {
  errorLog(`${passed} passed, ${failed} failed.`);
} else {
  basicLog(`${passed} passed, ${failed} failed.`);
}
basicLog("================================");
if (failed > 0) process.exit(1);
