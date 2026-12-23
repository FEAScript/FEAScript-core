/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2026 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

// Internal imports
import { blockedDot } from "../linalg/reductions.js";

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
export function pcgIterations(kernels, parameters) {
  const x = 0;
  const r = 1;
  const z = 2;
  const p = 3;
  const q = 4;
  const b = 5;
  const { maxIterations, tolerance } = parameters;
  const rightHandSideNorm = Math.sqrt(kernels.dot(b, b)) || 1; // An absolute residual for a zero right-hand side

  // Initial residual r = b − A x, preconditioned residual z = M⁻¹ r and first search direction p = z
  kernels.multiply(x, q);
  kernels.subtract(b, q, r);
  kernels.precondition(r, z);
  kernels.copy(z, p);
  if (Math.sqrt(kernels.dot(r, r)) / rightHandSideNorm < tolerance) return { iterations: 0, converged: true };
  let residualDotPreconditioned = kernels.dot(r, z);

  for (let iteration = 0; iteration < maxIterations; iteration++) {
    kernels.multiply(p, q);
    const curvature = kernels.dot(p, q);
    if (!(curvature > 0)) return { iterations: iteration + 1, converged: false, curvature };

    // x += α p, r −= α A p
    const stepLength = residualDotPreconditioned / curvature;
    kernels.axpy(stepLength, p, x);
    kernels.axpy(-stepLength, q, r);
    if (Math.sqrt(kernels.dot(r, r)) / rightHandSideNorm < tolerance) {
      return { iterations: iteration + 1, converged: true };
    }

    // z = M⁻¹ r, p = z + β p
    kernels.precondition(r, z);
    const updatedDot = kernels.dot(r, z);
    const directionWeight = updatedDot / residualDotPreconditioned;
    residualDotPreconditioned = updatedDot;
    kernels.update(z, directionWeight, p);
  }
  return { iterations: maxIterations, converged: false };
}

/**
 * Function to create the kernels of pcgIterations on one thread
 * @param {Float64Array[]} vectors - The vectors x, r, z, p, q and b, in that order (see pcgIterations)
 * @param {object} csr - The matrix A in CSR format: rowPointers, columnIndices, values
 * @param {function} precondition - apply(r, z) of the preconditioner, which sets z = M⁻¹ r
 * @returns {object} The kernels
 */
export function createPcgKernels(vectors, csr, precondition) {
  const { rowPointers, columnIndices, values } = csr;
  const n = vectors[0].length;
  return {
    multiply(source, target) {
      const from = vectors[source];
      const to = vectors[target];
      for (let i = 0; i < n; i++) {
        let sum = 0;
        for (let k = rowPointers[i]; k < rowPointers[i + 1]; k++) sum += values[k] * from[columnIndices[k]];
        to[i] = sum;
      }
    },
    dot: (first, second) => blockedDot(vectors[first], vectors[second]),
    axpy(alpha, source, target) {
      const from = vectors[source];
      const to = vectors[target];
      for (let i = 0; i < n; i++) to[i] += alpha * from[i];
    },
    subtract(first, second, target) {
      const a = vectors[first];
      const c = vectors[second];
      const to = vectors[target];
      for (let i = 0; i < n; i++) to[i] = a[i] - c[i];
    },
    precondition: (source, target) => precondition(vectors[source], vectors[target]),
    copy: (source, target) => vectors[target].set(vectors[source]),
    update(source, beta, target) {
      const from = vectors[source];
      const to = vectors[target];
      for (let i = 0; i < n; i++) to[i] = from[i] + beta * to[i];
    },
  };
}
