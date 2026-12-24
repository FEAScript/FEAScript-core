/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2027 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

// Internal imports
import { SparseMatrix } from "../linalg/sparseMatrix.js";
import { createGmresPreconditioner } from "./preconditioners.js";
import { createKernels, gmresIterations } from "./iterations.js";
import { runOnThreads, sharedMemoryAvailable } from "../workers/threadPool.js";

// The Krylov basis size before a restart. Each basis vector costs one vector of memory, and each iteration
// orthogonalizes against all of them, so larger values converge in fewer iterations but cost more per iteration
export const defaultRestart = 50;

/**
 * Function to solve a general (non-symmetric or indefinite) system of linear equations with the restarted
 * generalized minimal residual method, GMRES(m), right-preconditioned with the Jacobi (diagonal) or incomplete LU
 * (ILU(0)) preconditioner
 *
 * Right preconditioning, A M⁻¹ y = b with x = M⁻¹ y, keeps the residual that GMRES minimizes equal to the true
 * residual b − A x, so the method stops on ‖b − A x‖₂ / ‖b‖₂, the same measure as the other iterative solvers.
 * Within a cycle that norm comes from the Givens rotations at no cost; at each restart it is computed again from
 * the matrix, so rounding in the rotations cannot report convergence that the solution does not have
 * @param {SparseMatrix|array} systemMatrix - The system matrix (SparseMatrix or dense array of arrays)
 * @param {array} rightHandSideVector - The right-hand side vector
 * @param {array} initialGuess - Initial guess for solution vector
 * @param {object} [options] - Optional parameters for the solver:
 *  - maxIterations: The most iterations (matrix-vector products) to perform, over all restart cycles (default 10000)
 *  - tolerance: The convergence tolerance on the residual relative to the right-hand side, ‖b − A x‖₂ / ‖b‖₂
 *    (default 1e-8)
 *  - preconditioner: "ilu0" (default) or "jacobi" (see preconditioners.js)
 *  - restart: The Krylov basis size before a restart (default 50)
 * @returns {object} An object containing:
 *  - solutionVector: The solution vector (Float64Array)
 *  - iterations: The number of iterations performed
 *  - converged: Boolean indicating whether the method converged
 * @throws {FEAScriptError} UNSUPPORTED_SOLVER if the preconditioner cannot be built (a zero pivot)
 */
export function gmresSolver(systemMatrix, rightHandSideVector, initialGuess, options = {}) {
  const { csr, precondition, parameters } = prepareGmres(systemMatrix, options);
  const vectors = gmresVectors(rightHandSideVector, initialGuess, parameters.restart);
  const outcome = gmresIterations(createKernels(vectors, csr, { precondition }), parameters);
  return { solutionVector: vectors[0], iterations: outcome.iterations, converged: outcome.converged };
}

/**
 * Function to solve a general system with GMRES, as gmresSolver does, on several threads (see threadPool.js). The
 * result is the same, bit for bit, on any number of threads. The threads need SharedArrayBuffer and the Jacobi
 * preconditioner (ILU(0) is sequential); without them, or with threads ≤ 1, the solve runs on this thread
 * @param {SparseMatrix|array} systemMatrix - The system matrix (SparseMatrix or dense array of arrays)
 * @param {array} rightHandSideVector - The right-hand side vector
 * @param {array} initialGuess - Initial guess for solution vector
 * @param {object} [options] - The options of gmresSolver, and threads: the number of threads
 * @returns {Promise<object>} What gmresSolver returns, and threads: the number of threads used
 * @throws {FEAScriptError} UNSUPPORTED_SOLVER if the preconditioner cannot be built; INTERNAL_ERROR if a worker
 *  fails
 */
export async function gmresSolverThreaded(systemMatrix, rightHandSideVector, initialGuess, options = {}) {
  const { threads = 1, preconditioner = "ilu0" } = options;
  if (!(threads > 1 && preconditioner === "jacobi" && sharedMemoryAvailable())) {
    return { ...gmresSolver(systemMatrix, rightHandSideVector, initialGuess, options), threads: 1 };
  }
  const { csr, parameters } = prepareGmres(systemMatrix, options);

  // The inverse diagonal, as the Jacobi preconditioner of gmresSolver computes it, so the result is the same
  const { rowPointers, columnIndices, values } = csr;
  const n = rowPointers.length - 1;
  const inverseDiagonal = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    for (let k = rowPointers[i]; k < rowPointers[i + 1]; k++) {
      if (columnIndices[k] === i) inverseDiagonal[i] = 1 / values[k];
    }
  }

  let threadedRun;
  try {
    threadedRun = await runOnThreads({
      routine: "gmres",
      csr,
      inverseDiagonal,
      vectors: gmresVectors(rightHandSideVector, initialGuess, parameters.restart),
      parameters,
      threads,
    });
  } catch (error) {
    // A page that cannot start the workers (e.g. its Content-Security-Policy refuses blob: workers) solves here
    if (error?.code !== "WORKER_UNAVAILABLE") throw error;
    return { ...gmresSolver(systemMatrix, rightHandSideVector, initialGuess, options), threads: 1 };
  }
  const { outcome, solutionVector } = threadedRun;
  return { solutionVector, iterations: outcome.iterations, converged: outcome.converged, threads };
}

/**
 * Function to prepare a GMRES solve: the matrix in CSR format, its preconditioner and the parameters of the
 * iterations, with their defaults
 * @param {SparseMatrix|array} systemMatrix - The system matrix (SparseMatrix or dense array of arrays)
 * @param {object} options - The options of gmresSolver
 * @returns {object} csr, precondition (apply(r, z), which sets z = M⁻¹ r) and parameters (maxIterations,
 *  tolerance, restart)
 * @throws {FEAScriptError} UNSUPPORTED_SOLVER if the preconditioner cannot be built (a zero pivot)
 */
function prepareGmres(systemMatrix, options) {
  // Defaults as in solveLinearSystem: without them the loop would neither converge nor reach a limit
  const {
    maxIterations = 10000,
    tolerance = 1e-8,
    preconditioner = "ilu0",
    restart = defaultRestart,
  } = options;

  // Convert the system matrix to compressed sparse row (CSR) format
  const sparseMatrix =
    systemMatrix instanceof SparseMatrix ? systemMatrix : SparseMatrix.fromDense(systemMatrix);
  const csr = sparseMatrix.toCSR();
  const n = sparseMatrix.size;

  // z = M⁻¹ r
  const precondition = createGmresPreconditioner(preconditioner, csr, n);
  const m = Math.max(1, Math.min(restart, n));
  return { csr, precondition, parameters: { maxIterations, tolerance, restart: m } };
}

/**
 * Function to create the vectors of gmresIterations: x (the initial guess), b, preconditioned, work and the m + 1
 * vectors of the Krylov basis
 * @param {array} rightHandSideVector - The right-hand side vector
 * @param {array} initialGuess - Initial guess for solution vector
 * @param {number} m - The size of the Krylov basis before a restart
 * @returns {Float64Array[]} The vectors, in the order of gmresIterations
 */
function gmresVectors(rightHandSideVector, initialGuess, m) {
  const n = rightHandSideVector.length;
  const vectors = [Float64Array.from(initialGuess), Float64Array.from(rightHandSideVector)];
  for (let k = 0; k < m + 3; k++) vectors.push(new Float64Array(n));
  return vectors;
}
