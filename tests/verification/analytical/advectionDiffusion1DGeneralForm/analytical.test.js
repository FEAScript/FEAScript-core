/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2026 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

/**
 * Analytical test for AdvectionDiffusion1DGeneralForm
 *
 * Guards the `generalFormPDE` physics (formerly covered only by stored regression values) with a
 * closed-form solution. With A = 1, B = -Pe, C = 0 and D = 0 on x in [0, 1], and u(0) = 0,
 * u(1) = 1, the equation A u'' + B u' = 0 becomes u'' - Pe u' = 0, whose solution is
 *
 *   u(x) = (1 - e^(Pe x)) / (1 - e^Pe)
 *
 * Unlike the heat conduction case in heatConduction1DVaryingCoefficients, the nodal values here
 * are not exact: Galerkin advection-diffusion only becomes exact at the nodes as the mesh is
 * refined, so each case uses a tolerance sized for its element order and mesh, and the last case
 * asserts that refining the mesh actually reduces the error.
 *
 * Run: node tests/verification/analytical/advectionDiffusion1DGeneralForm/analytical.test.js
 */

import { FEAScriptModel } from "../../../../src/FEAScript.js";
import { basicLog, errorLog } from "../../../../src/utilities/logging.js";

/**
 * Exact solution of the 1D advection-diffusion problem with u(0) = 0 and u(1) = 1
 * @param {number} peclet - Peclet number of the case, Pe = B / A
 * @returns {function} Function returning the exact solution at a coordinate
 */
function analyticalSolution(peclet) {
  return (x) => (1 - Math.exp(peclet * x)) / (1 - Math.exp(peclet));
}

/**
 * Function to solve the 1D advection-diffusion case for one element order and mesh
 * @param {number} peclet - Peclet number of the case, Pe = B / A
 * @param {string} elementOrder - Element order of the mesh
 * @param {number} divisions - Number of elements along the line
 * @param {string} solverMethod - Linear system solver to use
 * @returns {object} Computed solution and node coordinates
 */
function runSimulation(peclet, elementOrder, divisions, solverMethod = "lusolve") {
  const model = new FEAScriptModel();

  model.setModelConfig("generalFormPDE", {
    solver: { method: solverMethod },
    coefficientFunctions: {
      A: () => 1, // Diffusion coefficient
      B: () => -peclet, // Advection coefficient
      C: () => 0, // Reaction coefficient
      D: () => 0, // Source term
    },
  });
  model.setGeometry({ line: 1.0 });
  model.setMeshConfig({ elementOrder, divisions });

  model.addBoundaryCondition("left", { type: "constantValue", value: 0 });
  model.addBoundaryCondition("right", { type: "constantValue", value: 1 });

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
basicLog("Starting analytical test for advection-diffusion in 1D with the general form PDE...");

/**
 * Case 1 - low Peclet number, quadratic elements
 *
 * Pe = 1 keeps the exact solution close to linear, so a quadratic mesh converges quickly: 16
 * elements already reproduce the exact solution to 6e-8. This is the tightest tolerance here.
 */
assertMatchesAnalyticalSolution(
  "Pe = 1, quadratic elements, 16 divisions",
  runSimulation(1, "quadratic", 16),
  analyticalSolution(1),
  1e-6,
);

/**
 * Case 2 - advection-dominated, quadratic elements
 *
 * Pe = 5 puts a boundary layer of thickness 1/Pe at x = 1, where the gradient of the exact
 * solution is steepest and an element integration that drops a term shows up first.
 */
assertMatchesAnalyticalSolution(
  "Pe = 5, quadratic elements, 32 divisions",
  runSimulation(5, "quadratic", 32),
  analyticalSolution(5),
  1e-5,
);

/**
 * Case 3 - advection-dominated, linear elements
 *
 * The same physical case on linear elements, whose larger truncation error needs a finer mesh to
 * reach 1e-3. If the advection term stops being integrated with the 2-point Gauss rule, this case
 * is the one that fails first.
 */
assertMatchesAnalyticalSolution(
  "Pe = 5, linear elements, 64 divisions",
  runSimulation(5, "linear", 64),
  analyticalSolution(5),
  1e-3,
);

/**
 * Case 4 - refining the mesh has to reduce the error
 *
 * A case that only checks one mesh can pass with a wrong but small error. Comparing the same setup
 * on 8 and 32 quadratic elements shows the deviation shrinking with h; the exact rate is not
 * asserted, only that refinement improves the answer by at least an order of magnitude.
 */
{
  const coarse = largestDeviation(runSimulation(5, "quadratic", 8), analyticalSolution(5));
  const fine = largestDeviation(runSimulation(5, "quadratic", 32), analyticalSolution(5));

  assert(
    fine.maxError < coarse.maxError / 10,
    `Refining 8 -> 32 quadratic elements reduces the deviation from ` +
      `${coarse.maxError.toExponential(3)} to ${fine.maxError.toExponential(3)}`,
  );
}

/**
 * Case 5 - the frontal assembler must agree with the matrix assembler
 *
 * `generalFormPDE` has its own frontal path, so it is compared with `lusolve` on the advection-
 * dominated case rather than trusted to share the assembly code.
 */
{
  const luResult = runSimulation(5, "linear", 32);
  const frontalResult = runSimulation(5, "linear", 32, "frontal");

  let maxDifference = 0;
  for (let nodeIndex = 0; nodeIndex < luResult.values.length; nodeIndex++) {
    maxDifference = Math.max(
      maxDifference,
      Math.abs(luResult.values[nodeIndex] - frontalResult.values[nodeIndex]),
    );
  }

  assert(
    maxDifference < 1e-12,
    `Frontal assembler matches lusolve: largest difference ${maxDifference.toExponential(3)} ` +
      `(tolerance 1e-12)`,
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
