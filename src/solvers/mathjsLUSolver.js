/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2027 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

// External imports
// Only the functions used here, so bundlers can leave the rest of mathjs out
import {
  create,
  SparseMatrixDependencies,
  sluDependencies,
  lusolveDependencies,
  flattenDependencies,
} from "mathjs";
// With its default epsilon, math.js takes numbers closer than 2.2e-16 as equal: with small coefficients it missed the
// largest pivot, and took pivots and right-hand side values as zero. With null it compares them exactly
const math = create(
  { SparseMatrixDependencies, sluDependencies, lusolveDependencies, flattenDependencies },
  { epsilon: null },
);

// The default partial pivoting threshold: full partial pivoting, where the diagonal entry wins if it equals the
// largest one but for rounding. Another pivot would lose the fill-reducing ordering
const fullPivoting = 1 - 1e-12;

// Internal imports
import { FEAScriptError } from "../utilities/errors.js";
import { SparseMatrix } from "../linalg/sparseMatrix.js";

/**
 * Function to solve a system of linear equations using LU decomposition (mathjs)
 * @param {SparseMatrix|array} systemMatrix - The system matrix (SparseMatrix or dense array of arrays)
 * @param {array} rightHandSideVector - The right-hand side vector
 * @param {object} [options] - Optional parameters for the solver:
 *  - matrixType: "sparse" or "dense"
 *  - ordering: Fill-reducing column ordering of the sparse LU decomposition (mathjs `slu`): 0 (natural order),
 *    1 (AMD of A + Aᵀ, the default, best for symmetric matrices), 2 or 3 (AMD of AᵀA, without or with the dense
 *    rows; better for matrices with zeros on the diagonal, such as the saddle-point matrix of creeping flow)
 *  - pivotThreshold: Partial pivoting threshold of the sparse LU decomposition, between 0 and 1 (default 1 - 1e-12,
 *    full partial pivoting). A smaller value keeps the diagonal pivot more often, which preserves the ordering
 * @returns {object} An object containing:
 *  - solutionVector: The solution vector (Float64Array)
 * @throws {FEAScriptError} SINGULAR_MATRIX if the matrix is singular
 */
export function mathjsLUSolver(systemMatrix, rightHandSideVector, options = {}) {
  // Extract options
  const { matrixType, ordering = 1, pivotThreshold = fullPivoting } = options;

  let solutionVector;
  if (matrixType === "sparse") {
    // Build the mathjs sparse matrix directly from the compressed columns, without a dense intermediate
    const compressedMatrix =
      systemMatrix instanceof SparseMatrix ? systemMatrix : SparseMatrix.fromDense(systemMatrix);
    const sparseMatrix = new math.SparseMatrix({ ...compressedMatrix.toCSC(), datatype: "number" });
    let luFactorization;
    try {
      luFactorization = math.slu(sparseMatrix, ordering, pivotThreshold);
    } catch (error) {
      // On a singular matrix math.js fails with a TypeError, as its factorization comes back empty
      if (!(error instanceof TypeError)) throw error;
      throw new FEAScriptError("SINGULAR_MATRIX", "The system matrix is singular");
    }
    if (hasLostPivot(luFactorization)) {
      throw new FEAScriptError("SINGULAR_MATRIX", "The system matrix is singular");
    }
    const solutionMatrix = math.lusolve(luFactorization, rightHandSideVector);
    solutionVector = Float64Array.from(math.flatten(solutionMatrix).valueOf());
  } else {
    // Dense matrix
    const denseMatrix = systemMatrix instanceof SparseMatrix ? systemMatrix.toDense() : systemMatrix;
    let solutionMatrix;
    try {
      solutionMatrix = math.lusolve(denseMatrix, rightHandSideVector);
    } catch (error) {
      if (!/singular/.test(error.message)) throw error;
      throw new FEAScriptError("SINGULAR_MATRIX", "The system matrix is singular");
    }
    solutionVector = Float64Array.from(math.flatten(solutionMatrix).valueOf());
  }

  return { solutionVector };
}

/**
 * Function to tell whether a pivot of a sparse LU decomposition is zero but for rounding, as on a singular matrix.
 * Each pivot U_kk is what remains of the terms L_kj U_jk it was computed from, so it is compared with the sum of
 * their sizes, (|L| |U|)_kk. Scaling the rows or columns of the matrix does not change that ratio, so small
 * coefficients are not taken for a singular matrix
 * @param {object} luFactorization - The L and U factors of math.slu, in compressed columns
 * @returns {boolean} Whether there is such a pivot
 */
function hasLostPivot({ L, U }) {
  const n = U._size[0];
  const { _values: lowerValues, _index: lowerRows, _ptr: lowerPointers } = L;
  const { _values: upperValues, _index: upperRows, _ptr: upperPointers } = U;

  // The rows of U, from its columns
  const rowStarts = new Int32Array(n + 1);
  for (let p = 0; p < upperPointers[n]; p++) rowStarts[upperRows[p] + 1]++;
  for (let i = 0; i < n; i++) rowStarts[i + 1] += rowStarts[i];
  const next = rowStarts.slice(0, n);
  const columns = new Int32Array(upperPointers[n]);
  const values = new Float64Array(upperPointers[n]);
  const pivots = new Float64Array(n);
  for (let k = 0; k < n; k++) {
    for (let p = upperPointers[k]; p < upperPointers[k + 1]; p++) {
      const i = upperRows[p];
      columns[next[i]] = k;
      values[next[i]++] = Math.abs(upperValues[p]);
      if (i === k) pivots[k] = Math.abs(upperValues[p]);
    }
  }

  // Row j of U is spread out in rowOfU, and multiplied by column j of L entry by entry
  const sums = new Float64Array(n);
  const rowOfU = new Float64Array(n);
  for (let j = 0; j < n; j++) {
    for (let p = rowStarts[j]; p < rowStarts[j + 1]; p++) rowOfU[columns[p]] = values[p];
    for (let p = lowerPointers[j]; p < lowerPointers[j + 1]; p++) {
      sums[lowerRows[p]] += Math.abs(lowerValues[p]) * rowOfU[lowerRows[p]];
    }
    for (let p = rowStarts[j]; p < rowStarts[j + 1]; p++) rowOfU[columns[p]] = 0;
  }
  // Regular systems stay far above this limit, e.g. about 1e-2 on a beam and 1e-8 on creeping flow of viscosity 1e6
  return pivots.some((pivot, k) => pivot <= 10 * Number.EPSILON * sums[k]);
}
