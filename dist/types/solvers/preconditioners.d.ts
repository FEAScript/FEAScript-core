/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2027 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

/**
 * Function to create a preconditioner of the "pcg" solver
 * @param {string} kind - "jacobi", "ssor", "ic0" or "amg" (algebraic multigrid, see multigrid.js)
 * @param {object} csr - The matrix in CSR format with sorted column indices: symmetric, with a positive diagonal
 * @param {number} n - The number of rows
 * @returns {function} apply(r, z), which sets z = M⁻¹ r (r and z must be different arrays); that of "amg" has the
 *  property levelSizes, the number of unknowns on each level
 * @throws {FEAScriptError} INVALID_INPUT for an unknown preconditioner, UNSUPPORTED_SOLVER if IC(0) or multigrid
 *  finds that the matrix is not positive definite
 */
export function createPreconditioner(kind: string, csr: object, n: number): Function;
/**
 * Function to create a preconditioner of the "gmres" solver
 * @param {string} kind - "ilu0" or "jacobi"
 * @param {object} csr - The matrix in CSR format with sorted column indices
 * @param {number} n - The number of rows
 * @returns {function} apply(r, z), which sets z = M⁻¹ r (r and z must be different arrays)
 * @throws {FEAScriptError} INVALID_INPUT for an unknown preconditioner, UNSUPPORTED_SOLVER at a zero diagonal
 *  entry or pivot
 */
export function createGmresPreconditioner(kind: string, csr: object, n: number): Function;
export const pcgPreconditioners: string[];
export const gmresPreconditioners: string[];
