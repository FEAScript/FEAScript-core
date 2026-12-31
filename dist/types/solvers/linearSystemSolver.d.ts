/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2027 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

/**
 * Function to compute the residual of a solution relative to the right-hand side, ‖R − J u‖₂ / ‖R‖₂, in 64-bit
 * floats. It is the same measure for every solver method, so the run reports of the direct and the iterative
 * solvers can be compared
 * @param {SparseMatrix|array} jacobianMatrix - The coefficient matrix (SparseMatrix or dense array of arrays)
 * @param {array} residualVector - The right-hand side vector
 * @param {array} solutionVector - The solution vector
 * @returns {number} The relative residual (the absolute residual for a zero right-hand side)
 */
export function relativeResidual(jacobianMatrix: SparseMatrix | array, residualVector: array, solutionVector: array): number;
/**
 * Function to solve a system of linear equations using different solver methods
 * @param {string} solverMethod - The solver method to use ("lusolve", "jacobi", "pcg" or "gmres")
 * @param {SparseMatrix} jacobianMatrix - The coefficient matrix
 * @param {Array} residualVector - The right-hand side vector
 * @param {object} [options] - Optional parameters for the solver, such as `maxIterations` and `tolerance` (Jacobi
 *  PCG and GMRES), `preconditioner` (PCG: "ic0" (default), "jacobi", "ssor" or "amg"; GMRES: "ilu0" or "jacobi"), `restart` (GMRES),
 *  and `ordering` and `pivotThreshold` (LU decomposition, see mathjsLUSolver)
 * @returns {object} An object containing:
 *  - solutionVector: The solution vector (Float64Array)
 *  - converged: Boolean indicating whether the method converged (always true for direct methods)
 *  - iterations: Number of iterations performed (null for direct methods)
 *  - residual: The residual relative to the right-hand side (see relativeResidual)
 *  - multigrid: The levels of the "amg" preconditioner (see pcgSolver); null without it
 * @throws {FEAScriptError} If the method is unknown, or if it does not converge
 */
export function solveLinearSystem(solverMethod: string, jacobianMatrix: SparseMatrix, residualVector: any[], options?: object): object;
/**
 * Function to tell whether a linear system falls back to its fallback method after an error, and to say so once
 * @param {object} step - The linear system: solverMethod and fallback (undefined when the method was set)
 * @param {Error} error - The error of the solve with solverMethod
 * @returns {boolean} Whether to solve the system again with step.fallback
 */
export function shouldFallBack(step: object, error: Error): boolean;
/**
 * Function to solve one linear system of the steps of a solve on this thread, with the fallback of a default
 * method (see FEAScriptModel.resolveSolverMethod)
 * @param {object} step - The linear system: solverMethod, fallback, jacobianMatrix, residualVector and options
 * @returns {object} What solveLinearSystem returns, and method: the method that solved the system
 */
export function solveLinearStep(step: object): object;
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
 *  - multigrid: The levels of the "amg" preconditioner (see pcgSolver); null without it
 * @throws {FEAScriptError} If the method is unknown, or if it does not converge
 */
export function solveLinearSystemAsync(solverMethod: string, jacobianMatrix: SparseMatrix | array, residualVector: array, options?: object): Promise<object>;
import { SparseMatrix } from "../linalg/sparseMatrix.js";
