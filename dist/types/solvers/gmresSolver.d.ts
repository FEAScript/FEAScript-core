/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2027 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

/**
 * Function to solve a general (non-symmetric or indefinite) system of linear equations with the restarted
 * generalized minimal residual method, GMRES(m), right-preconditioned with the Jacobi (diagonal) or incomplete LU
 * (ILU(0)) preconditioner
 *
 * Each row of the system is divided by its diagonal entry first. Right preconditioning, A M⁻¹ y = b with x = M⁻¹ y,
 * keeps the residual that GMRES minimizes equal to that of this scaled system, D⁻¹ (b − A x), one of the two measures
 * that the iterative solvers stop on (see iterations.js); the other, of b − A x, is computed at each restart. Within a
 * cycle the norm of the scaled residual comes from the Givens rotations at no cost; at each restart it is computed
 * again from the matrix, so rounding in the rotations cannot report convergence that the solution does not have
 * @param {SparseMatrix|array} systemMatrix - The system matrix (SparseMatrix or dense array of arrays)
 * @param {array} rightHandSideVector - The right-hand side vector
 * @param {array} initialGuess - Initial guess for solution vector
 * @param {object} [options] - Optional parameters for the solver:
 *  - maxIterations: The most iterations (matrix-vector products) to perform, over all restart cycles (default 10000)
 *  - tolerance: The convergence tolerance on the residual relative to the right-hand side, ‖b − A x‖₂ / ‖b‖₂, and
 *    on the same with each row divided by its diagonal entry (default 1e-8)
 *  - preconditioner: "ilu0" (default) or "jacobi" (see preconditioners.js)
 *  - restart: The Krylov basis size before a restart (default 50)
 * @returns {object} An object containing:
 *  - solutionVector: The solution vector (Float64Array)
 *  - iterations: The number of iterations performed
 *  - converged: Boolean indicating whether the method converged
 * @throws {FEAScriptError} UNSUPPORTED_SOLVER if the preconditioner cannot be built (a zero pivot)
 */
export function gmresSolver(systemMatrix: SparseMatrix | array, rightHandSideVector: array, initialGuess: array, options?: object): object;
/**
 * Function to solve a general system with GMRES, as gmresSolver does, on several threads (see threadPool.js). The
 * result is the same, bit for bit, on any number of threads. The threads need SharedArrayBuffer and the Jacobi
 * preconditioner (ILU(0) is sequential); without them, or with threads ≤ 1, the solve runs on this thread
 * @param {SparseMatrix|array} systemMatrix - The system matrix (SparseMatrix or dense array of arrays)
 * @param {array} rightHandSideVector - The right-hand side vector
 * @param {array} initialGuess - Initial guess for solution vector
 * @param {object} [options] - The options of gmresSolver, and threads: the number of threads
 * @returns {Promise<object>} What gmresSolver returns, and threads: the number of threads used
 * @throws {FEAScriptError} UNSUPPORTED_SOLVER if the preconditioner cannot be built; INTERNAL_ERROR if a worker
 *  fails
 */
export function gmresSolverThreaded(systemMatrix: SparseMatrix | array, rightHandSideVector: array, initialGuess: array, options?: object): Promise<object>;
export const defaultRestart: 50;
import { SparseMatrix } from "../linalg/sparseMatrix.js";
