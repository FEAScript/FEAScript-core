/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2027 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

/**
 * Function to find the position of the diagonal entry of each row of a CSR matrix
 * @param {object} csr - The matrix in CSR format with sorted column indices
 * @param {number} n - The number of rows
 * @returns {Int32Array} The position of each diagonal entry in columnIndices and values
 */
export function diagonalPositions({ rowPointers, columnIndices }: object, n: number): Int32Array;
/**
 * Function to transpose a CSR matrix. The column indices of the result are sorted, whatever their order in the input
 * @param {object} csr - The matrix in CSR format
 * @param {number} columnCount - The number of columns
 * @returns {object} The transpose in CSR format
 */
export function transposeCsr({ rowPointers, columnIndices, values }: object, columnCount: number): object;
/**
 * Function to multiply two CSR matrices, row by row (Gustavson's algorithm). The column indices of the result are
 * not sorted
 * @param {object} a - The left matrix in CSR format
 * @param {object} b - The right matrix in CSR format
 * @param {number} columnCount - The number of columns of b
 * @returns {object} The product a b in CSR format
 */
export function multiplyCsr(a: object, b: object, columnCount: number): object;
