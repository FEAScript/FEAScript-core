/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2027 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

/**
 * Analytical test for CreepingFlow2DVaryingViscosity
 *
 * Guards the viscous term of creeping flow, ∇·(μ(∇u + ∇uᵀ)), for a viscosity that varies in space. In the unit
 * square with μ = 1 + x, the stagnation flow
 *
 *   u = x,   v = -y,   p = 2x
 *
 * is an exact solution: the viscous force is 2 dμ/dx = 2 in x and 0 in y, and it balances the pressure gradient.
 * Without the part of ∇uᵀ the pressure would be x instead of 2x. Both Taylor-Hood pairs reproduce these fields
 * exactly, so the tolerance can be 1e-10.
 *
 * The velocity changes along the boundary, which "constantVelocity" cannot describe, so the test sets the exact
 * boundary values in the assembled system itself.
 *
 * Run: node tests/verification/analytical/creepingFlow2DVaryingViscosity/analytical.test.js (or npm test)
 */

import { FEAScriptModel } from "../../../../src/FEAScript.js";
import { prepareMesh } from "../../../../src/mesh/meshUtils.js";
import { assembleCreepingFlowMatrix } from "../../../../src/physics/creepingFlow.js";
import { solveLinearSystem } from "../../../../src/solvers/linearSystemSolver.js";
import { basicLog, errorLog } from "../../../../src/utilities/logging.js";

const TOLERANCE = 1e-10;

const viscosity = (x) => 1 + x;
const exactU = (x) => x;
const exactV = (x, y) => -y;
const exactP = (x) => 2 * x;

function runSimulation(meshConfig) {
  const model = new FEAScriptModel();
  model.setModelConfig("creepingFlow", { coefficientFunctions: { viscosity } });
  model.setGeometry({ rectangle: [1, 1] });
  model.setMeshConfig({ elementOrder: "quadratic", ...meshConfig });
  const meshData = prepareMesh(model);
  const { totalNodes, nodesXCoordinates: x, nodesYCoordinates: y } = meshData;

  // Without boundary conditions, so that every momentum equation is complete
  const { jacobianMatrix, residualVector, pressureNodeIndices } = assembleCreepingFlowMatrix(
    meshData,
    {},
    { viscosity },
  );

  const exact = new Float64Array(residualVector.length);
  const prescribedValues = new Map();
  for (let node = 0; node < totalNodes; node++) {
    exact[node] = exactU(x[node]);
    exact[totalNodes + node] = exactV(x[node], y[node]);
    if ([x[node], y[node]].some((value) => value < 1e-9 || value > 1 - 1e-9)) {
      prescribedValues.set(node, exact[node]);
      prescribedValues.set(totalNodes + node, exact[totalNodes + node]);
    }
  }
  pressureNodeIndices.forEach((node, index) => {
    exact[2 * totalNodes + index] = exactP(x[node]);
  });
  // The pressure level, which a velocity given on the whole boundary leaves free
  prescribedValues.set(2 * totalNodes, exact[2 * totalNodes]);

  jacobianMatrix.imposeDirichletValues(prescribedValues, residualVector);
  const { solutionVector } = solveLinearSystem("lusolve", jacobianMatrix, residualVector);

  const largestDeviation = (start, end) => {
    let largest = 0;
    for (let i = start; i < end; i++) largest = Math.max(largest, Math.abs(solutionVector[i] - exact[i]));
    return largest;
  };
  return {
    u: largestDeviation(0, totalNodes),
    v: largestDeviation(totalNodes, 2 * totalNodes),
    p: largestDeviation(2 * totalNodes, exact.length),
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

basicLog("");
basicLog("================================");
basicLog("Starting analytical test for creeping flow in 2D with a varying viscosity...");

for (const [label, meshConfig] of [
  ["Q2-Q1 quadrilaterals", { elements: "quadrilaterals", divisions: [4, 4] }],
  ["P2-P1 triangles", { elements: "triangles", size: 0.25 }],
]) {
  const deviations = runSimulation(meshConfig);
  for (const [field, exact] of [
    ["u", "x"],
    ["v", "-y"],
    ["p", "2x"],
  ]) {
    assert(
      deviations[field] < TOLERANCE,
      `${label}: ${field} = ${exact}, largest nodal deviation ${deviations[field].toExponential(
        3,
      )} (tolerance ${TOLERANCE})`,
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
