/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2026 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

/**
 * Function to run the iterations of the preconditioned conjugate gradient method on a symmetric positive definite
 * system A x = b, through a set of kernels. The same function runs on one thread, with the kernels of
 * createPcgKernels, and on many, in a worker of threadPool.js with kernels that split each operation among the
 * threads. It is sent to the workers as its source, so it uses nothing from outside its body
 * @param {object} kernels - The operations on the vectors, each named by its index: x (0, the initial guess on
 *  entry, the solution on return), r (1), z (2), p (3), q (4) and b (5, the right-hand side):
 *  - multiply(source, target): target = A source
 *  - dot(first, second): first · second, summed block by block (see reductions.js)
 *  - axpy(alpha, source, target): target += alpha source
 *  - subtract(first, second, target): target = first − second
 *  - precondition(source, target): target = M⁻¹ source
 *  - copy(source, target): target = source
 *  - update(source, beta, target): target = source + beta target
 * @param {object} parameters - maxIterations and tolerance, on the residual relative to the right-hand side
 * @returns {object} iterations, converged, and the curvature p·Ap when a direction with p·Ap ≤ 0 stopped the
 *  iterations (the matrix is then not positive definite)
 */
export function pcgIterations(kernels: object, parameters: object): object;
/**
 * Function to create the kernels of pcgIterations on one thread
 * @param {Float64Array[]} vectors - The vectors x, r, z, p, q and b, in that order (see pcgIterations)
 * @param {object} csr - The matrix A in CSR format: rowPointers, columnIndices, values
 * @param {function} precondition - apply(r, z) of the preconditioner, which sets z = M⁻¹ r
 * @returns {object} The kernels
 */
export function createPcgKernels(vectors: Float64Array[], csr: object, precondition: Function): object;
