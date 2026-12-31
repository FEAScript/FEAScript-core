/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2027 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

/**
 * Function to solve a symmetric definite system of linear equations with the preconditioned conjugate gradient
 * (PCG) method, with the Jacobi (diagonal), SSOR, incomplete Cholesky (IC(0)) or algebraic multigrid preconditioner
 *
 * The models assemble the Jacobian of the residual, J = −K, so their matrices are negative definite, while a
 * Dirichlet condition puts +1 on the diagonal of its (decoupled) row. Each row i is therefore multiplied by the
 * sign sᵢ of its diagonal entry first: S A x = S b has the same solution and the same residual norm, and its
 * matrix is symmetric positive definite for every such system. The scaled matrix is checked for symmetry before
 * iterating, which also catches coupled rows of opposite signs; a direction with p·Ap ≤ 0 shows that it is not
 * positive definite. Either stops the solve instead of returning a wrong result
 * @param {SparseMatrix|array} systemMatrix - The system matrix (SparseMatrix or dense array of arrays)
 * @param {array} rightHandSideVector - The right-hand side vector
 * @param {array} initialGuess - Initial guess for solution vector
 * @param {object} [options] - Optional parameters for the solver:
 *  - maxIterations: The most iterations to perform
 *  - tolerance: The convergence tolerance on the residual relative to the right-hand side, ‖b − A x‖₂ / ‖b‖₂, and
 *    on the same with each row divided by its diagonal entry (see pcgIterations)
 *  - preconditioner: "ic0" (default), "jacobi", "ssor" or "amg" (see preconditioners.js)
 * @returns {object} An object containing:
 *  - solutionVector: The solution vector (Float64Array)
 *  - iterations: The number of iterations performed
 *  - converged: Boolean indicating whether the method converged
 *  - multigrid: For "amg", { unknowns }, the number of unknowns on each level; else null
 * @throws {FEAScriptError} UNSUPPORTED_SOLVER if the matrix is not symmetric or not positive definite
 */
export function pcgSolver(systemMatrix: SparseMatrix | array, rightHandSideVector: array, initialGuess: array, options?: object): object;
/**
 * Function to solve a symmetric definite system with the PCG method, as pcgSolver does, on several threads (see
 * threadPool.js). The result is the same, bit for bit, on any number of threads. The threads need
 * SharedArrayBuffer and the Jacobi preconditioner; without them, or with threads ≤ 1, the solve runs on this thread
 * @param {SparseMatrix|array} systemMatrix - The system matrix (SparseMatrix or dense array of arrays)
 * @param {array} rightHandSideVector - The right-hand side vector
 * @param {array} initialGuess - Initial guess for solution vector
 * @param {object} [options] - The options of pcgSolver, and threads: the number of threads
 * @returns {Promise<object>} What pcgSolver returns, and threads: the number of threads used
 * @throws {FEAScriptError} UNSUPPORTED_SOLVER if the matrix is not symmetric or not positive definite;
 *  INTERNAL_ERROR if a worker fails
 */
export function pcgSolverThreaded(systemMatrix: SparseMatrix | array, rightHandSideVector: array, initialGuess: array, options?: object): Promise<object>;
import { SparseMatrix } from "../linalg/sparseMatrix.js";
