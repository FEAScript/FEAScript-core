/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2026 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

/**
 * Function to tell whether one solve can run on several threads here: it needs SharedArrayBuffer, which Node.js
 * always has and a browser has only on a cross-origin isolated page (served with the COOP and COEP headers)
 * @returns {boolean} Whether a threaded solve is possible
 */
export function sharedMemoryAvailable(): boolean;
/**
 * Function to stop every worker of the pool. The next threaded solve starts new ones
 */
export function terminateThreadPool(): void;
/**
 * Function to run the iterations of an iterative solver on several threads
 * @param {object} job - The job:
 *  - routine: The iterations to run, "pcg", "jacobi" or "gmres" (see iterations.js)
 *  - csr: The matrix in CSR format: rowPointers, columnIndices, values
 *  - diagonal: The diagonal of the matrix, for the Jacobi method (optional)
 *  - inverseDiagonal: The inverse of the diagonal of the matrix, for the Jacobi preconditioner (optional)
 *  - vectors: The vectors of the iterations, in their order; the first, x, is the initial guess
 *  - parameters: The parameters of the iterations, such as maxIterations and tolerance
 *  - threads: The number of threads, at least 2
 * @returns {Promise<object>} outcome, what the iterations return, and solutionVector, the vector x at the end
 * @throws {FEAScriptError} INTERNAL_ERROR when a worker fails; WORKER_UNAVAILABLE when no worker can start
 */
export function runOnThreads(job: object): Promise<object>;
