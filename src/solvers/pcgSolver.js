/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2026 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

// Internal imports
import { axpy, dotProduct, euclideanNorm } from "../linalg/blasUtilities.js";
import { SparseMatrix } from "../linalg/sparseMatrix.js";
import { createPreconditioner } from "./preconditioners.js";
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
        throw new FEAScriptError(
          "UNSUPPORTED_SOLVER",
          `The "pcg" solver needs a symmetric matrix, but entries (${i}, ${j}) and (${j}, ${i}) differ. The model ` +
            `or its coefficients make the system non-symmetric (e.g. an advection term); use "lusolve" for it.`,
        );
      }
    }
  }
}

/**
 * Function to solve a symmetric definite system of linear equations with the preconditioned conjugate gradient
 * (PCG) method, with the Jacobi (diagonal), SSOR or incomplete Cholesky (IC(0)) preconditioner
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
 *  - tolerance: The convergence tolerance on the residual relative to the right-hand side, ‖b − A x‖₂ / ‖b‖₂
 *  - preconditioner: "jacobi" (default), "ssor" or "ic0" (see preconditioners.js)
 * @returns {object} An object containing:
 *  - solutionVector: The solution vector (Float64Array)
 *  - iterations: The number of iterations performed
 *  - converged: Boolean indicating whether the method converged
 * @throws {FEAScriptError} UNSUPPORTED_SOLVER if the matrix is not symmetric or not positive definite
 */
export function pcgSolver(systemMatrix, rightHandSideVector, initialGuess, options = {}) {
  // Extract options
  const { maxIterations, tolerance, preconditioner = "jacobi" } = options;

  // Convert the system matrix to compressed sparse row (CSR) format
  const sparseMatrix =
    systemMatrix instanceof SparseMatrix ? systemMatrix : SparseMatrix.fromDense(systemMatrix);
  const csr = sparseMatrix.toCSR(); // A new copy, so its values can be scaled in place
  const { rowPointers, columnIndices, values } = csr;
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

  // y = A x
  const multiply = (x, y) => {
    for (let i = 0; i < n; i++) {
      let sum = 0;
      for (let k = rowPointers[i]; k < rowPointers[i + 1]; k++) sum += values[k] * x[columnIndices[k]];
      y[i] = sum;
    }
  };

  const rhs = Float64Array.from(rightHandSideVector, (value, i) => rowSigns[i] * value); // S b
  const solutionVector = new Float64Array(initialGuess);
  const rightHandSideNorm = euclideanNorm(rhs) || 1; // An absolute residual for a zero right-hand side

  // Initial residual r = b − A x, preconditioned residual z = M⁻¹ r and first search direction p = z
  const residual = new Float64Array(n);
  const preconditioned = new Float64Array(n);
  const direction = new Float64Array(n);
  const matrixTimesDirection = new Float64Array(n);
  multiply(solutionVector, matrixTimesDirection);
  for (let i = 0; i < n; i++) {
    residual[i] = rhs[i] - matrixTimesDirection[i];
  }
  precondition(residual, preconditioned);
  direction.set(preconditioned);
  if (euclideanNorm(residual) / rightHandSideNorm < tolerance) {
    return { solutionVector, iterations: 0, converged: true };
  }
  let residualDotPreconditioned = dotProduct(residual, preconditioned);

  for (let iter = 0; iter < maxIterations; iter++) {
    multiply(direction, matrixTimesDirection);
    const curvature = dotProduct(direction, matrixTimesDirection);
    if (!(curvature > 0)) {
      throw new FEAScriptError(
        "UNSUPPORTED_SOLVER",
        `The "pcg" solver needs a positive definite matrix, but at iteration ${
          iter + 1
        } it found a direction ` +
          `p with p·Ap = ${curvature}. The system may be singular (e.g. no fixed value on any boundary) or ` +
          `indefinite; use "lusolve" for it.`,
      );
    }

    // x += α p, r −= α A p
    const stepLength = residualDotPreconditioned / curvature;
    axpy(stepLength, direction, solutionVector);
    axpy(-stepLength, matrixTimesDirection, residual);

    if (euclideanNorm(residual) / rightHandSideNorm < tolerance) {
      return { solutionVector, iterations: iter + 1, converged: true };
    }

    // z = M⁻¹ r, p = z + β p
    precondition(residual, preconditioned);
    const updatedDot = dotProduct(residual, preconditioned);
    const directionWeight = updatedDot / residualDotPreconditioned;
    residualDotPreconditioned = updatedDot;
    for (let i = 0; i < n; i++) direction[i] = preconditioned[i] + directionWeight * direction[i];
  }

  return { solutionVector, iterations: maxIterations, converged: false };
}
