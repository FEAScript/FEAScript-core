/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2026 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

// The iterations of the iterative solvers, written on a small set of kernels: operations on whole vectors, each
// vector named by its index. The same iterations run on one thread, with the kernels of createKernels, and on many,
// in a worker of threadPool.js with kernels that split each operation among the threads by rows. They are sent to
// the workers as their source, so each uses nothing from outside its body. The kernels:
//  - multiply(source, target): target = A source
//  - dot(first, second): first · second, summed block by block (see reductions.js)
//  - axpy(alpha, source, target): target += alpha source
//  - subtract(first, second, target): target = first − second
//  - divide(target, divisor): target = target / divisor
//  - zero(target): target = 0
//  - copy(source, target): target = source
//  - update(source, beta, target): target = source + beta target
//  - precondition(source, target): target = M⁻¹ source
//  - jacobiSweep(x, updated, difference, b): one Jacobi step, updated = D⁻¹ (b − (A − D) x), and
//    difference = D (updated − x), the residual of x
// Each kernel does the same arithmetic, entry by entry, in createKernels and in threadPool.js, so a solve gives the
// same result bit for bit on any number of threads

// Internal imports
import { blockedDot } from "../linalg/reductions.js";

/**
 * Function to run the iterations of the preconditioned conjugate gradient method on a symmetric positive definite
 * system A x = b
 * @param {object} kernels - The kernels (see above), on the vectors x (0, the initial guess on entry, the solution
 *  on return), r (1), z (2), p (3), q (4) and b (5, the right-hand side)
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
 * Function to run the iterations of the Jacobi method on a system A x = b. Each step stops on the residual of its
 * starting iterate, r = b − A x = D (updated − x), relative to the right-hand side: the size of the update alone is
 * not a convergence measure, since Jacobi converges slowly and small updates can remain far from the solution
 * @param {object} kernels - The kernels (see above), on the vectors x (0, the initial guess on entry, the solution
 *  on return), updated (1), difference (2) and b (3, the right-hand side)
 * @param {object} parameters - maxIterations and tolerance, on the residual relative to the right-hand side
 * @returns {object} iterations and converged
 */
export function jacobiIterations(kernels, parameters) {
  const x = 0;
  const updated = 1;
  const difference = 2;
  const b = 3;
  const { maxIterations, tolerance } = parameters;
  const rightHandSideNorm = Math.sqrt(kernels.dot(b, b)) || 1; // An absolute residual for a zero right-hand side

  for (let iteration = 0; iteration < maxIterations; iteration++) {
    kernels.jacobiSweep(x, updated, difference, b);
    const residual = Math.sqrt(kernels.dot(difference, difference)) / rightHandSideNorm;
    kernels.copy(updated, x);
    if (residual < tolerance) return { iterations: iteration + 1, converged: true };
  }
  return { iterations: maxIterations, converged: false };
}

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
export function gmresIterations(kernels, parameters) {
  const x = 0;
  const b = 1;
  const preconditioned = 2;
  const work = 3;
  const basis = 4; // Basis vector i is the vector basis + i
  const { maxIterations, tolerance, restart: m } = parameters;
  const rightHandSideNorm = Math.sqrt(kernels.dot(b, b)) || 1; // An absolute residual for a zero right-hand side

  // The Hessenberg matrix H stored by columns, the Givens rotations and the right-hand side g of the small
  // least-squares problem
  const hessenberg = Array.from({ length: m }, () => new Float64Array(m + 1));
  const cosines = new Float64Array(m);
  const sines = new Float64Array(m);
  const g = new Float64Array(m + 1);
  const coefficients = new Float64Array(m);

  let iterations = 0;
  while (true) {
    // r = b − A x, computed from the matrix at the start of each cycle
    kernels.multiply(x, work);
    kernels.subtract(b, work, basis);
    const beta = Math.sqrt(kernels.dot(basis, basis));
    if (beta / rightHandSideNorm < tolerance) return { iterations, converged: true };
    if (iterations >= maxIterations) return { iterations, converged: false };

    kernels.divide(basis, beta);
    g.fill(0);
    g[0] = beta;

    // Arnoldi with modified Gram-Schmidt, A M⁻¹ V_j = V_{j+1} H_j
    let j = 0;
    for (; j < m && iterations < maxIterations; j++) {
      iterations++;
      kernels.precondition(basis + j, preconditioned);
      const w = basis + j + 1;
      kernels.multiply(preconditioned, w);
      const column = hessenberg[j];
      for (let i = 0; i <= j; i++) {
        const h = kernels.dot(w, basis + i);
        column[i] = h;
        kernels.axpy(-h, basis + i, w);
      }
      const wNorm = Math.sqrt(kernels.dot(w, w));
      column[j + 1] = wNorm;

      // The earlier rotations on the new column, then a new rotation that zeroes H[j + 1][j]
      for (let i = 0; i < j; i++) {
        const t = cosines[i] * column[i] + sines[i] * column[i + 1];
        column[i + 1] = -sines[i] * column[i] + cosines[i] * column[i + 1];
        column[i] = t;
      }
      const radius = Math.hypot(column[j], column[j + 1]);
      cosines[j] = radius === 0 ? 1 : column[j] / radius;
      sines[j] = radius === 0 ? 0 : column[j + 1] / radius;
      column[j] = radius;
      column[j + 1] = 0;
      g[j + 1] = -sines[j] * g[j];
      g[j] = cosines[j] * g[j];

      // |g[j + 1]| is the residual norm of the current iterate; a zero wNorm means the Krylov space is exhausted
      // (a "lucky breakdown"): the iterate is then exact
      if (Math.abs(g[j + 1]) / rightHandSideNorm < tolerance || wNorm === 0) {
        j++;
        break;
      }
      kernels.divide(w, wNorm);
    }

    // y from the triangular system H y = g, then x += M⁻¹ V y
    for (let i = j - 1; i >= 0; i--) {
      let sum = g[i];
      for (let k = i + 1; k < j; k++) sum -= hessenberg[k][i] * coefficients[k];
      coefficients[i] = hessenberg[i][i] === 0 ? 0 : sum / hessenberg[i][i];
    }
    kernels.zero(work);
    for (let i = 0; i < j; i++) kernels.axpy(coefficients[i], basis + i, work);
    kernels.precondition(work, preconditioned);
    kernels.axpy(1, preconditioned, x);
  }
}

/**
 * Function to create the kernels of the iterations on one thread
 * @param {Float64Array[]} vectors - The vectors of the iterations, in their order
 * @param {object} csr - The matrix A in CSR format: rowPointers, columnIndices, values
 * @param {object} [options] - precondition: apply(r, z) of the preconditioner, which sets z = M⁻¹ r; diagonal:
 *  the diagonal of A (for jacobiSweep)
 * @returns {object} The kernels
 */
export function createKernels(vectors, csr, { precondition, diagonal } = {}) {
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
    divide(target, divisor) {
      const to = vectors[target];
      for (let i = 0; i < n; i++) to[i] /= divisor;
    },
    zero: (target) => vectors[target].fill(0),
    copy: (source, target) => vectors[target].set(vectors[source]),
    update(source, beta, target) {
      const from = vectors[source];
      const to = vectors[target];
      for (let i = 0; i < n; i++) to[i] = from[i] + beta * to[i];
    },
    precondition: (source, target) => precondition(vectors[source], vectors[target]),
    jacobiSweep(current, next, difference, rightHandSide) {
      const x = vectors[current];
      const updated = vectors[next];
      const residual = vectors[difference];
      const b = vectors[rightHandSide];
      for (let i = 0; i < n; i++) {
        let offDiagonalSum = 0;
        for (let k = rowPointers[i]; k < rowPointers[i + 1]; k++) {
          const j = columnIndices[k];
          if (j !== i) offDiagonalSum += values[k] * x[j];
        }
        updated[i] = (b[i] - offDiagonalSum) / diagonal[i];
        residual[i] = diagonal[i] * (updated[i] - x[i]);
      }
    },
  };
}
