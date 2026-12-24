/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2027 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

/**
 * Function to run the iterations of the preconditioned conjugate gradient method on a symmetric positive definite
 * system A x = b. They stop when both the residual relative to the right-hand side, ‖r‖ / ‖b‖, and the same with each
 * row divided by its diagonal entry, ‖D⁻¹ r‖ / ‖D⁻¹ b‖, are below the tolerance. The first alone is not enough: the
 * row of a prescribed value has 1 on its diagonal and the value on its right-hand side, whatever the coefficients, so
 * with small coefficients (e.g. a conductivity in W/(mm·K)) these rows make ‖b‖ large, and the residual of the others
 * looks small far from the solution
 * @param {object} kernels - The kernels (see above), on the vectors x (0, the initial guess on entry, the solution
 *  on return), r (1), z (2), p (3), q (4) and b (5, the right-hand side)
 * @param {object} parameters - maxIterations and tolerance, on the residual relative to the right-hand side
 * @returns {object} iterations, converged, and the curvature p·Ap when a direction with p·Ap ≤ 0 stopped the
 *  iterations (the matrix is then not positive definite)
 */
export function pcgIterations(kernels: object, parameters: object): object;
/**
 * Function to run the iterations of the Jacobi method on a system A x = b. Each step stops on the residual of its
 * starting iterate, r = b − A x = D (updated − x), relative to the right-hand side: the size of the update alone is
 * not a convergence measure, since Jacobi converges slowly and small updates can remain far from the solution
 * @param {object} kernels - The kernels (see above), on the vectors x (0, the initial guess on entry, the solution
 *  on return), updated (1, every other iterate), difference (2) and b (3, the right-hand side)
 * @param {object} parameters - maxIterations and tolerance, on the residual relative to the right-hand side
 * @returns {object} iterations and converged
 */
export function jacobiIterations(kernels: object, parameters: object): object;
/**
 * Function to run the iterations of the restarted generalized minimal residual method, GMRES(m), right
 * preconditioned, on a general system A x = b (see gmresSolver.js)
 * @param {object} kernels - The kernels (see above), on the vectors x (0, the initial guess on entry, the solution
 *  on return), b (1, the right-hand side), preconditioned (2), work (3) and the m + 1 vectors of the Krylov basis
 *  (4 to m + 4)
 * @param {object} parameters - maxIterations, tolerance (on the residual relative to the right-hand side) and
 *  restart, m, the size of the Krylov basis before a restart
 * @returns {object} iterations and converged
 */
export function gmresIterations(kernels: object, parameters: object): object;
/**
 * Function to create the kernels of the iterations on one thread
 * @param {Float64Array[]} vectors - The vectors of the iterations, in their order
 * @param {object} csr - The matrix A in CSR format: rowPointers, columnIndices, values
 * @param {object} [options] - precondition: apply(r, z) of the preconditioner, which sets z = M⁻¹ r; diagonal:
 *  the diagonal of A (for jacobiSweep); inverseDiagonal: its inverse (for scaledSquare and pcgStep)
 * @returns {object} The kernels
 */
export function createKernels(vectors: Float64Array[], csr: object, { precondition, diagonal, inverseDiagonal }?: object): object;
