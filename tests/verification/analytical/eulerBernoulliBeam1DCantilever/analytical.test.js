/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2027 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

/**
 * Analytical test for EulerBernoulliBeam1DCantilever
 *
 * Guards the 1D Euler-Bernoulli beam model (assembleEulerBernoulliBeamMat) against closed-form
 * results. Unlike the tests under tests/regression the expected values are not stored reference
 * numbers, so a tight tolerance is used.
 *
 * Covers:
 *  - Single-element bending stiffness matrix vs. the closed-form textbook
 *    Hermite beam element stiffness matrix (2 independent EI/L combinations)
 *  - Cantilever beam under a tip point load vs. the classical closed-form
 *    solution (w_tip = P*L^3/(3EI), theta_tip = P*L^2/(2EI))
 *
 *  - Uniform load on simply supported and cantilever beams: nodal deflections and rotations
 *  - Cantilever made of two parts with different EI under a tip point load: tip deflection and rotation
 *
 * Run: node tests/verification/analytical/eulerBernoulliBeam1DCantilever/analytical.test.js (or npm test)
 */

import { assembleEulerBernoulliBeamMat } from "../../../../src/physics/eulerBernoulliBeam.js";
import { prepareMesh } from "../../../../src/mesh/meshUtils.js";
import { generateLineMesh } from "../../../../src/mesh/structuredMesh.js";
import { solveLinearSystem } from "../../../../src/solvers/linearSystemSolver.js";
import { basicLog, errorLog } from "../../../../src/utilities/logging.js";

basicLog("");
basicLog("================================");
basicLog("Starting analytical test for the Euler-Bernoulli beam in 1D (cantilever)...");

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

/**
 * Closed-form Euler-Bernoulli beam element stiffness matrix for constant EI,
 * DOF order [w1, theta1, w2, theta2] (see e.g. any FEM textbook)
 */
function closedFormBeamStiffness(EI, L) {
  const c = EI / L ** 3;
  return [
    [12 * c, 6 * L * c, -12 * c, 6 * L * c],
    [6 * L * c, 4 * L ** 2 * c, -6 * L * c, 2 * L ** 2 * c],
    [-12 * c, -6 * L * c, 12 * c, -6 * L * c],
    [6 * L * c, 2 * L ** 2 * c, -6 * L * c, 4 * L ** 2 * c],
  ];
}

function maxAbsDiff(A, B) {
  let diff = 0;
  for (let i = 0; i < A.length; i++) {
    for (let j = 0; j < A[i].length; j++) {
      diff = Math.max(diff, Math.abs(A[i][j] - B[i][j]));
    }
  }
  return diff;
}

basicLog("");
basicLog("[1] Single-element stiffness matrix vs. closed-form Hermite beam matrix");

for (const [EI, L] of [
  [2.0e6, 5],
  [7.5e4, 2.5],
]) {
  const meshData = prepareMesh({
    getMesh: () => generateLineMesh(L, { elementOrder: "linear", divisions: 1 }),
  });
  const { jacobianMatrix } = assembleEulerBernoulliBeamMat(meshData, {}, { EI: () => EI });
  const diff = maxAbsDiff(jacobianMatrix.toDense(), closedFormBeamStiffness(EI, L));
  assert(diff < 1e-6, `Element stiffness matches closed-form matrix for EI=${EI}, L=${L} (diff=${diff})`);
}

basicLog("");
basicLog("[2] Cantilever beam under a tip point load");

const L = 4;
const EI = 1.0e5;
const P = -1000; // Downward tip load

const meshData = prepareMesh({
  getMesh: () => generateLineMesh(L, { elementOrder: "linear", divisions: 1 }),
});
const { jacobianMatrix, residualVector } = assembleEulerBernoulliBeamMat(
  meshData,
  { 1: [["fixed"]], 2: [["force", P]] }, // The internal array form of the assembler
  { EI: () => EI },
);
const { solutionVector } = solveLinearSystem("lusolve", jacobianMatrix, residualVector);
const flatSolution = Array.from(solutionVector);

const wExact = (P * L ** 3) / (3 * EI);
const thetaExact = (P * L ** 2) / (2 * EI);
const tolerance = 1e-9;

assert(
  Math.abs(flatSolution[0]) < tolerance && Math.abs(flatSolution[1]) < tolerance,
  "Clamped end has zero deflection and rotation",
);
assert(
  Math.abs(flatSolution[2] - wExact) < tolerance,
  `Tip deflection matches closed form (got ${flatSolution[2]}, expected ${wExact})`,
);
assert(
  Math.abs(flatSolution[3] - thetaExact) < tolerance,
  `Tip rotation matches closed form (got ${flatSolution[3]}, expected ${thetaExact})`,
);

basicLog("");
basicLog("[3] Uniform distributed load, simply supported and cantilever");

// The model defines positive q and w in the same direction.
const q = -250;
const distributedMesh = prepareMesh({
  getMesh: () => generateLineMesh(L, { elementOrder: "linear", divisions: 4 }),
});
const lastNode = distributedMesh.totalNodesX;

for (const { label, supports, deflection, rotation } of [
  {
    label: "Simply supported",
    supports: { 1: [["pinned"]], [lastNode]: [["pinned"]] },
    deflection: (x) => (q * x * (L ** 3 - 2 * L * x ** 2 + x ** 3)) / (24 * EI),
    rotation: (x) => (q * (L ** 3 - 6 * L * x ** 2 + 4 * x ** 3)) / (24 * EI),
  },
  {
    label: "Cantilever",
    supports: { 1: [["fixed"]] },
    deflection: (x) => (q * x ** 2 * (6 * L ** 2 - 4 * L * x + x ** 2)) / (24 * EI),
    rotation: (x) => (q * x * (3 * L ** 2 - 3 * L * x + x ** 2)) / (6 * EI),
  },
]) {
  const system = assembleEulerBernoulliBeamMat(distributedMesh, supports, { EI: () => EI, q: () => q });
  const { solutionVector } = solveLinearSystem("lusolve", system.jacobianMatrix, system.residualVector);
  distributedMesh.nodesXCoordinates.forEach((x, node) => {
    const w = solutionVector[2 * node];
    const theta = solutionVector[2 * node + 1];
    const expectedW = deflection(x);
    const expectedTheta = rotation(x);
    assert(
      Math.abs(w - expectedW) < tolerance,
      `${label}: deflection at x=${x} (got ${w}, expected ${expectedW})`,
    );
    assert(
      Math.abs(theta - expectedTheta) < tolerance,
      `${label}: rotation at x=${x} (got ${theta}, expected ${expectedTheta})`,
    );
  });
}

basicLog("");
basicLog("[4] Cantilever with two bending stiffnesses under a tip point load");

const a = 2; // EI changes here, so every mesh below has a node at x = a
const EI1 = 2.0e5; // On [0, a]
const EI2 = 5.0e4; // On [a, L]
const steppedW = (P / 3) * ((L ** 3 - (L - a) ** 3) / EI1 + (L - a) ** 3 / EI2);
const steppedTheta = (P / 2) * ((L ** 2 - (L - a) ** 2) / EI1 + (L - a) ** 2 / EI2);

for (const divisions of [2, 4, 8]) {
  const steppedMesh = prepareMesh({
    getMesh: () => generateLineMesh(L, { elementOrder: "linear", divisions }),
  });
  const tipNode = steppedMesh.totalNodesX;
  const system = assembleEulerBernoulliBeamMat(
    steppedMesh,
    { 1: [["fixed"]], [tipNode]: [["force", P]] },
    { EI: (x) => (x < a ? EI1 : EI2) },
  );
  const { solutionVector } = solveLinearSystem("lusolve", system.jacobianMatrix, system.residualVector);
  const w = solutionVector[2 * (tipNode - 1)];
  const theta = solutionVector[2 * (tipNode - 1) + 1];
  assert(
    Math.abs(w - steppedW) < tolerance,
    `Two stiffnesses, ${divisions} elements: tip deflection (got ${w}, expected ${steppedW})`,
  );
  assert(
    Math.abs(theta - steppedTheta) < tolerance,
    `Two stiffnesses, ${divisions} elements: tip rotation (got ${theta}, expected ${steppedTheta})`,
  );
}

basicLog("");
if (failed > 0) {
  errorLog(`${passed} passed, ${failed} failed.`);
} else {
  basicLog(`${passed} passed, ${failed} failed.`);
}
basicLog("================================");
if (failed > 0) process.exit(1);
