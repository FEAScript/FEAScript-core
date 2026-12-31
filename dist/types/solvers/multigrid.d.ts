/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2027 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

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
export function createMultigrid(csr: object, n: number): Function;
