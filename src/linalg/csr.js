/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2027 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

// Internal imports
import { FEAScriptError } from "../utilities/errors.js";

// Matrices in compressed sparse row (CSR) format, { rowPointers, columnIndices, values }, as SparseMatrix.toCSR
// returns them

/**
 * Function to find the position of the diagonal entry of each row of a CSR matrix
 * @param {object} csr - The matrix in CSR format with sorted column indices
 * @param {number} n - The number of rows
 * @returns {Int32Array} The position of each diagonal entry in columnIndices and values
 */
export function diagonalPositions({ rowPointers, columnIndices }, n) {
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
 * Function to transpose a CSR matrix. The column indices of the result are sorted, whatever their order in the input
 * @param {object} csr - The matrix in CSR format
 * @param {number} columnCount - The number of columns
 * @returns {object} The transpose in CSR format
 */
export function transposeCsr({ rowPointers, columnIndices, values }, columnCount) {
  const transposedPointers = new Int32Array(columnCount + 1);
  for (let k = 0; k < columnIndices.length; k++) transposedPointers[columnIndices[k] + 1]++;
  for (let j = 0; j < columnCount; j++) transposedPointers[j + 1] += transposedPointers[j];

  const nextEntry = transposedPointers.slice(0, columnCount);
  const transposedColumns = new Int32Array(values.length);
  const transposedValues = new Float64Array(values.length);
  for (let i = 0; i < rowPointers.length - 1; i++) {
    for (let k = rowPointers[i]; k < rowPointers[i + 1]; k++) {
      const position = nextEntry[columnIndices[k]]++;
      transposedColumns[position] = i;
      transposedValues[position] = values[k];
    }
  }
  return { rowPointers: transposedPointers, columnIndices: transposedColumns, values: transposedValues };
}

/**
 * Function to multiply two CSR matrices, row by row (Gustavson's algorithm). The column indices of the result are
 * not sorted
 * @param {object} a - The left matrix in CSR format
 * @param {object} b - The right matrix in CSR format
 * @param {number} columnCount - The number of columns of b
 * @returns {object} The product a b in CSR format
 */
export function multiplyCsr(a, b, columnCount) {
  const rowCount = a.rowPointers.length - 1;

  // Count the entries of each row of the product
  const rowPointers = new Int32Array(rowCount + 1);
  const lastRow = new Int32Array(columnCount).fill(-1); // The last row with an entry in each column
  for (let i = 0; i < rowCount; i++) {
    let count = 0;
    for (let k = a.rowPointers[i]; k < a.rowPointers[i + 1]; k++) {
      const row = a.columnIndices[k];
      for (let m = b.rowPointers[row]; m < b.rowPointers[row + 1]; m++) {
        if (lastRow[b.columnIndices[m]] !== i) {
          lastRow[b.columnIndices[m]] = i;
          count++;
        }
      }
    }
    rowPointers[i + 1] = rowPointers[i] + count;
  }

  // Fill them
  const columnIndices = new Int32Array(rowPointers[rowCount]);
  const values = new Float64Array(rowPointers[rowCount]);
  const position = new Int32Array(columnCount).fill(-1); // The last entry written in each column
  let next = 0;
  for (let i = 0; i < rowCount; i++) {
    const rowStart = next;
    for (let k = a.rowPointers[i]; k < a.rowPointers[i + 1]; k++) {
      const row = a.columnIndices[k];
      const factor = a.values[k];
      for (let m = b.rowPointers[row]; m < b.rowPointers[row + 1]; m++) {
        const j = b.columnIndices[m];
        if (position[j] < rowStart) {
          position[j] = next;
          columnIndices[next] = j;
          values[next] = factor * b.values[m];
          next++;
        } else {
          values[position[j]] += factor * b.values[m];
        }
      }
    }
  }
  return { rowPointers, columnIndices, values };
}
