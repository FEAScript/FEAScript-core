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
import { createPreconditioner } from "./preconditioners.js";
import { createKernels, pcgIterations } from "./iterations.js";
import { runOnThreads, sharedMemoryAvailable } from "../workers/threadPool.js";
import { FEAScriptError } from "../utilities/errors.js";

// Relative tolerance of the symmetry check: |a_ij − a_ji| must stay below it times the largest entry of the
// matrix. Assembly sums the same element terms in a different order for (i, j) and (j, i), so the two can
// differ by rounding; a non-symmetric operator (advection, a Newton-Raphson Jacobian) differs by far more
const symmetryTolerance = 1e-10;

/**
 * Function to find the value of an entry of a matrix in CSR format with sorted column indices
 * @param {object} csr - The matrix in CSR format: rowPointers, columnIndices, values
 * @param {number} rowIndex - Row index
 * @param {number} colIndex - Column index
 * @returns {number} The value, or 0 if the entry is not stored
 */
function csrValue({ rowPointers, columnIndices, values }, rowIndex, colIndex) {
  let low = rowPointers[rowIndex];
  let high = rowPointers[rowIndex + 1] - 1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    const column = columnIndices[middle];
    if (column === colIndex) return values[middle];
    if (column < colIndex) low = middle + 1;
    else high = middle - 1;
  }
  return 0;
}

/**
 * Function to stop a PCG solve on a matrix that is not symmetric, before iterating: on such a matrix the
 * conjugate gradient method may converge to a wrong solution or stall, and its residual does not say why
 * @param {object} csr - The matrix in CSR format with sorted column indices
 * @param {number} n - The number of rows
 * @throws {FEAScriptError} UNSUPPORTED_SOLVER, naming the first pair of entries found that breaks the symmetry
 */
function assertSymmetric(csr, n) {
  const { rowPointers, columnIndices, values } = csr;
  let largestEntry = 0;
  for (let k = 0; k < values.length; k++) largestEntry = Math.max(largestEntry, Math.abs(values[k]));
  const allowedDifference = symmetryTolerance * largestEntry;

  // Every stored off-diagonal entry against its transpose, which may not be stored (then it is zero)
  for (let i = 0; i < n; i++) {
    for (let k = rowPointers[i]; k < rowPointers[i + 1]; k++) {
      const j = columnIndices[k];
      if (j !== i && Math.abs(values[k] - csrValue(csr, j, i)) > allowedDifference) {
        const error = new FEAScriptError(
          "UNSUPPORTED_SOLVER",
          `The "pcg" solver needs a symmetric matrix, but entries (${i}, ${j}) and (${j}, ${i}) differ. The model ` +
            `or its coefficients make the system non-symmetric (e.g. an advection term); use "lusolve" for it.`,
        );
        error.nonSymmetric = true; // A default "pcg" then falls back to "lusolve" without a warning
        throw error;
      }
    }
  }
}

/**
 * Function to solve a symmetric definite system of linear equations with the preconditioned conjugate gradient
 * (PCG) method, with the Jacobi (diagonal), SSOR, incomplete Cholesky (IC(0)) or algebraic multigrid preconditioner
 *
 * The models assemble the Jacobian of the residual, J = −K, so their matrices are negative definite, while a
 * Dirichlet condition puts +1 on the diagonal of its (decoupled) row. Each row i is therefore multiplied by the
 * sign sᵢ of its diagonal entry first: S A x = S b has the same solution and the same residual norm, and its
 * matrix is symmetric positive definite for every such system. The scaled matrix is checked for symmetry before
 * iterating, which also catches coupled rows of opposite signs; a direction with p·Ap ≤ 0 shows that it is not
 * positive definite. Either stops the solve instead of returning a wrong result
 * @param {SparseMatrix|array} systemMatrix - The system matrix (SparseMatrix or dense array of arrays)
 * @param {array} rightHandSideVector - The right-hand side vector
 * @param {array} initialGuess - Initial guess for solution vector
 * @param {object} [options] - Optional parameters for the solver:
 *  - maxIterations: The most iterations to perform
 *  - tolerance: The convergence tolerance on the residual relative to the right-hand side, ‖b − A x‖₂ / ‖b‖₂, and
 *    on the same with each row divided by its diagonal entry (see pcgIterations)
 *  - preconditioner: "ic0" (default), "jacobi", "ssor" or "amg" (see preconditioners.js)
 * @returns {object} An object containing:
 *  - solutionVector: The solution vector (Float64Array)
 *  - iterations: The number of iterations performed
 *  - converged: Boolean indicating whether the method converged
 *  - multigrid: For "amg", { unknowns }, the number of unknowns on each level; else null
 * @throws {FEAScriptError} UNSUPPORTED_SOLVER if the matrix is not symmetric or not positive definite
 */
export function pcgSolver(systemMatrix, rightHandSideVector, initialGuess, options = {}) {
  const { csr, rowSigns, inverseDiagonal, precondition } = preparePcg(systemMatrix, options.preconditioner);
  const vectors = pcgVectors(rightHandSideVector, initialGuess, rowSigns);
  const outcome = pcgIterations(createKernels(vectors, csr, { precondition, inverseDiagonal }), options);
  const { levelSizes } = precondition;
  return { ...pcgResult(outcome, vectors[0]), multigrid: levelSizes ? { unknowns: levelSizes } : null };
}

/**
 * Function to solve a symmetric definite system with the PCG method, as pcgSolver does, on several threads (see
 * threadPool.js). The result is the same, bit for bit, on any number of threads. The threads need
 * SharedArrayBuffer and the Jacobi preconditioner; without them, or with threads ≤ 1, the solve runs on this thread
 * @param {SparseMatrix|array} systemMatrix - The system matrix (SparseMatrix or dense array of arrays)
 * @param {array} rightHandSideVector - The right-hand side vector
 * @param {array} initialGuess - Initial guess for solution vector
 * @param {object} [options] - The options of pcgSolver, and threads: the number of threads
 * @returns {Promise<object>} What pcgSolver returns, and threads: the number of threads used
 * @throws {FEAScriptError} UNSUPPORTED_SOLVER if the matrix is not symmetric or not positive definite;
 *  INTERNAL_ERROR if a worker fails
 */
export async function pcgSolverThreaded(systemMatrix, rightHandSideVector, initialGuess, options = {}) {
  const { threads = 1, preconditioner = "ic0" } = options;
  if (!(threads > 1 && preconditioner === "jacobi" && sharedMemoryAvailable())) {
    return { ...pcgSolver(systemMatrix, rightHandSideVector, initialGuess, options), threads: 1 };
  }
  const { csr, rowSigns, inverseDiagonal } = preparePcg(systemMatrix, preconditioner);

  let threadedRun;
  try {
    threadedRun = await runOnThreads({
      routine: "pcg",
      csr,
      inverseDiagonal,
      vectors: pcgVectors(rightHandSideVector, initialGuess, rowSigns),
      parameters: { maxIterations: options.maxIterations, tolerance: options.tolerance },
      threads,
    });
  } catch (error) {
    // A page that cannot start the workers (e.g. its Content-Security-Policy refuses blob: workers) solves here
    if (error?.code !== "WORKER_UNAVAILABLE") throw error;
    return { ...pcgSolver(systemMatrix, rightHandSideVector, initialGuess, options), threads: 1 };
  }
  const { outcome, solutionVector } = threadedRun;
  return { ...pcgResult(outcome, solutionVector), threads };
}

/**
 * Function to prepare a PCG solve: the matrix in CSR format with each row multiplied by the sign of its diagonal,
 * checked for symmetry, and its preconditioner
 * @param {SparseMatrix|array} systemMatrix - The system matrix (SparseMatrix or dense array of arrays)
 * @param {string} [preconditioner] - "ic0" (default), "jacobi", "ssor" or "amg"
 * @returns {object} csr (S A), rowSigns (S), inverseDiagonal (of S A) and precondition (apply(r, z), which sets
 *  z = M⁻¹ r)
 * @throws {FEAScriptError} UNSUPPORTED_SOLVER if the matrix has a zero diagonal entry or is not symmetric
 */
function preparePcg(systemMatrix, preconditioner = "ic0") {
  // Convert the system matrix to compressed sparse row (CSR) format
  const sparseMatrix =
    systemMatrix instanceof SparseMatrix ? systemMatrix : SparseMatrix.fromDense(systemMatrix);
  const csr = sparseMatrix.toCSR(preconditioner === "ic0"); // A new copy, so its values can be scaled in place
  const { rowPointers, values } = csr;
  const n = sparseMatrix.size;

  // Row signs s, from the diagonal, which must not be zero in a definite matrix
  const rowSigns = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const diagonalEntry = csrValue(csr, i, i);
    if (!(diagonalEntry !== 0 && Number.isFinite(diagonalEntry))) {
      throw new FEAScriptError(
        "UNSUPPORTED_SOLVER",
        `The "pcg" solver needs a definite matrix, but diagonal entry ${i} is ${diagonalEntry}. ` +
          `Use "lusolve" for this system.`,
      );
    }
    rowSigns[i] = Math.sign(diagonalEntry);
  }

  // S A, the matrix that PCG iterates on
  for (let i = 0; i < n; i++) {
    if (rowSigns[i] < 0) for (let k = rowPointers[i]; k < rowPointers[i + 1]; k++) values[k] = -values[k];
  }
  assertSymmetric(csr, n);

  // z = M⁻¹ r, built from the scaled matrix, whose diagonal is now positive
  const precondition = createPreconditioner(preconditioner, csr, n);

  // The inverse diagonal, as the Jacobi preconditioner computes it, for the stopping test and the threads
  const inverseDiagonal = new Float64Array(n);
  for (let i = 0; i < n; i++) inverseDiagonal[i] = 1 / csrValue(csr, i, i);
  return { csr, rowSigns, inverseDiagonal, precondition };
}

/**
 * Function to create the vectors of pcgIterations: x (the initial guess), r, z, p, q, and b = S times the
 * right-hand side
 * @param {array} rightHandSideVector - The right-hand side vector
 * @param {array} initialGuess - Initial guess for solution vector
 * @param {Float64Array} rowSigns - The sign of the diagonal entry of each row
 * @returns {Float64Array[]} The vectors, in the order of pcgIterations
 */
function pcgVectors(rightHandSideVector, initialGuess, rowSigns) {
  const n = rowSigns.length;
  const vectors = [Float64Array.from(initialGuess)];
  for (let k = 0; k < 4; k++) vectors.push(new Float64Array(n));
  vectors.push(Float64Array.from(rightHandSideVector, (value, i) => rowSigns[i] * value)); // S b
  return vectors;
}

/**
 * Function to turn what pcgIterations returns into the result of pcgSolver
 * @param {object} outcome - What pcgIterations returns
 * @param {Float64Array} solutionVector - The vector x at the end of the iterations
 * @returns {object} solutionVector, iterations and converged
 * @throws {FEAScriptError} UNSUPPORTED_SOLVER if a direction with p·Ap ≤ 0 stopped the iterations
 */
function pcgResult(outcome, solutionVector) {
  if (outcome.curvature !== undefined) {
    throw new FEAScriptError(
      "UNSUPPORTED_SOLVER",
      `The "pcg" solver needs a positive definite matrix, but at iteration ${outcome.iterations} it found a ` +
        `direction p with p·Ap = ${outcome.curvature}. The system may be singular (e.g. no fixed value on any ` +
        `boundary) or indefinite; use "lusolve" for it.`,
    );
  }
  return { solutionVector, iterations: outcome.iterations, converged: outcome.converged };
}
