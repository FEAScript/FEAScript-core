/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2027 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

// Internal imports
import { euclideanNorm, axpy } from "../linalg/blasUtilities.js";
import { solveLinearStep } from "./linearSystemSolver.js";
import { basicLog, warnLog } from "../utilities/logging.js";
import { runFrontalSolver } from "./frontalSolver.js";

// The iterations diverge when an increment is this many times larger than the size of the problem (see
// newtonRaphsonSteps)
const divergenceFactor = 100;

// An increment this small is rounding, whatever the size of the solution (e.g. of a solution that is zero)
const smallestIncrement = 1e-12;

/**
 * Function to solve a system of non-linear equations using the Newton-Raphson method
 * @param {function} assembleMat - Matrix assembler based on the physical model
 * @param {object} context - Context object containing simulation data and options. When
 *  `solverMethod` is "frontal", it must also contain `assembleFront` (element assembler, which
 *  receives the current iterate as `solutionVector`) and `boundaryConditionsHandler`
 *  (see runFrontalSolver). An optional `linearSolverOptions` ({ maxIterations, tolerance }) is passed to the
 *  linear solver of each iteration
 * @returns {object} An object containing:
 *  - solutionVector: The solution vector (Float64Array)
 *  - iterations: The number of iterations performed
 *  - converged: Boolean indicating whether the method converged
 *  - increment: The norm of the last increment, ‖Δu‖₂ (the convergence measure)
 *  - linearIterations: The iterations of the linear solver, summed over the Newton-Raphson iterations (null
 *    for direct solvers)
 *  - multigrid: The levels of the "amg" preconditioner in the last iteration (null without it)
 */

export function newtonRaphson(assembleMat, context = {}) {
  return runLinearSolves(newtonRaphsonSteps(assembleMat, context));
}

/**
 * Function to drive the steps of a solve on this thread: each linear system that the steps yield is solved with
 * solveLinearSystem, and its result sent back
 * @param {Generator} steps - The steps, e.g. of newtonRaphsonSteps or of FEAScriptModel.solve; each yields a linear
 *  system { solverMethod, jacobianMatrix, residualVector, options } and returns its result
 * @returns {*} What the steps return
 */
export function runLinearSolves(steps) {
  let step = steps.next();
  while (!step.done) step = steps.next(solveLinearStep(step.value));
  return step.value;
}

/**
 * Function to run the Newton-Raphson method as steps that yield each linear system to solve, so that it can be
 * driven on this thread (newtonRaphson) or with the threaded solvers of solveAsync. The arguments and the result are
 * those of newtonRaphson
 * @param {function} assembleMat - Matrix assembler based on the physical model
 * @param {object} context - Context object containing simulation data and options (see newtonRaphson)
 * @yields {object} A linear system { solverMethod, jacobianMatrix, residualVector, options }, to be answered with
 *  what solveLinearSystem returns for it
 * @returns {object} What newtonRaphson returns
 */
export function* newtonRaphsonSteps(assembleMat, context = {}) {
  let errorNorm = 0;
  let converged = false;
  let iterations = 0;
  let jacobianMatrix = [];
  let residualVector = [];
  let linearIterations = null;
  let multigrid = null;
  let divergenceLimit = null; // Set at the first increment
  let solutionSize = 0; // The largest norm of the iterates and increments so far

  // Extract context
  const { maxIterations = 100, tolerance = 1e-4 } = context;

  // Calculate system size
  const totalNodes = context.meshData.nodesXCoordinates.length;

  // Initialize solution and update vectors as zero-filled typed arrays
  let solutionVector = new Float64Array(totalNodes);
  let deltaX = new Float64Array(totalNodes);

  // Initialize solution from context if available
  if (context.initialSolution && context.initialSolution.length === totalNodes) {
    solutionVector = new Float64Array(context.initialSolution);
  }

  while (iterations < maxIterations && !converged) {
    // Update solution: solutionVector += deltaX (BLAS daxpy)
    axpy(1.0, deltaX, solutionVector);

    // Check if using frontal solver
    if (context.solverMethod === "frontal") {
      const frontalResult = runFrontalSolver(
        (elementArgs) => context.assembleFront({ ...elementArgs, solutionVector }),
        context.meshData,
        context.boundaryConditionsHandler,
        solutionVector, // Dirichlet values are imposed as increments to the current iterate
      );
      deltaX = frontalResult.solutionVector;
    } else {
      // Compute Jacobian and residual matrices
      ({ jacobianMatrix, residualVector } = assembleMat(
        context.meshData,
        context.boundaryConditions,
        solutionVector, // The solution vector is required in the case of a non-linear equation
        context.eikonalActivationFlag, // Currently used only in the front propagation solver (TODO refactor in case of a solver not needing it)
      ));

      // Solve the linear system based on the specified solver method
      const linearSystemResult = yield {
        solverMethod: context.solverMethod,
        jacobianMatrix,
        residualVector,
        options: context.linearSolverOptions,
      };
      deltaX = linearSystemResult.solutionVector;
      multigrid = linearSystemResult.multigrid ?? null;
      if (linearSystemResult.iterations !== null) {
        linearIterations = (linearIterations ?? 0) + linearSystemResult.iterations;
      }
    }

    // Check convergence
    errorNorm = euclideanNorm(deltaX);

    // Norm for each iteration
    basicLog(`Newton-Raphson iteration ${iterations + 1}: Error norm = ${errorNorm.toExponential(4)}`);

    iterations++;

    // The norm of an increment grows with the values of the solution and with the number of nodes, so an increment
    // is large only next to the first one, which goes from the initial solution to about the size of the solution
    solutionSize = Math.max(solutionSize, errorNorm, euclideanNorm(solutionVector));
    divergenceLimit ??= divergenceFactor * Math.max(1, solutionSize);

    // The tolerance is on the increment, and relative to the solution when that is smaller than 1: a solution of
    // about the size of the tolerance would otherwise converge before it is computed
    if (errorNorm <= Math.max(tolerance * Math.min(1, solutionSize), smallestIncrement)) {
      converged = true;
      axpy(1.0, deltaX, solutionVector); // The last increment, already computed, belongs to the solution
    } else if (!(errorNorm <= divergenceLimit)) {
      warnLog(`Newton-Raphson iterations diverge (error norm ${errorNorm.toExponential(4)}); stopping.`);
      break;
    }
  }

  return {
    solutionVector,
    converged,
    iterations,
    increment: errorNorm,
    linearIterations,
    multigrid,
    jacobianMatrix,
    residualVector,
  };
}
