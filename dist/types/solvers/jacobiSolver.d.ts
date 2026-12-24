/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2027 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

/**
 * Function to solve a system of linear equations using the Jacobi iterative method (CPU synchronous version)
 * @param {SparseMatrix|array} systemMatrix - The system matrix (SparseMatrix or dense array of arrays)
 * @param {array} rightHandSideVector - The right-hand side vector
 * @param {array} initialGuess - Initial guess for solution vector
 * @param {object} [options] - Optional parameters for the solver, such as `maxIterations` and `tolerance`
 * @returns {object} An object containing:
 *  - solutionVector: The solution vector (Float64Array)
 *  - iterations: The number of iterations performed
 *  - converged: Boolean indicating whether the method converged
 */
export function jacobiSolver(systemMatrix: SparseMatrix | array, rightHandSideVector: array, initialGuess: array, options?: object): object;
/**
 * Function to solve a system of linear equations with the Jacobi method, as jacobiSolver does, on several threads
 * (see threadPool.js). The result is the same, bit for bit, on any number of threads. Without SharedArrayBuffer,
 * or with threads ≤ 1, the solve runs on this thread
 * @param {SparseMatrix|array} systemMatrix - The system matrix (SparseMatrix or dense array of arrays)
 * @param {array} rightHandSideVector - The right-hand side vector
 * @param {array} initialGuess - Initial guess for solution vector
 * @param {object} [options] - The options of jacobiSolver, and threads: the number of threads
 * @returns {Promise<object>} What jacobiSolver returns, and threads: the number of threads used
 * @throws {FEAScriptError} INTERNAL_ERROR if a worker fails
 */
export function jacobiSolverThreaded(systemMatrix: SparseMatrix | array, rightHandSideVector: array, initialGuess: array, options?: object): Promise<object>;
import { SparseMatrix } from "../linalg/sparseMatrix.js";
