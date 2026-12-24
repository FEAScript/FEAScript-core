/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2027 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

// External imports
import { init, cleanup } from "../vendor/wgblas/init.js";
import { GpuSparseMatrix } from "../vendor/wgblas/GpuSparseMatrix.js";
import { GpuVector } from "../vendor/wgblas/GpuVector.js";
import { dcsrmv } from "../vendor/wgblas/dcsrmv.js";
import { dcopy } from "../vendor/wgblas/dcopy.js";
import { dnrm2 } from "../vendor/wgblas/dnrm2.js";

// Internal imports
import { debugLog } from "../utilities/logging.js";

// The browser modules of wgblas (src/vendor/wgblas/), whose shaders are linked at build time. They run where
// WebGPU is navigator.gpu (browsers and their workers); Node.js needs the "wgblas" package instead
const vendoredWgblas = { init, cleanup, GpuSparseMatrix, GpuVector, dcsrmv, dcopy, dnrm2 };

/**
 * Class to provide a GPU-accelerated Jacobi solver using wgblas/WebGPU
 * The system matrix stays in compressed sparse row (CSR) format on the GPU, and the arithmetic runs in
 * double-double (pairs of 32-bit floats, about 48 bits of mantissa), since WGSL has no 64-bit floats
 */
export class WebGPUComputeEngine {
  /**
   * Constructor to create a WebGPUComputeEngine instance
   * The engine remains uninitialized until initialize() is called
   * @param {object} [wgblas] - The wgblas functions and classes to use: by default the vendored browser modules;
   *  in Node.js, the "wgblas" package (import("wgblas")), which links its shaders at run time
   */
  constructor(wgblas = vendoredWgblas) {
    this.wgblas = wgblas;
    this.device = null;
  }

  /**
   * Function to initialize the WebGPU compute engine
   * @param {string} [powerPreference='high-performance'] - The power preference for the GPU adapter
   * @returns {Promise<void>} Resolves when wgblas has a GPU device
   */
  async initialize(powerPreference = "high-performance") {
    if (!this.device) this.device = await this.wgblas.init({ powerPreference });
  }

  /**
   * Function to solve a system of linear equations using the Jacobi iterative method (GPU asynchronous version)
   * Each iteration computes r = R − J u and u ← u + D⁻¹ r with sparse matrix-vector products, D⁻¹ being stored as a
   * diagonal CSR matrix, so the whole iteration stays on the GPU. Only the residual norm is read back, every few
   * iterations, and once it is below the tolerance also the norm of D⁻¹ r (see iterations.js for why both are needed)
   * @param {object} systemMatrix - The system matrix in CSR format, as SparseMatrix.toCSR() returns it:
   *  - rowPointers: Start of each row in columnIndices and values (Int32Array, length n + 1)
   *  - columnIndices: Column index of each stored entry, sorted within each row (Int32Array)
   *  - values: Value of each stored entry (Float64Array)
   * @param {array} rightHandSideVector - The right-hand side vector
   * @param {array} initialGuess - Initial guess for solution vector
   * @param {object} [options] - Optional parameters for the solver, such as `maxIterations` and `tolerance` (on the
   *  residual relative to the right-hand side, ‖R − J u‖₂ / ‖R‖₂, and on the same with each row divided by its
   *  diagonal entry, as for the CPU Jacobi solver)
   * @returns {Promise<object>} Result object containing the solution, iteration count, and convergence flag
   */
  async webgpuJacobiSolver(systemMatrix, rightHandSideVector, initialGuess, options = {}) {
    await this.initialize();
    const { maxIterations, tolerance } = options;
    const { rowPointers, columnIndices, values } = systemMatrix;
    const n = rightHandSideVector.length;
    const device = this.device;
    const { GpuSparseMatrix, GpuVector, dcsrmv, dcopy, dnrm2 } = this.wgblas;

    // The inverse of the diagonal, as a diagonal CSR matrix: one entry per row, in its own column
    const inverseDiagonal = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      for (let k = rowPointers[i]; k < rowPointers[i + 1]; k++) {
        if (columnIndices[k] === i) inverseDiagonal[i] = 1 / values[k];
      }
    }
    const diagonalPointers = Int32Array.from({ length: n + 1 }, (_, i) => i);
    const diagonalColumns = diagonalPointers.subarray(0, n);

    // The norms of the right-hand side R and of D⁻¹ R, in 64-bit floats on the CPU
    let rightHandSideNorm = 0;
    let scaledRightHandSideNorm = 0;
    for (let i = 0; i < n; i++) {
      rightHandSideNorm += rightHandSideVector[i] ** 2;
      scaledRightHandSideNorm += (inverseDiagonal[i] * rightHandSideVector[i]) ** 2;
    }
    rightHandSideNorm = Math.sqrt(rightHandSideNorm) || 1; // An absolute residual for a zero right-hand side
    scaledRightHandSideNorm = Math.sqrt(scaledRightHandSideNorm) || 1;

    const gpuObjects = [];
    const upload = (object) => (gpuObjects.push(object), object);
    try {
      const matrix = upload(
        GpuSparseMatrix.from(device, Float64Array.from(values), columnIndices, rowPointers, n, n),
      );
      const inverseDiagonalMatrix = upload(
        GpuSparseMatrix.from(device, inverseDiagonal, diagonalColumns, diagonalPointers, n, n),
      );
      const rightHandSide = upload(GpuVector.from(device, Float64Array.from(rightHandSideVector)));
      const solution = upload(GpuVector.from(device, Float64Array.from(initialGuess)));
      const residualVector = upload(GpuVector.from(device, new Float64Array(n)));
      const scaledResidualVector = upload(GpuVector.from(device, new Float64Array(n)));

      // Reading the residual norm back waits for the GPU, so it is checked only every few iterations
      const residualCheckInterval = Math.max(1, Math.min(10, Math.floor(maxIterations / 4) || 1));
      let iterations = maxIterations;
      let converged = false;

      for (let iter = 0; iter < maxIterations; iter++) {
        // r = R − J u, then u ← u + D⁻¹ r
        await dcopy(device, n, rightHandSide, 1, residualVector, 1);
        await dcsrmv(device, "no-transpose", -1, matrix, solution, 1, 1, residualVector, 1);
        await dcsrmv(device, "no-transpose", 1, inverseDiagonalMatrix, residualVector, 1, 1, solution, 1);

        const shouldCheckResidual = (iter + 1) % residualCheckInterval === 0 || iter === maxIterations - 1;
        if (!shouldCheckResidual) continue;

        // Residual of the iterate before this step, relative to the right-hand side (as the CPU Jacobi)
        const { nrm2 } = await dnrm2(device, n, residualVector, 1);
        const residual = nrm2 / rightHandSideNorm;
        iterations = iter + 1;
        debugLog(`Jacobi: Iteration ${iterations}, relative residual: ${residual}`);
        if (!(residual < tolerance)) continue;

        // The same with each row divided by its diagonal entry
        await dcsrmv(
          device,
          "no-transpose",
          1,
          inverseDiagonalMatrix,
          residualVector,
          1,
          0,
          scaledResidualVector,
          1,
        );
        const scaled = await dnrm2(device, n, scaledResidualVector, 1);
        if (scaled.nrm2 / scaledRightHandSideNorm < tolerance) {
          converged = true;
          break;
        }
      }

      if (!converged) {
        debugLog(`Jacobi: Did not converge in ${maxIterations} iterations`);
      }

      return { solutionVector: await solution.read(), iterations, converged };
    } finally {
      gpuObjects.forEach((object) => object.destroy());
    }
  }

  /**
   * Function to destroy the compute engine and release its GPU device
   * @returns {Promise<void>} Resolves when GPU resources have been released
   */
  async destroy() {
    if (this.device) this.wgblas.cleanup(this.device);
    this.device = null;
  }
}
