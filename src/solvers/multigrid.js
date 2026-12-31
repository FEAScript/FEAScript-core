/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2027 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

// Internal imports
import { diagonalPositions, multiplyCsr, transposeCsr } from "../linalg/csr.js";
import { FEAScriptError } from "../utilities/errors.js";
import { debugLog } from "../utilities/logging.js";

// Algebraic multigrid by smoothed aggregation, after P. Vaněk, J. Mandel, M. Brezina, "Algebraic multigrid by
// smoothed aggregation for second and fourth order elliptic problems", Computing 56 (1996) 179-196. It is built from
// the matrix alone, for systems with one unknown per node whose slowly converging errors are nearly constant between
// neighbors, such as heat conduction

// Unknowns i and j are strongly connected when |a_ij| > strengthThreshold √(m_i m_j), with m_i the largest
// off-diagonal entry of row i in absolute value. The paper compares with the diagonal instead, which needs a
// different threshold for square and for stretched elements
const strengthThreshold = 0.5;

// A level with at most this many unknowns is solved with a dense Cholesky factorization
const coarsestSize = 200;

// Coarsening stops when the next level would keep more than this part of the unknowns; the last level is then only
// smoothed
const largestCoarseningRatio = 0.8;

// A pivot of the coarsest matrix below this part of its diagonal entry is rounding: the matrix is singular
const smallestPivot = 1e-13;

// Steps of the power iteration for the largest eigenvalue of D⁻¹A, and the margin on its estimate, which approaches
// the eigenvalue from below
const powerIterations = 15;
const eigenvalueMargin = 1.1;

/**
 * Function to find the strong connections of a matrix
 * @param {object} csr - The matrix in CSR format
 * @param {number} n - The number of rows
 * @returns {Uint8Array} For each stored entry, 1 for a strong connection and 0 for a weak one or the diagonal
 */
function strongConnections({ rowPointers, columnIndices, values }, n) {
  const scale = new Float64Array(n); // √(strengthThreshold m_i)
  for (let i = 0; i < n; i++) {
    let largest = 0;
    for (let k = rowPointers[i]; k < rowPointers[i + 1]; k++) {
      if (columnIndices[k] !== i) largest = Math.max(largest, Math.abs(values[k]));
    }
    scale[i] = Math.sqrt(strengthThreshold * largest);
  }
  const strong = new Uint8Array(values.length);
  for (let i = 0; i < n; i++) {
    for (let k = rowPointers[i]; k < rowPointers[i + 1]; k++) {
      const j = columnIndices[k];
      if (j !== i && Math.abs(values[k]) > scale[i] * scale[j]) strong[k] = 1;
    }
  }
  return strong;
}

/**
 * Function to group strongly connected unknowns into aggregates, each an unknown of the next level
 * @param {object} csr - The matrix in CSR format
 * @param {Uint8Array} strong - The strong connections (see strongConnections)
 * @param {number} n - The number of rows
 * @returns {object} aggregates, the aggregate of each unknown, or −1 for an unknown without strong connections (such
 *  as a fixed value), which stays out of the next level; and count, the number of aggregates
 */
function aggregateUnknowns({ rowPointers, columnIndices, values }, strong, n) {
  const first = new Int32Array(n).fill(-1);
  const connected = new Uint8Array(n);
  let count = 0;

  // An unknown whose strong neighbors are all free, as it is itself, forms an aggregate with them
  for (let i = 0; i < n; i++) {
    let free = first[i] < 0;
    for (let k = rowPointers[i]; k < rowPointers[i + 1]; k++) {
      if (!strong[k]) continue;
      connected[i] = 1;
      if (first[columnIndices[k]] >= 0) free = false;
    }
    if (!free || !connected[i]) continue;
    first[i] = count;
    for (let k = rowPointers[i]; k < rowPointers[i + 1]; k++) if (strong[k]) first[columnIndices[k]] = count;
    count++;
  }

  // Each unknown left joins the aggregate of its strongest neighbor that has one
  const aggregates = first.slice();
  for (let i = 0; i < n; i++) {
    if (first[i] >= 0) continue;
    let strongest = 0;
    for (let k = rowPointers[i]; k < rowPointers[i + 1]; k++) {
      const neighborAggregate = first[columnIndices[k]];
      if (strong[k] && neighborAggregate >= 0 && Math.abs(values[k]) > strongest) {
        strongest = Math.abs(values[k]);
        aggregates[i] = neighborAggregate;
      }
    }
  }

  // Strong connections can miss their transpose by rounding; an unknown left by that forms an aggregate too
  for (let i = 0; i < n; i++) {
    if (aggregates[i] >= 0 || !connected[i]) continue;
    aggregates[i] = count;
    for (let k = rowPointers[i]; k < rowPointers[i + 1]; k++) {
      if (strong[k] && aggregates[columnIndices[k]] < 0) aggregates[columnIndices[k]] = count;
    }
    count++;
  }
  return { aggregates, count };
}

/**
 * Function to estimate the largest eigenvalue of D⁻¹A with the power iteration
 * @param {object} csr - The matrix A in CSR format
 * @param {Float64Array} diagonal - Its diagonal D
 * @param {number} n - The number of rows
 * @returns {number} The estimate, with a margin
 */
function largestEigenvalue({ rowPointers, columnIndices, values }, diagonal, n) {
  // A fixed start without a pattern the mesh could share, so that each solve gives the same result
  let x = Float64Array.from({ length: n }, (_, i) => ((i * 7919 + 13) % 1009) / 1009 - 0.5);
  let next = new Float64Array(n);
  let estimate = 1;
  for (let step = 0; step < powerIterations; step++) {
    let numerator = 0; // x · A x
    let denominator = 0; // x · D x
    let largest = 0;
    for (let i = 0; i < n; i++) {
      let product = 0;
      for (let k = rowPointers[i]; k < rowPointers[i + 1]; k++) product += values[k] * x[columnIndices[k]];
      numerator += x[i] * product;
      denominator += diagonal[i] * x[i] * x[i];
      next[i] = product / diagonal[i];
      largest = Math.max(largest, Math.abs(next[i]));
    }
    if (!(largest > 0 && denominator > 0)) break;
    estimate = numerator / denominator;
    for (let i = 0; i < n; i++) next[i] /= largest;
    [x, next] = [next, x];
  }
  return eigenvalueMargin * estimate;
}

/**
 * Function to build the prolongation P from the next level: the piecewise constant one of the aggregates, smoothed
 * with one damped Jacobi step, P = (I − ω D⁻¹ F) T with ω = 4 / (3 λ). F is the matrix without its weak connections,
 * which are added to its diagonal, so that constants are still interpolated exactly where A maps them to zero
 * @param {object} csr - The matrix in CSR format
 * @param {Uint8Array} strong - The strong connections (see strongConnections)
 * @param {object} grouping - What aggregateUnknowns returns
 * @param {Int32Array} positions - The position of each diagonal entry
 * @param {number} n - The number of rows
 * @returns {object} P in CSR format
 */
function buildProlongation(csr, strong, { aggregates, count }, positions, n) {
  const { rowPointers, columnIndices, values } = csr;

  // F, in the pattern of the strong connections and the diagonal
  const filteredPointers = new Int32Array(n + 1);
  for (let i = 0; i < n; i++) {
    let entries = 1;
    for (let k = rowPointers[i]; k < rowPointers[i + 1]; k++) entries += strong[k];
    filteredPointers[i + 1] = filteredPointers[i] + entries;
  }
  const filtered = {
    rowPointers: filteredPointers,
    columnIndices: new Int32Array(filteredPointers[n]),
    values: new Float64Array(filteredPointers[n]),
  };
  const filteredDiagonal = new Float64Array(n);
  for (let i = 0, next = 0; i < n; i++) {
    const diagonalEntry = values[positions[i]];
    let lumped = diagonalEntry;
    for (let k = rowPointers[i]; k < rowPointers[i + 1]; k++) {
      if (k !== positions[i] && !strong[k]) lumped += values[k];
    }
    // Large weak connections could leave no diagonal to divide by; the row then keeps its own
    filteredDiagonal[i] = lumped > 0.1 * diagonalEntry ? lumped : diagonalEntry;
    for (let k = rowPointers[i]; k < rowPointers[i + 1]; k++) {
      if (k !== positions[i] && !strong[k]) continue;
      filtered.columnIndices[next] = columnIndices[k];
      filtered.values[next] = k === positions[i] ? filteredDiagonal[i] : values[k];
      next++;
    }
  }

  // I − ω D⁻¹ F, in place
  const omega = 4 / (3 * largestEigenvalue(filtered, filteredDiagonal, n));
  for (let i = 0; i < n; i++) {
    for (let k = filteredPointers[i]; k < filteredPointers[i + 1]; k++) {
      const identity = filtered.columnIndices[k] === i ? 1 : 0;
      filtered.values[k] = identity - (omega * filtered.values[k]) / filteredDiagonal[i];
    }
  }

  // T, with a one in the column of the aggregate of each row, and an empty row for an unknown without one
  const tentativePointers = new Int32Array(n + 1);
  for (let i = 0; i < n; i++) tentativePointers[i + 1] = tentativePointers[i] + (aggregates[i] >= 0 ? 1 : 0);
  const tentative = {
    rowPointers: tentativePointers,
    columnIndices: aggregates.filter((aggregate) => aggregate >= 0),
    values: new Float64Array(tentativePointers[n]).fill(1),
  };
  return multiplyCsr(filtered, tentative, count);
}

/**
 * Function to factorize the matrix of the coarsest level, A = L Lᵀ, as a dense matrix
 * @param {object} csr - The matrix in CSR format
 * @param {number} n - The number of rows
 * @returns {function} solve(b, x), which sets x = A⁻¹ b
 * @throws {FEAScriptError} UNSUPPORTED_SOLVER if the matrix is not positive definite
 */
function factorizeCoarsest({ rowPointers, columnIndices, values }, n) {
  const factor = Array.from({ length: n }, () => new Float64Array(n));
  for (let i = 0; i < n; i++) {
    for (let k = rowPointers[i]; k < rowPointers[i + 1]; k++) factor[i][columnIndices[k]] = values[k];
  }
  for (let i = 0; i < n; i++) {
    const row = factor[i];
    const diagonalEntry = row[i];
    for (let j = 0; j <= i; j++) {
      const other = factor[j];
      let sum = row[j];
      for (let k = 0; k < j; k++) sum -= row[k] * other[k];
      if (j < i) {
        row[j] = sum / other[j];
      } else if (sum > smallestPivot * diagonalEntry) {
        row[i] = Math.sqrt(sum);
      } else {
        throw new FEAScriptError(
          "UNSUPPORTED_SOLVER",
          `The multigrid preconditioner ("amg") found that the matrix is not positive definite. The system may be ` +
            `singular (e.g. no fixed value on any boundary) or indefinite; use "lusolve" for it.`,
        );
      }
    }
  }
  return (b, x) => {
    for (let i = 0; i < n; i++) {
      let sum = b[i];
      for (let k = 0; k < i; k++) sum -= factor[i][k] * x[k];
      x[i] = sum / factor[i][i];
    }
    for (let i = n - 1; i >= 0; i--) {
      x[i] /= factor[i][i];
      for (let k = 0; k < i; k++) x[k] -= factor[i][k] * x[i];
    }
  };
}

/**
 * Function to set y = A x, or y = b − A x when b is given
 * @param {object} csr - The matrix A in CSR format
 * @param {Float64Array} x - The vector to multiply
 * @param {Float64Array} y - The result
 * @param {Float64Array} [b] - The vector to subtract the product from
 */
function multiply({ rowPointers, columnIndices, values }, x, y, b) {
  for (let i = 0; i < y.length; i++) {
    let product = 0;
    for (let k = rowPointers[i]; k < rowPointers[i + 1]; k++) product += values[k] * x[columnIndices[k]];
    y[i] = b ? b[i] - product : product;
  }
}

/**
 * Function to create the algebraic multigrid preconditioner of the "pcg" solver: one V-cycle, with a forward
 * Gauss-Seidel sweep before each coarse correction and a backward one after it, which makes it symmetric. The
 * matrices of the levels are Pᵀ A P
 * @param {object} csr - The matrix in CSR format with sorted column indices: symmetric, with a positive diagonal
 * @param {number} n - The number of rows
 * @returns {function} apply(r, z), which sets z = M⁻¹ r, with the property levelSizes: the number of unknowns on each
 *  level, from the finest
 * @throws {FEAScriptError} UNSUPPORTED_SOLVER if the matrix of the coarsest level is not positive definite
 */
export function createMultigrid(csr, n) {
  const setupStart = performance.now();
  const levels = [];
  let matrix = csr;
  let size = n;
  while (true) {
    const level = {
      matrix,
      size,
      positions: null,
      residual: null,
      prolongation: null,
      restriction: null,
      coarseRightHandSide: null,
      coarseCorrection: null,
      solveCoarsest: null,
    };
    levels.push(level);
    if (size <= coarsestSize) {
      level.solveCoarsest = factorizeCoarsest(matrix, size);
      break;
    }
    level.positions = diagonalPositions(matrix, size);
    const strong = strongConnections(matrix, size);
    const grouping = aggregateUnknowns(matrix, strong, size);
    if (grouping.count === 0 || grouping.count > largestCoarseningRatio * size) break;

    level.residual = new Float64Array(size);
    level.prolongation = buildProlongation(matrix, strong, grouping, level.positions, size);
    level.restriction = transposeCsr(level.prolongation, grouping.count);
    const product = multiplyCsr(matrix, level.prolongation, grouping.count);
    // Pᵀ A P is symmetric, so transposing it only sorts its column indices
    matrix = transposeCsr(multiplyCsr(level.restriction, product, grouping.count), grouping.count);
    size = grouping.count;
    level.coarseRightHandSide = new Float64Array(size);
    level.coarseCorrection = new Float64Array(size);
  }
  const levelSizes = levels.map((level) => level.size);
  debugLog(
    `Multigrid: levels of ${levelSizes.join(", ")} unknowns, set up in ${(
      performance.now() - setupStart
    ).toFixed(1)} ms`,
  );

  // Sets x to the result of one V-cycle for A x = b on a level, from x = 0
  function cycle(depth, b, x) {
    const level = levels[depth];
    if (level.solveCoarsest) {
      level.solveCoarsest(b, x);
      return;
    }
    const { rowPointers, columnIndices, values } = level.matrix;
    const { positions, residual, prolongation, restriction, coarseRightHandSide, coarseCorrection } = level;

    // Forward sweep from zero: the unknowns after row i are still zero
    for (let i = 0; i < level.size; i++) {
      let sum = b[i];
      for (let k = rowPointers[i]; k < positions[i]; k++) sum -= values[k] * x[columnIndices[k]];
      x[i] = sum / values[positions[i]];
    }

    if (prolongation) {
      multiply(level.matrix, x, residual, b);
      multiply(restriction, residual, coarseRightHandSide);
      cycle(depth + 1, coarseRightHandSide, coarseCorrection);
      for (let i = 0; i < level.size; i++) {
        for (let k = prolongation.rowPointers[i]; k < prolongation.rowPointers[i + 1]; k++) {
          x[i] += prolongation.values[k] * coarseCorrection[prolongation.columnIndices[k]];
        }
      }
    }

    // Backward sweep
    for (let i = level.size - 1; i >= 0; i--) {
      let sum = b[i];
      for (let k = rowPointers[i]; k < positions[i]; k++) sum -= values[k] * x[columnIndices[k]];
      for (let k = positions[i] + 1; k < rowPointers[i + 1]; k++) sum -= values[k] * x[columnIndices[k]];
      x[i] = sum / values[positions[i]];
    }
  }

  const apply = (r, z) => cycle(0, r, z);
  apply.levelSizes = levelSizes;
  return apply;
}
