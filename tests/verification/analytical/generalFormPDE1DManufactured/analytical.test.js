/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2026 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

/**
 * Analytical test for GeneralFormPDE1DManufactured
 *
 * Guards the `generalFormPDE` physics with a manufactured solution: the source term is derived
 * from a chosen closed-form u, so the expected nodal values never come from solver output.
 *
 * On x in [0, 1] the model solves (A u')' + B u' + C u = D with
 *
 *   A(x) = 1 + x,   B(x) = x,   C(x) = -1 - x^2
 *
 * and the manufactured solution
 *
 *   u(x) = sin(2x) + x^3
 *
 * whose derivatives are
 *
 *   u'(x) = 2 cos(2x) + 3x^2,   u''(x) = -4 sin(2x) + 6x,   A'(x) = 1
 *
 * Substituting u into the PDE gives the source term
 *
 *   D = (A u')' + B u' + C u = A u'' + A' u' + B u' + C u
 *     = (1 + x) u'' + (1 + x) u' - (1 + x^2) u
 *
 * Both boundaries are `constantValue` with the values of u: u(0) = 0 and u(1) = sin(2) + 1.
 *
 * Linear elements converge at second order in the nodal values and quadratic elements at fourth
 * order, since in 1D the nodal values are superconvergent (better than the O(h^3) of the L2
 * norm), so convergence is asserted on a sequence of refined meshes.
 *
 * Run: node tests/verification/analytical/generalFormPDE1DManufactured/analytical.test.js
 */

import { FEAScriptModel } from "../../../../src/FEAScript.js";
import { basicLog, errorLog } from "../../../../src/utilities/logging.js";

/**
 * Exact solution of the manufactured problem
 * @param {number} x - Coordinate along the line
 * @returns {number} Value of u at the coordinate
 */
function exactSolution(x) {
  return Math.sin(2 * x) + x ** 3;
}

/**
 * First derivative of the exact solution
 * @param {number} x - Coordinate along the line
 * @returns {number} Value of u' at the coordinate
 */
function exactDerivative(x) {
  return 2 * Math.cos(2 * x) + 3 * x ** 2;
}

/**
 * Second derivative of the exact solution
 * @param {number} x - Coordinate along the line
 * @returns {number} Value of u'' at the coordinate
 */
function exactSecondDerivative(x) {
  return -4 * Math.sin(2 * x) + 6 * x;
}

/**
 * Coefficient functions of the general form PDE
 *
 * The source term is the manufactured one from the header,
 * D = (1 + x) u'' + (1 + x) u' - (1 + x^2) u, written out so it can be checked by eye.
 */
const coefficientFunctions = {
  A: (x) => 1 + x, // Diffusion coefficient
  B: (x) => x, // Advection coefficient
  C: (x) => -(1 + x ** 2), // Reaction coefficient
  D: (x) =>
    (1 + x) * exactSecondDerivative(x) + (1 + x) * exactDerivative(x) - (1 + x ** 2) * exactSolution(x),
};

/**
 * Function to solve the manufactured case for one element order and mesh
 * @param {string} elementOrder - Element order of the mesh
 * @param {number} divisions - Number of elements along the line
 * @returns {object} Computed solution and node coordinates
 */
function runSimulation(elementOrder, divisions) {
  const model = new FEAScriptModel();

  model.setModelConfig("generalFormPDE", {
    solver: { method: "lusolve" },
    coefficientFunctions,
  });
  model.setGeometry({ line: 1.0 });
  model.setMeshConfig({ elementOrder, divisions });

  model.addBoundaryCondition("left", { type: "constantValue", value: exactSolution(0) });
  model.addBoundaryCondition("right", { type: "constantValue", value: exactSolution(1) });

  const { solutionVector, nodesCoordinates } = model.solve();

  return {
    values: Array.from(solutionVector),
    nodesXCoordinates: nodesCoordinates.nodesXCoordinates,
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

/**
 * Function returning the largest deviation between the computed values and an exact solution
 * @param {object} result - Object containing the computed values and node coordinates
 * @param {function} exactSolution - Function returning the exact value at a coordinate
 * @returns {object} Largest deviation and the node where it occurs
 */
function largestDeviation(result, exactSolution) {
  const { values, nodesXCoordinates } = result;

  let maxError = 0;
  let maxErrorNodeIndex = 0;
  for (let nodeIndex = 0; nodeIndex < values.length; nodeIndex++) {
    const error = Math.abs(values[nodeIndex] - exactSolution(nodesXCoordinates[nodeIndex]));
    if (error > maxError) {
      maxError = error;
      maxErrorNodeIndex = nodeIndex;
    }
  }

  return { maxError, maxErrorNodeIndex };
}

/**
 * Function to assert that every nodal value matches an analytical solution within a tolerance
 * @param {string} label - Description of the case under test
 * @param {object} result - Object containing the computed values and node coordinates
 * @param {function} exactSolution - Function returning the exact value at a coordinate
 * @param {number} tolerance - Largest accepted nodal deviation
 */
function assertMatchesAnalyticalSolution(label, result, exactSolution, tolerance) {
  const { nodesXCoordinates } = result;
  const { maxError, maxErrorNodeIndex } = largestDeviation(result, exactSolution);

  assert(
    maxError < tolerance,
    `${label}: largest nodal deviation ${maxError.toExponential(3)} at ` +
      `x = ${nodesXCoordinates[maxErrorNodeIndex]} (tolerance ${tolerance})`,
  );
}

basicLog("");
basicLog("================================");
basicLog("Starting manufactured-solution test for the general form PDE in 1D...");

/**
 * Case 1 - nodal accuracy on a single mesh per element order
 *
 * Both meshes are fine enough for the discretization error to dominate round-off, while a lost
 * term in the assembly would move the answer far more than the tolerances allow. The observed
 * deviations are 1.7e-5 on linear elements and 4.0e-6 on quadratic elements, so each tolerance
 * leaves roughly a factor of five of headroom.
 */
assertMatchesAnalyticalSolution(
  "Linear elements, 16 divisions",
  runSimulation("linear", 16),
  exactSolution,
  1e-4,
);

assertMatchesAnalyticalSolution(
  "Quadratic elements, 8 divisions",
  runSimulation("quadratic", 8),
  exactSolution,
  2e-5,
);

/**
 * Case 2 - convergence order
 *
 * Halving h must reduce the nodal deviation at the rate the element order allows: 2 for linear
 * elements, and 4 for quadratic elements because their nodal values are superconvergent in 1D.
 * The finest mesh (64 divisions) still has a deviation of about 1e-9 on quadratic elements, many
 * orders of magnitude above round-off, so the measured rates are not polluted by floating-point
 * noise.
 */
const RATE_TOLERANCE = 0.2;
const divisionsSequence = [8, 16, 32, 64];

for (const { elementOrder, expectedRate } of [
  { elementOrder: "linear", expectedRate: 2 },
  { elementOrder: "quadratic", expectedRate: 4 },
]) {
  const deviations = divisionsSequence.map(
    (divisions) => largestDeviation(runSimulation(elementOrder, divisions), exactSolution).maxError,
  );

  for (let index = 1; index < deviations.length; index++) {
    const rate = Math.log2(deviations[index - 1] / deviations[index]);

    assert(
      Math.abs(rate - expectedRate) < RATE_TOLERANCE,
      `${elementOrder} elements, ${divisionsSequence[index - 1]} -> ${divisionsSequence[index]} ` +
        `divisions: deviation ${deviations[index - 1].toExponential(3)} -> ` +
        `${deviations[index].toExponential(3)}, rate ${rate.toFixed(2)} ` +
        `(expected ${expectedRate} ± ${RATE_TOLERANCE})`,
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
