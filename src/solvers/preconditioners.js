/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2026 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

// Internal imports
import { FEAScriptError } from "../utilities/errors.js";
import { debugLog } from "../utilities/logging.js";

// The preconditioners of the "pcg" solver. Each is symmetric positive definite for a symmetric positive definite
// matrix, which the conjugate gradient method needs
export const pcgPreconditioners = ["jacobi", "ssor", "ic0"];

// First diagonal shift of the incomplete Cholesky factorization, relative to the diagonal, when it breaks down;
// doubled until the factorization succeeds
const initialCholeskyShift = 1e-3;

// The most shifts tried; after 30 doublings the shifted matrix is far more diagonal than any finite element
// matrix, so reaching it means the input was not positive definite
const maxCholeskyShifts = 30;

/**
 * Function to find the position of the diagonal entry of each row of a CSR matrix
 * @param {object} csr - The matrix in CSR format with sorted column indices
 * @param {number} n - The number of rows
 * @returns {Int32Array} The position of each diagonal entry in columnIndices and values
 */
function diagonalPositions({ rowPointers, columnIndices }, n) {
  const positions = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    positions[i] = -1;
    for (let k = rowPointers[i]; k < rowPointers[i + 1]; k++) {
      if (columnIndices[k] === i) {
        positions[i] = k;
        break;
      }
    }
    if (positions[i] < 0) {
      throw new FEAScriptError("INTERNAL_ERROR", `Row ${i} of the matrix has no diagonal entry.`);
    }
  }
  return positions;
}

/**
 * Function to create the Jacobi (diagonal) preconditioner, M = D
 * @param {object} csr - The matrix in CSR format, with a positive diagonal
 * @param {Int32Array} diagonal - The position of each diagonal entry
 * @param {number} n - The number of rows
 * @returns {function} apply(r, z), which sets z = M⁻¹ r
 */
function createJacobi({ values }, diagonal, n) {
  const inverseDiagonal = new Float64Array(n);
  for (let i = 0; i < n; i++) inverseDiagonal[i] = 1 / values[diagonal[i]];
  return (r, z) => {
    for (let i = 0; i < n; i++) z[i] = inverseDiagonal[i] * r[i];
  };
}

/**
 * Function to create the symmetric successive over-relaxation (SSOR) preconditioner with ω = 1 (symmetric
 * Gauss-Seidel), M = (D + L) D⁻¹ (D + Lᵀ), where L is the strictly lower part of the matrix. It needs no setup
 * and no extra memory; each application is one forward and one backward sweep over the matrix
 * @param {object} csr - The matrix in CSR format with sorted column indices and a positive diagonal
 * @param {Int32Array} diagonal - The position of each diagonal entry
 * @param {number} n - The number of rows
 * @returns {function} apply(r, z), which sets z = M⁻¹ r
 */
function createSsor({ rowPointers, columnIndices, values }, diagonal, n) {
  return (r, z) => {
    // (D + L) y = r, with y stored in z
    for (let i = 0; i < n; i++) {
      let sum = r[i];
      for (let k = rowPointers[i]; k < diagonal[i]; k++) sum -= values[k] * z[columnIndices[k]];
      z[i] = sum / values[diagonal[i]];
    }
    // (D + Lᵀ) z = D y, in place: z[i] still holds y[i] when row i is reached, and z[j] for j > i is final
    for (let i = n - 1; i >= 0; i--) {
      const diagonalEntry = values[diagonal[i]];
      let sum = diagonalEntry * z[i];
      for (let k = diagonal[i] + 1; k < rowPointers[i + 1]; k++) sum -= values[k] * z[columnIndices[k]];
      z[i] = sum / diagonalEntry;
    }
  };
}

/**
 * Function to compute the incomplete Cholesky factor L of a matrix, with no fill-in: L has the sparsity pattern
 * of the lower triangle of the matrix, and L Lᵀ matches the matrix on that pattern
 * @param {object} csr - The matrix in CSR format with sorted column indices and a positive diagonal
 * @param {Int32Array} diagonal - The position of each diagonal entry
 * @param {number} n - The number of rows
 * @param {number} shift - The diagonal shift α: the factorization is of A + α diag(A)
 * @returns {Float64Array|null} The values of L on the lower triangle of the pattern of csr (positions up to and
 *  including each diagonal), or null if a pivot is not positive
 */
function incompleteCholesky({ rowPointers, columnIndices, values }, diagonal, n, shift) {
  const factor = new Float64Array(values.length);
  const rowValues = new Float64Array(n); // The entries of L computed so far in the current row, by column

  for (let i = 0; i < n; i++) {
    // L[i][j] = (A[i][j] − Σ_{m<j} L[i][m] L[j][m]) / L[j][j], for the columns j < i of the pattern, in order
    for (let k = rowPointers[i]; k < diagonal[i]; k++) {
      const j = columnIndices[k];
      let sum = values[k];
      for (let m = rowPointers[j]; m < diagonal[j]; m++) sum -= factor[m] * rowValues[columnIndices[m]];
      factor[k] = sum / factor[diagonal[j]];
      rowValues[j] = factor[k];
    }

    // L[i][i] = √(A[i][i] (1 + α) − Σ_{m<i} L[i][m]²)
    let pivot = values[diagonal[i]] * (1 + shift);
    for (let k = rowPointers[i]; k < diagonal[i]; k++) pivot -= factor[k] * factor[k];
    if (!(pivot > 0)) return null;
    factor[diagonal[i]] = Math.sqrt(pivot);

    for (let k = rowPointers[i]; k < diagonal[i]; k++) rowValues[columnIndices[k]] = 0;
  }
  return factor;
}

/**
 * Function to create the incomplete Cholesky preconditioner with no fill-in, IC(0), M = L Lᵀ. The factorization
 * exists for M-matrices (e.g. linear elements on meshes without obtuse angles); on other symmetric positive
 * definite matrices a pivot can become negative, and it is then repeated on A + α diag(A), doubling α from 1e-3
 * until it succeeds (Manteuffel's shift)
 * @param {object} csr - The matrix in CSR format with sorted column indices and a positive diagonal
 * @param {Int32Array} diagonal - The position of each diagonal entry
 * @param {number} n - The number of rows
 * @returns {function} apply(r, z), which sets z = M⁻¹ r
 * @throws {FEAScriptError} UNSUPPORTED_SOLVER if no shift makes the factorization succeed
 */
function createIncompleteCholesky(csr, diagonal, n) {
  const { rowPointers, columnIndices } = csr;
  let shift = 0;
  let factor = incompleteCholesky(csr, diagonal, n, shift);
  for (let attempt = 0; factor === null && attempt < maxCholeskyShifts; attempt++) {
    shift = shift === 0 ? initialCholeskyShift : 2 * shift;
    factor = incompleteCholesky(csr, diagonal, n, shift);
  }
  if (factor === null) {
    throw new FEAScriptError(
      "UNSUPPORTED_SOLVER",
      `The incomplete Cholesky factorization ("ic0") failed even with a diagonal shift of ${shift}, so the ` +
        `matrix is not positive definite. Use "lusolve" for this system.`,
    );
  }
  if (shift > 0) debugLog(`Incomplete Cholesky factorization with a diagonal shift of ${shift}`);

  return (r, z) => {
    // L y = r, with y stored in z
    for (let i = 0; i < n; i++) {
      let sum = r[i];
      for (let k = rowPointers[i]; k < diagonal[i]; k++) sum -= factor[k] * z[columnIndices[k]];
      z[i] = sum / factor[diagonal[i]];
    }
    // Lᵀ z = y, by columns of Lᵀ (the rows of L), from the last
    for (let i = n - 1; i >= 0; i--) {
      z[i] /= factor[diagonal[i]];
      for (let k = rowPointers[i]; k < diagonal[i]; k++) z[columnIndices[k]] -= factor[k] * z[i];
    }
  };
}

/**
 * Function to create a preconditioner of the "pcg" solver
 * @param {string} kind - "jacobi", "ssor" or "ic0"
 * @param {object} csr - The matrix in CSR format with sorted column indices: symmetric, with a positive diagonal
 * @param {number} n - The number of rows
 * @returns {function} apply(r, z), which sets z = M⁻¹ r (r and z must be different arrays)
 * @throws {FEAScriptError} INVALID_INPUT for an unknown preconditioner, UNSUPPORTED_SOLVER if IC(0) fails
 */
export function createPreconditioner(kind, csr, n) {
  const diagonal = diagonalPositions(csr, n);
  if (kind === "jacobi") return createJacobi(csr, diagonal, n);
  if (kind === "ssor") return createSsor(csr, diagonal, n);
  if (kind === "ic0") return createIncompleteCholesky(csr, diagonal, n);
  throw new FEAScriptError(
    "INVALID_INPUT",
    `Unknown preconditioner ${JSON.stringify(kind)}. Preconditioners of "pcg": ${pcgPreconditioners.join(
      ", ",
    )}.`,
  );
}

// The preconditioners of the "gmres" solver. They need not be symmetric, but they need a non-zero diagonal
export const gmresPreconditioners = ["ilu0", "jacobi"];

/**
 * Function to compute the incomplete LU factorization of a matrix with no fill-in, ILU(0): L (unit lower) and U
 * have the sparsity pattern of the matrix, and L U matches the matrix on that pattern
 * @param {object} csr - The matrix in CSR format with sorted column indices
 * @param {Int32Array} diagonal - The position of each diagonal entry
 * @param {number} n - The number of rows
 * @returns {Float64Array} The values of L (below the diagonal, without its unit diagonal) and U (from the
 *  diagonal on) in the pattern of csr
 * @throws {FEAScriptError} UNSUPPORTED_SOLVER at a zero pivot
 */
function incompleteLU({ rowPointers, columnIndices, values }, diagonal, n) {
  const factor = Float64Array.from(values);
  const positionInRow = new Int32Array(n).fill(-1); // Position of each column in the current row, or −1

  for (let i = 0; i < n; i++) {
    for (let k = rowPointers[i]; k < rowPointers[i + 1]; k++) positionInRow[columnIndices[k]] = k;

    // Row i −= L[i][j] × row j of U, for the columns j < i of the pattern, in order, dropping fill-in
    for (let k = rowPointers[i]; k < diagonal[i]; k++) {
      const j = columnIndices[k];
      factor[k] /= factor[diagonal[j]];
      const multiplier = factor[k];
      for (let m = diagonal[j] + 1; m < rowPointers[j + 1]; m++) {
        const position = positionInRow[columnIndices[m]];
        if (position >= 0) factor[position] -= multiplier * factor[m];
      }
    }

    const pivot = factor[diagonal[i]];
    if (!(pivot !== 0 && Number.isFinite(pivot))) {
      throw new FEAScriptError(
        "UNSUPPORTED_SOLVER",
        `The incomplete LU factorization ("ilu0") found a zero pivot at row ${i}. Use "lusolve" for this system.`,
      );
    }

    for (let k = rowPointers[i]; k < rowPointers[i + 1]; k++) positionInRow[columnIndices[k]] = -1;
  }
  return factor;
}

/**
 * Function to create the incomplete LU preconditioner with no fill-in, ILU(0), M = L U
 * @param {object} csr - The matrix in CSR format with sorted column indices
 * @param {Int32Array} diagonal - The position of each diagonal entry
 * @param {number} n - The number of rows
 * @returns {function} apply(r, z), which sets z = M⁻¹ r
 * @throws {FEAScriptError} UNSUPPORTED_SOLVER at a zero pivot
 */
function createIncompleteLU(csr, diagonal, n) {
  const { rowPointers, columnIndices } = csr;
  const factor = incompleteLU(csr, diagonal, n);
  return (r, z) => {
    // L y = r (unit diagonal), with y stored in z
    for (let i = 0; i < n; i++) {
      let sum = r[i];
      for (let k = rowPointers[i]; k < diagonal[i]; k++) sum -= factor[k] * z[columnIndices[k]];
      z[i] = sum;
    }
    // U z = y, from the last row
    for (let i = n - 1; i >= 0; i--) {
      let sum = z[i];
      for (let k = diagonal[i] + 1; k < rowPointers[i + 1]; k++) sum -= factor[k] * z[columnIndices[k]];
      z[i] = sum / factor[diagonal[i]];
    }
  };
}

/**
 * Function to create a preconditioner of the "gmres" solver
 * @param {string} kind - "ilu0" or "jacobi"
 * @param {object} csr - The matrix in CSR format with sorted column indices
 * @param {number} n - The number of rows
 * @returns {function} apply(r, z), which sets z = M⁻¹ r (r and z must be different arrays)
 * @throws {FEAScriptError} INVALID_INPUT for an unknown preconditioner, UNSUPPORTED_SOLVER at a zero diagonal
 *  entry or pivot
 */
export function createGmresPreconditioner(kind, csr, n) {
  if (!gmresPreconditioners.includes(kind)) {
    throw new FEAScriptError(
      "INVALID_INPUT",
      `Unknown preconditioner ${JSON.stringify(
        kind,
      )}. Preconditioners of "gmres": ${gmresPreconditioners.join(", ")}.`,
    );
  }
  // A zero or missing diagonal entry, as in the pressure rows of a saddle-point system, stops both
  const { rowPointers, columnIndices, values } = csr;
  for (let i = 0; i < n; i++) {
    let diagonalEntry = 0;
    for (let k = rowPointers[i]; k < rowPointers[i + 1]; k++) {
      if (columnIndices[k] === i) diagonalEntry = values[k];
    }
    if (!(diagonalEntry !== 0 && Number.isFinite(diagonalEntry))) {
      throw new FEAScriptError(
        "UNSUPPORTED_SOLVER",
        `The "${kind}" preconditioner needs a non-zero diagonal, but diagonal entry ${i} is ${diagonalEntry}. ` +
          `Use "lusolve" for this system.`,
      );
    }
  }
  const diagonal = diagonalPositions(csr, n);
  return kind === "ilu0" ? createIncompleteLU(csr, diagonal, n) : createJacobi(csr, diagonal, n);
}
