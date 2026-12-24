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
import { createKernels, jacobiIterations } from "./iterations.js";
import { runOnThreads, sharedMemoryAvailable } from "../workers/threadPool.js";

/**
 * Function to solve a system of linear equations using the Jacobi iterative method (CPU synchronous version)
 * @param {SparseMatrix|array} systemMatrix - The system matrix (SparseMatrix or dense array of arrays)
 * @param {array} rightHandSideVector - The right-hand side vector
 * @param {array} initialGuess - Initial guess for solution vector
 * @param {object} [options] - Optional parameters for the solver, such as `maxIterations` and `tolerance`
 * @returns {object} An object containing:
 *  - solutionVector: The solution vector (Float64Array)
 *  - iterations: The number of iterations performed
 *  - converged: Boolean indicating whether the method converged
 */
export function jacobiSolver(systemMatrix, rightHandSideVector, initialGuess, options = {}) {
  const { csr, diagonal, inverseDiagonal } = prepareJacobi(systemMatrix);
  const vectors = jacobiVectors(rightHandSideVector, initialGuess, diagonal.length);
  const outcome = jacobiIterations(createKernels(vectors, csr, { diagonal, inverseDiagonal }), options);
  return { solutionVector: vectors[0], iterations: outcome.iterations, converged: outcome.converged };
}

/**
 * Function to solve a system of linear equations with the Jacobi method, as jacobiSolver does, on several threads
 * (see threadPool.js). The result is the same, bit for bit, on any number of threads. Without SharedArrayBuffer,
 * or with threads ≤ 1, the solve runs on this thread
 * @param {SparseMatrix|array} systemMatrix - The system matrix (SparseMatrix or dense array of arrays)
 * @param {array} rightHandSideVector - The right-hand side vector
 * @param {array} initialGuess - Initial guess for solution vector
 * @param {object} [options] - The options of jacobiSolver, and threads: the number of threads
 * @returns {Promise<object>} What jacobiSolver returns, and threads: the number of threads used
 * @throws {FEAScriptError} INTERNAL_ERROR if a worker fails
 */
export async function jacobiSolverThreaded(systemMatrix, rightHandSideVector, initialGuess, options = {}) {
  const { threads = 1, maxIterations, tolerance } = options;
  if (!(threads > 1 && sharedMemoryAvailable())) {
    return { ...jacobiSolver(systemMatrix, rightHandSideVector, initialGuess, options), threads: 1 };
  }
  const { csr, diagonal, inverseDiagonal } = prepareJacobi(systemMatrix);
  let threadedRun;
  try {
    threadedRun = await runOnThreads({
      routine: "jacobi",
      csr,
      diagonal,
      inverseDiagonal,
      vectors: jacobiVectors(rightHandSideVector, initialGuess, diagonal.length),
      parameters: { maxIterations, tolerance },
      threads,
    });
  } catch (error) {
    // A page that cannot start the workers (e.g. its Content-Security-Policy refuses blob: workers) solves here
    if (error?.code !== "WORKER_UNAVAILABLE") throw error;
    return { ...jacobiSolver(systemMatrix, rightHandSideVector, initialGuess, options), threads: 1 };
  }
  const { outcome, solutionVector } = threadedRun;
  return { solutionVector, iterations: outcome.iterations, converged: outcome.converged, threads };
}

/**
 * Function to prepare a Jacobi solve: the matrix in CSR format, its diagonal and the inverse of the diagonal
 * @param {SparseMatrix|array} systemMatrix - The system matrix (SparseMatrix or dense array of arrays)
 * @returns {object} csr, diagonal (Float64Array, zero where a row has no diagonal entry) and inverseDiagonal
 */
function prepareJacobi(systemMatrix) {
  // Convert the system matrix to compressed sparse row (CSR) format
  const sparseMatrix =
    systemMatrix instanceof SparseMatrix ? systemMatrix : SparseMatrix.fromDense(systemMatrix);
  const csr = sparseMatrix.toCSR();
  const { rowPointers, columnIndices, values } = csr;
  const n = sparseMatrix.size;

  // Extract the diagonal entries
  const diagonal = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    for (let k = rowPointers[i]; k < rowPointers[i + 1]; k++) {
      if (columnIndices[k] === i) diagonal[i] = values[k];
    }
  }
  const inverseDiagonal = diagonal.map((value) => 1 / value); // For the stopping test
  return { csr, diagonal, inverseDiagonal };
}

/**
 * Function to create the vectors of jacobiIterations: x (the initial guess), updated, difference and b
 * @param {array} rightHandSideVector - The right-hand side vector
 * @param {array} initialGuess - Initial guess for solution vector
 * @param {number} n - The number of rows
 * @returns {Float64Array[]} The vectors, in the order of jacobiIterations
 */
function jacobiVectors(rightHandSideVector, initialGuess, n) {
  return [
    Float64Array.from(initialGuess),
    new Float64Array(n),
    new Float64Array(n),
    Float64Array.from(rightHandSideVector),
  ];
}
