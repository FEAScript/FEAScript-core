/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2026 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

export function relativeResidual(jacobianMatrix: any, residualVector: any, solutionVector: any): number;
/**
 * Function to solve a system of linear equations using different solver methods
 * @param {string} solverMethod - The solver method to use ("lusolve", "jacobi", "pcg" or "gmres")
 * @param {SparseMatrix} jacobianMatrix - The coefficient matrix
 * @param {Array} residualVector - The right-hand side vector
 * @param {object} [options] - Optional parameters for the solver, such as `maxIterations` and `tolerance` (Jacobi
 *  PCG and GMRES), `preconditioner` (PCG: "jacobi", "ssor" or "ic0"; GMRES: "ilu0" or "jacobi"), `restart` (GMRES),
 *  and `ordering` and `pivotThreshold` (LU decomposition, see mathjsLUSolver)
 * @returns {object} An object containing:
 *  - solutionVector: The solution vector (Float64Array)
 *  - converged: Boolean indicating whether the method converged (always true for direct methods)
 *  - iterations: Number of iterations performed (null for direct methods)
 *  - residual: The residual relative to the right-hand side (see relativeResidual)
 * @throws {FEAScriptError} If the method is unknown, or if it does not converge
 */
export function solveLinearSystem(solverMethod: string, jacobianMatrix: SparseMatrix, residualVector: any[], options?: object): object;
/**
 * Function to solve asynchronously a system of linear equations using different solver methods
 * @param {string} solverMethod - The solver method to use: "jacobi-gpu", or "pcg", "jacobi" or "gmres" on
 *  several threads
 * @param {SparseMatrix|array} jacobianMatrix - The coefficient matrix
 * @param {array} residualVector - The right-hand side vector
 * @param {object} [options] - Optional parameters for the solver, such as `maxIterations`, `tolerance`,
 *  `computeEngine` ("jacobi-gpu": an initialized WebGPU compute engine to reuse; when omitted, a temporary one is
 *  created), `threads` (the number of threads of "pcg", "jacobi" and "gmres", used where SharedArrayBuffer is
 *  available and, for "pcg" and "gmres", with the "jacobi" preconditioner; see threadPool.js), and
 *  `preconditioner` and `restart` (as for solveLinearSystem)
 * @returns {Promise<object>} A promise that resolves to an object containing:
 *  - solutionVector: The solution vector (Float64Array)
 *  - converged: Boolean indicating whether the method converged
 *  - iterations: Number of iterations performed
 *  - residual: The residual relative to the right-hand side, in 64-bit floats (see relativeResidual)
 *  - threads: The number of threads the solve used
 * @throws {FEAScriptError} If the method is unknown, or if it does not converge
 */
export function solveLinearSystemAsync(solverMethod: string, jacobianMatrix: SparseMatrix | array, residualVector: array, options?: object): Promise<object>;
import { SparseMatrix } from "../linalg/sparseMatrix.js";
