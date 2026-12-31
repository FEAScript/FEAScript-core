/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2027 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

// Internal imports
import { jacobiSolver, jacobiSolverThreaded } from "./jacobiSolver.js";
import { mathjsLUSolver } from "./mathjsLUSolver.js";
import { gmresSolver, gmresSolverThreaded } from "./gmresSolver.js";
import { pcgSolver, pcgSolverThreaded } from "./pcgSolver.js";
import { assertWebGPUAvailable } from "./webgpuAvailability.js";
import { SparseMatrix } from "../linalg/sparseMatrix.js";
import { FEAScriptError } from "../utilities/errors.js";
import { basicLog, debugLog, warnOnce } from "../utilities/logging.js";
import * as Comlink from "../vendor/comlink.mjs";
import { startModuleWorker, untilStarted } from "../workers/workerStart.js";

/**
 * Function to stop a solve whose assembled system contains NaN or infinite values. These must not reach the
 * solvers: the sparse LU solver of math.js takes a NaN on the right-hand side for a zero, and returns a finite but
 * wrong solution
 * @param {SparseMatrix|array} jacobianMatrix - The coefficient matrix (SparseMatrix or dense array of arrays)
 * @param {array} residualVector - The right-hand side vector
 * @throws {FEAScriptError} NON_FINITE_VALUES
 */
function validateLinearSystem(jacobianMatrix, residualVector) {
  const advice =
    "Check that the coefficient functions return finite numbers over the whole domain, and that no mesh element is degenerate (zero area or length).";
  const entryIndex = Array.prototype.findIndex.call(residualVector, (value) => !Number.isFinite(value));
  if (entryIndex !== -1) {
    throw new FEAScriptError(
      "NON_FINITE_VALUES",
      `The assembled right-hand side contains NaN or infinite values (first at entry ${entryIndex} of ${residualVector.length}). ${advice}`,
    );
  }

  let matrixIsFinite;
  if (jacobianMatrix instanceof SparseMatrix) {
    matrixIsFinite =
      jacobianMatrix.values.every(Number.isFinite) &&
      [...jacobianMatrix.overflowRows.values()].every((row) => [...row.values()].every(Number.isFinite));
  } else {
    const rows = jacobianMatrix?.toArray?.() ?? jacobianMatrix;
    matrixIsFinite = rows.every((row) => Array.prototype.every.call(row, Number.isFinite));
  }
  if (!matrixIsFinite) {
    throw new FEAScriptError(
      "NON_FINITE_VALUES",
      `The assembled system matrix contains NaN or infinite values. ${advice}`,
    );
  }
}

/**
 * Function to write the message of an iterative solver that did not converge, with what to try next
 * @param {string} methodName - "Jacobi", "PCG" or "GMRES"
 * @param {number} iterations - The iterations made
 * @returns {string} The message
 */
function notConvergedMessage(methodName, iterations) {
  const hint = {
    Jacobi:
      'Raise maxIterations, or use "pcg" (for a symmetric system, such as heat conduction) or "gmres", which need far fewer iterations, or a direct solver such as "lusolve".',
    PCG: 'PCG needs a symmetric positive definite system: for another system use "gmres" or "lusolve"; else raise maxIterations.',
    GMRES: 'Raise maxIterations, or use a direct solver such as "lusolve".',
  }[methodName];
  return `${methodName} method did not converge after ${iterations} iteration${
    iterations === 1 ? "" : "s"
  }. ${hint}`;
}

/**
 * Function to compute the residual of a solution relative to the right-hand side, ‖R − J u‖₂ / ‖R‖₂, in 64-bit
 * floats. It is the same measure for every solver method, so the run reports of the direct and the iterative
 * solvers can be compared
 * @param {SparseMatrix|array} jacobianMatrix - The coefficient matrix (SparseMatrix or dense array of arrays)
 * @param {array} residualVector - The right-hand side vector
 * @param {array} solutionVector - The solution vector
 * @returns {number} The relative residual (the absolute residual for a zero right-hand side)
 */
export function relativeResidual(jacobianMatrix, residualVector, solutionVector) {
  const n = residualVector.length;
  let residualSquared = 0;
  let rightHandSideSquared = 0;
  for (let i = 0; i < n; i++) {
    let product = 0;
    if (jacobianMatrix instanceof SparseMatrix) {
      jacobianMatrix.forEachInRow(i, (j, value) => {
        product += value * solutionVector[j];
      });
    } else {
      const row = jacobianMatrix[i];
      for (let j = 0; j < n; j++) product += row[j] * solutionVector[j];
    }
    residualSquared += (residualVector[i] - product) ** 2;
    rightHandSideSquared += residualVector[i] ** 2;
  }
  return Math.sqrt(residualSquared) / (Math.sqrt(rightHandSideSquared) || 1);
}

/**
 * Function to solve a system of linear equations using different solver methods
 * @param {string} solverMethod - The solver method to use ("lusolve", "jacobi", "pcg" or "gmres")
 * @param {SparseMatrix} jacobianMatrix - The coefficient matrix
 * @param {Array} residualVector - The right-hand side vector
 * @param {object} [options] - Optional parameters for the solver, such as `maxIterations` and `tolerance` (Jacobi
 *  PCG and GMRES), `preconditioner` (PCG: "ic0" (default), "jacobi", "ssor" or "amg"; GMRES: "ilu0" or "jacobi"), `restart` (GMRES),
 *  and `ordering` and `pivotThreshold` (LU decomposition, see mathjsLUSolver)
 * @returns {object} An object containing:
 *  - solutionVector: The solution vector (Float64Array)
 *  - converged: Boolean indicating whether the method converged (always true for direct methods)
 *  - iterations: Number of iterations performed (null for direct methods)
 *  - residual: The residual relative to the right-hand side (see relativeResidual)
 *  - multigrid: The levels of the "amg" preconditioner (see pcgSolver); null without it
 * @throws {FEAScriptError} If the method is unknown, or if it does not converge
 */
export function solveLinearSystem(solverMethod, jacobianMatrix, residualVector, options = {}) {
  // Extract options (the Jacobi and PCG tolerance applies to the residual relative to the right-hand side)
  const {
    maxIterations = 10000,
    tolerance = 1e-8,
    ordering,
    pivotThreshold,
    preconditioner,
    restart,
  } = options;

  let solutionVector = new Float64Array(0);
  let converged = true;
  let iterations = null;
  let multigrid = null;

  validateLinearSystem(jacobianMatrix, residualVector);

  // Solve the linear system based on the specified solver method
  basicLog(`Solving system using ${solverMethod}...`);
  const solveStart = performance.now();

  if (solverMethod === "lusolve") {
    // Use LU decomposition method
    const luSolverResult = mathjsLUSolver(jacobianMatrix, residualVector, {
      matrixType: "sparse",
      ordering,
      pivotThreshold,
    });
    solutionVector = luSolverResult.solutionVector;
  } else if (solverMethod === "jacobi") {
    // Use Jacobi method
    const initialGuess = new Array(residualVector.length).fill(0);
    const jacobiSolverResult = jacobiSolver(jacobianMatrix, residualVector, initialGuess, {
      maxIterations,
      tolerance,
    });

    solutionVector = jacobiSolverResult.solutionVector;
    converged = jacobiSolverResult.converged;
    iterations = jacobiSolverResult.iterations;
    if (converged) debugLog(`Jacobi method converged in ${iterations} iterations`);
  } else if (solverMethod === "pcg") {
    // Use the preconditioned conjugate gradient method (symmetric positive definite systems)
    const initialGuess = new Float64Array(residualVector.length);
    const pcgSolverResult = pcgSolver(jacobianMatrix, residualVector, initialGuess, {
      maxIterations,
      tolerance,
      preconditioner,
    });

    solutionVector = pcgSolverResult.solutionVector;
    converged = pcgSolverResult.converged;
    iterations = pcgSolverResult.iterations;
    multigrid = pcgSolverResult.multigrid;
    if (converged) debugLog(`PCG method converged in ${iterations} iterations`);
  } else if (solverMethod === "gmres") {
    // Use the restarted GMRES method (general, also non-symmetric, systems)
    const initialGuess = new Float64Array(residualVector.length);
    const gmresSolverResult = gmresSolver(jacobianMatrix, residualVector, initialGuess, {
      maxIterations,
      tolerance,
      preconditioner,
      restart,
    });

    solutionVector = gmresSolverResult.solutionVector;
    converged = gmresSolverResult.converged;
    iterations = gmresSolverResult.iterations;
    if (converged) debugLog(`GMRES method converged in ${iterations} iterations`);
  } else {
    throw new FEAScriptError("UNSUPPORTED_SOLVER", `Unknown solver method: ${solverMethod}`);
  }

  debugLog(`${solverMethod}: system solved in ${(performance.now() - solveStart).toFixed(1)} ms`);
  if (!converged) {
    const methodName = { pcg: "PCG", gmres: "GMRES" }[solverMethod] ?? "Jacobi";
    throw new FEAScriptError("NOT_CONVERGED", notConvergedMessage(methodName, iterations));
  }
  basicLog("System solved successfully");

  const residual = relativeResidual(jacobianMatrix, residualVector, solutionVector);
  return { solutionVector, converged, iterations, residual, multigrid };
}

// The errors of an iterative solver after which a default method falls back to "lusolve": the system is not
// symmetric positive definite (UNSUPPORTED_SOLVER), or the iterations did not converge (NOT_CONVERGED). A
// non-symmetric system (e.g. a general form PDE with advection) is expected, and falls back without a warning
const fallbackErrors = ["UNSUPPORTED_SOLVER", "NOT_CONVERGED"];

/**
 * Function to tell whether a linear system falls back to its fallback method after an error, and to say so once
 * @param {object} step - The linear system: solverMethod and fallback (undefined when the method was set)
 * @param {Error} error - The error of the solve with solverMethod
 * @returns {boolean} Whether to solve the system again with step.fallback
 */
export function shouldFallBack(step, error) {
  if (!step.fallback || !fallbackErrors.includes(error?.code)) return false;
  if (error.nonSymmetric) {
    debugLog(
      `The system is not symmetric: solving it with "${step.fallback}" instead of "${step.solverMethod}"`,
    );
    return true;
  }
  warnOnce(
    `solverFallback:${error.code}`,
    `The default solver method "${step.solverMethod}" could not solve the linear system (${error.message}), so it was solved with "${step.fallback}". Set the solver method, e.g. solver: { method: "${step.fallback}" }, to skip the first attempt.`,
  );
  return true;
}

/**
 * Function to solve one linear system of the steps of a solve on this thread, with the fallback of a default
 * method (see FEAScriptModel.resolveSolverMethod)
 * @param {object} step - The linear system: solverMethod, fallback, jacobianMatrix, residualVector and options
 * @returns {object} What solveLinearSystem returns, and method: the method that solved the system
 */
export function solveLinearStep(step) {
  const { solverMethod, jacobianMatrix, residualVector, options } = step;
  try {
    return {
      ...solveLinearSystem(solverMethod, jacobianMatrix, residualVector, options),
      method: solverMethod,
    };
  } catch (error) {
    if (!shouldFallBack(step, error)) throw error;
    return {
      ...solveLinearSystem(step.fallback, jacobianMatrix, residualVector, options),
      method: step.fallback,
    };
  }
}

// Helper to lazily create a default WebGPU compute engine (Comlink + worker)
async function createDefaultComputeEngine() {
  await assertWebGPUAvailable();
  // The WebGPU worker always runs from source, never bundled: it imports the browser modules of wgblas from
  // src/vendor/ by relative path. Source mode (loaded from src/solvers/) finds
  // it in src/workers/; bundle mode (dist/) reaches the src/ folder that the package ships beside dist/.
  // Its imports are all relative, so it needs no import map
  const base = import.meta.url;
  const workerFile = base.includes("/src/solvers/")
    ? "../workers/webgpuWorker.js"
    : "../src/workers/webgpuWorker.js";
  const wrapperUrl = new URL(workerFile, base).href;
  const worker = startModuleWorker(wrapperUrl);
  const computeEngine = Comlink.wrap(worker);
  try {
    await untilStarted(
      worker,
      computeEngine.initialize(),
      wrapperUrl,
      "The WebGPU solver loads its worker from the src/ folder that the package ships beside dist/; with a " +
        "bundler such as Vite or webpack, load FEAScript from a CDN for jacobi-gpu, or serve both folders as " +
        "they are.",
    );
  } catch (error) {
    worker.terminate(); // The caller never receives this worker, so it could not terminate it
    throw error;
  }
  return { computeEngine, worker };
}

/**
 * Function to solve asynchronously a system of linear equations using different solver methods
 * @param {string} solverMethod - The solver method to use: "jacobi-gpu", or "pcg", "jacobi" or "gmres" on
 *  several threads
 * @param {SparseMatrix|array} jacobianMatrix - The coefficient matrix
 * @param {array} residualVector - The right-hand side vector
 * @param {object} [options] - Optional parameters for the solver, such as `maxIterations`, `tolerance`,
 *  `computeEngine` ("jacobi-gpu": an initialized WebGPU compute engine to reuse; when omitted, a temporary one is
 *  created), `threads` (the number of threads of "pcg", "jacobi" and "gmres", used where SharedArrayBuffer is
 *  available and, for "pcg" and "gmres", with the "jacobi" preconditioner; see threadPool.js), and
 *  `preconditioner` and `restart` (as for solveLinearSystem)
 * @returns {Promise<object>} A promise that resolves to an object containing:
 *  - solutionVector: The solution vector (Float64Array)
 *  - converged: Boolean indicating whether the method converged
 *  - iterations: Number of iterations performed
 *  - residual: The residual relative to the right-hand side, in 64-bit floats (see relativeResidual)
 *  - threads: The number of threads the solve used
 *  - multigrid: The levels of the "amg" preconditioner (see pcgSolver); null without it
 * @throws {FEAScriptError} If the method is unknown, or if it does not converge
 */
export async function solveLinearSystemAsync(solverMethod, jacobianMatrix, residualVector, options = {}) {
  // Extract options. The tolerance applies to the residual relative to the right-hand side, as for "jacobi"
  const { maxIterations = 10000, tolerance = 1e-8 } = options;

  basicLog(`Solving system using ${solverMethod}...`);
  const solveStart = performance.now();

  // Normalize inputs (the WebGPU Jacobi solver works on the matrix in CSR format)
  const systemMatrix =
    jacobianMatrix instanceof SparseMatrix
      ? jacobianMatrix
      : SparseMatrix.fromDense(Array.isArray(jacobianMatrix) ? jacobianMatrix : jacobianMatrix?.toArray?.());
  const rightHandSideVector = Array.isArray(residualVector)
    ? residualVector
    : residualVector?.toArray?.() ?? residualVector;

  validateLinearSystem(systemMatrix, rightHandSideVector);

  let created = null;
  let computeEngine = null;

  let solutionVector = new Float64Array(0);
  let converged = true;
  let iterations;
  let threads = 1;
  let multigrid = null;

  const threadedSolvers = {
    pcg: pcgSolverThreaded,
    jacobi: jacobiSolverThreaded,
    gmres: gmresSolverThreaded,
  };
  if (threadedSolvers[solverMethod]) {
    const { preconditioner, restart } = options;
    const threadedResult = await threadedSolvers[solverMethod](
      systemMatrix,
      rightHandSideVector,
      new Float64Array(rightHandSideVector.length),
      { maxIterations, tolerance, preconditioner, restart, threads: options.threads },
    );
    ({ solutionVector, converged, iterations, threads, multigrid = null } = threadedResult);
    if (converged) debugLog(`${solverMethod} converged in ${iterations} iterations on ${threads} thread(s)`);
  } else if (solverMethod === "jacobi-gpu") {
    // Reuse the caller's compute engine, or spin up a temporary worker-backed one
    if (options.computeEngine) {
      computeEngine = options.computeEngine;
    } else {
      created = await createDefaultComputeEngine();
      computeEngine = created.computeEngine;
    }

    const initialGuess = new Array(rightHandSideVector.length).fill(0);
    let result;

    result = await computeEngine.webgpuJacobiSolver(systemMatrix.toCSR(), rightHandSideVector, initialGuess, {
      maxIterations,
      tolerance,
    });
    solutionVector = Float64Array.from(result.solutionVector);
    converged = result.converged;
    iterations = result.iterations;
    if (converged) debugLog(`Jacobi method converged in ${iterations} iterations`);
  } else {
    throw new FEAScriptError("UNSUPPORTED_SOLVER", `Unknown solver method: ${solverMethod}`);
  }

  debugLog(`${solverMethod}: system solved in ${(performance.now() - solveStart).toFixed(1)} ms`);

  if (created) {
    await computeEngine?.destroy?.().catch(() => {});
    created.worker.terminate();
  }

  if (!converged) {
    const methodName = { pcg: "PCG", gmres: "GMRES" }[solverMethod] ?? "Jacobi";
    throw new FEAScriptError("NOT_CONVERGED", notConvergedMessage(methodName, iterations));
  }
  basicLog(`System solved successfully (${solverMethod})`);

  const residual = relativeResidual(systemMatrix, rightHandSideVector, solutionVector);
  return { solutionVector, converged, iterations, residual, threads, multigrid };
}
