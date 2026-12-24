/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2027 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

// The iterations of the iterative solvers, written on a small set of kernels: operations on whole vectors, each
// vector named by its index. The same iterations run on one thread, with the kernels of createKernels, and on many,
// in a worker of threadPool.js with kernels that split each operation among the threads by rows. They are sent to
// the workers as their source, so each uses nothing from outside its body. The kernels:
//  - multiply(source, target): target = A source
//  - dot(first, second): first · second, summed block by block (see reductions.js)
//  - scaledSquare(source): (D⁻¹ source) · (D⁻¹ source), with D the diagonal of A
//  - unscaledSquare(source): (D source) · (D source), for a system whose rows were divided by D
//  - axpy(alpha, source, target): target += alpha source
//  - subtract(first, second, target): target = first − second
//  - divide(target, divisor): target = target / divisor
//  - zero(target): target = 0
//  - copy(source, target): target = source
//  - update(source, beta, target): target = source + beta target
//  - precondition(source, target): target = M⁻¹ source
//  - jacobiSweep(x, updated, difference, b): one Jacobi step, updated = D⁻¹ (b − (A − D) x), and
//    difference = D (updated − x), the residual of x; returns [difference · difference, the same of updated − x]
// and the fused kernels, which do several of these in one pass over the rows, so that the threads meet once for them
// instead of once each:
//  - multiplyDot(source, target): target = A source; returns source · target
//  - pcgStep(alpha, p, q, x, r, z): x += alpha p, r −= alpha q, z = M⁻¹ r; returns [r · r, r · z, (D⁻¹ r) · (D⁻¹ r)]
//  - axpyDot(alpha, source, target, other): target += alpha source; returns target · other
//  - scaleAndPrecondition(target, divisor, preconditioned): target = target / divisor, preconditioned = M⁻¹ target
// Each kernel does the same arithmetic, entry by entry, in createKernels and in threadPool.js, so a solve gives the
// same result bit for bit on any number of threads. A fused kernel gives the same bits as the kernels it fuses

// Every method stops when both ‖r‖ / ‖b‖ and ‖D⁻¹ r‖ / ‖D⁻¹ b‖, with each row divided by its diagonal entry, are
// below the tolerance. The first alone is not enough: the row of a prescribed value has 1 on its diagonal and the
// value on its right-hand side, whatever the coefficients, so with small coefficients (e.g. a conductivity in
// W/(mm·K)) these rows make ‖b‖ large, and the residual of the others looks small far from the solution

// Internal imports
import { blockedDot, reductionBlockSize } from "../linalg/reductions.js";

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

  const scaledRightHandSideNorm = Math.sqrt(kernels.scaledSquare(b)) || 1;
  const isConverged = (residualSquared, scaledSquared) =>
    Math.sqrt(residualSquared) / rightHandSideNorm < tolerance &&
    Math.sqrt(scaledSquared) / scaledRightHandSideNorm < tolerance;

  // Initial residual r = b − A x, preconditioned residual z = M⁻¹ r and first search direction p = z
  kernels.multiply(x, q);
  kernels.subtract(b, q, r);
  kernels.precondition(r, z);
  kernels.copy(z, p);
  if (isConverged(kernels.dot(r, r), kernels.scaledSquare(r))) return { iterations: 0, converged: true };
  let residualDotPreconditioned = kernels.dot(r, z);

  // Three passes over the rows per iteration: q = A p with p · q; the updates of x and r with r · r, z = M⁻¹ r and
  // r · z; and the new direction p
  for (let iteration = 0; iteration < maxIterations; iteration++) {
    const curvature = kernels.multiplyDot(p, q);
    if (!(curvature > 0)) return { iterations: iteration + 1, converged: false, curvature };

    // x += α p, r −= α A p, z = M⁻¹ r (also on the last iteration, where it is not needed)
    const stepLength = residualDotPreconditioned / curvature;
    const [residualSquared, updatedDot, scaledSquared] = kernels.pcgStep(stepLength, p, q, x, r, z);
    if (isConverged(residualSquared, scaledSquared)) {
      return { iterations: iteration + 1, converged: true };
    }

    // p = z + β p
    const directionWeight = updatedDot / residualDotPreconditioned;
    residualDotPreconditioned = updatedDot;
    kernels.update(z, directionWeight, p);
  }
  return { iterations: maxIterations, converged: false };
}

/**
 * Function to run the iterations of the Jacobi method on a system A x = b. Each step stops on the residual of its
 * starting iterate, r = b − A x = D (updated − x), relative to the right-hand side: the size of the update alone,
 * not relative to D⁻¹ b, is not a convergence measure, since Jacobi converges slowly and small updates can remain far
 * from the solution
 * @param {object} kernels - The kernels (see above), on the vectors x (0, the initial guess on entry, the solution
 *  on return), updated (1, every other iterate), difference (2) and b (3, the right-hand side)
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

  const scaledRightHandSideNorm = Math.sqrt(kernels.scaledSquare(b)) || 1;

  // One pass over the rows per iteration: the sweep reads the iterate from one vector and writes the next into the
  // other, and the two swap; the last iterate is copied into x at the end
  let current = x;
  let next = updated;
  for (let iteration = 0; iteration < maxIterations; iteration++) {
    const [residualSquared, scaledSquared] = kernels.jacobiSweep(current, next, difference, b);
    [current, next] = [next, current];
    if (
      Math.sqrt(residualSquared) / rightHandSideNorm < tolerance &&
      Math.sqrt(scaledSquared) / scaledRightHandSideNorm < tolerance
    ) {
      if (current !== x) kernels.copy(current, x);
      return { iterations: iteration + 1, converged: true };
    }
  }
  if (current !== x) kernels.copy(current, x);
  return { iterations: maxIterations, converged: false };
}

/**
 * Function to run the iterations of the restarted generalized minimal residual method, GMRES(m), right
 * preconditioned, on a general system A x = b whose rows were divided by their diagonal entries (see gmresSolver.js).
 * The residual it minimizes is then the scaled one; that of the system before the scaling is computed at each restart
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
  const scaledRightHandSideNorm = Math.sqrt(kernels.dot(b, b)) || 1; // An absolute residual for a zero right-hand side
  const rightHandSideNorm = Math.sqrt(kernels.unscaledSquare(b)) || 1;

  // The Hessenberg matrix H stored by columns, the Givens rotations and the right-hand side g of the small
  // least-squares problem
  const hessenberg = Array.from({ length: m }, () => new Float64Array(m + 1));
  const cosines = new Float64Array(m);
  const sines = new Float64Array(m);
  const g = new Float64Array(m + 1);
  const coefficients = new Float64Array(m);

  let iterations = 0;
  let safety = 1;
  while (true) {
    // r = b − A x, computed from the matrix at the start of each cycle
    kernels.multiply(x, work);
    kernels.subtract(b, work, basis);
    const beta = Math.sqrt(kernels.dot(basis, basis));
    const relativeResidual = Math.max(
      beta / scaledRightHandSideNorm,
      Math.sqrt(kernels.unscaledSquare(basis)) / rightHandSideNorm,
    );
    if (relativeResidual < tolerance) return { iterations, converged: true };
    if (iterations >= maxIterations) return { iterations, converged: false };

    // The cycle ends at this norm of the scaled residual, where the larger of the two relative residuals is at the
    // tolerance if both fall alike; if they did not in a cycle that ended there, the next one goes 10 times further
    const target = (safety * beta * tolerance) / relativeResidual;
    safety = 1;

    // The first basis vector r / β, and M⁻¹ of it for the first step
    kernels.scaleAndPrecondition(basis, beta, preconditioned);
    g.fill(0);
    g[0] = beta;

    // Arnoldi with modified Gram-Schmidt, A M⁻¹ V_j = V_{j+1} H_j. Each update of w is fused with the next dot
    // product, w · v_{i+1}, or with w · w after the last one
    let j = 0;
    for (; j < m && iterations < maxIterations; j++) {
      iterations++;
      const w = basis + j + 1;
      kernels.multiply(preconditioned, w);
      const column = hessenberg[j];
      let h = kernels.dot(w, basis);
      for (let i = 0; i < j; i++) {
        column[i] = h;
        h = kernels.axpyDot(-h, basis + i, w, basis + i + 1);
      }
      column[j] = h;
      const wNorm = Math.sqrt(kernels.axpyDot(-h, basis + j, w, w));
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
      if (Math.abs(g[j + 1]) < target || wNorm === 0) {
        safety = 0.1;
        j++;
        break;
      }
      // The next basis vector w / ‖w‖, and M⁻¹ of it for the next step (not needed when this was the last step of
      // the cycle)
      kernels.scaleAndPrecondition(w, wNorm, preconditioned);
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
 *  the diagonal of A (for jacobiSweep), or that its rows were divided by (for unscaledSquare); inverseDiagonal: the
 *  inverse of the diagonal of A (for scaledSquare and pcgStep)
 * @returns {object} The kernels
 */
export function createKernels(vectors, csr, { precondition, diagonal, inverseDiagonal } = {}) {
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
    scaledSquare(source) {
      const from = vectors[source];
      let total = 0;
      for (let start = 0; start < n; start += reductionBlockSize) {
        const end = Math.min(n, start + reductionBlockSize);
        let sum = 0;
        for (let i = start; i < end; i++) {
          const scaled = inverseDiagonal[i] * from[i];
          sum += scaled * scaled;
        }
        total += sum;
      }
      return total;
    },
    unscaledSquare(source) {
      const from = vectors[source];
      let total = 0;
      for (let start = 0; start < n; start += reductionBlockSize) {
        const end = Math.min(n, start + reductionBlockSize);
        let sum = 0;
        for (let i = start; i < end; i++) {
          const unscaled = diagonal[i] * from[i];
          sum += unscaled * unscaled;
        }
        total += sum;
      }
      return total;
    },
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
    // The fused kernels, in one pass over the rows where they can, block by block as blockedDot: the same
    // arithmetic in the same order as the kernels they fuse. The preconditioner here can be any, so it runs on its
    // own (on several threads it is Jacobi only, applied row by row in the same pass)
    multiplyDot(source, target) {
      const from = vectors[source];
      const to = vectors[target];
      let total = 0;
      for (let start = 0; start < n; start += reductionBlockSize) {
        const end = Math.min(n, start + reductionBlockSize);
        let dot = 0;
        for (let i = start; i < end; i++) {
          let sum = 0;
          for (let k = rowPointers[i]; k < rowPointers[i + 1]; k++) sum += values[k] * from[columnIndices[k]];
          to[i] = sum;
          dot += from[i] * sum;
        }
        total += dot;
      }
      return total;
    },
    pcgStep(alpha, p, q, x, r, z) {
      const direction = vectors[p];
      const product = vectors[q];
      const solution = vectors[x];
      const residual = vectors[r];
      let residualSquared = 0;
      let scaledSquared = 0;
      for (let start = 0; start < n; start += reductionBlockSize) {
        const end = Math.min(n, start + reductionBlockSize);
        let sum = 0;
        let scaledSum = 0;
        for (let i = start; i < end; i++) {
          solution[i] += alpha * direction[i];
          residual[i] += -alpha * product[i];
          sum += residual[i] * residual[i];
          const scaled = inverseDiagonal[i] * residual[i];
          scaledSum += scaled * scaled;
        }
        residualSquared += sum;
        scaledSquared += scaledSum;
      }
      precondition(residual, vectors[z]);
      return [residualSquared, blockedDot(residual, vectors[z]), scaledSquared];
    },
    axpyDot(alpha, source, target, other) {
      const from = vectors[source];
      const to = vectors[target];
      const otherVector = vectors[other];
      let total = 0;
      for (let start = 0; start < n; start += reductionBlockSize) {
        const end = Math.min(n, start + reductionBlockSize);
        let sum = 0;
        for (let i = start; i < end; i++) {
          to[i] += alpha * from[i];
          sum += to[i] * otherVector[i];
        }
        total += sum;
      }
      return total;
    },
    scaleAndPrecondition(target, divisor, preconditioned) {
      const to = vectors[target];
      for (let i = 0; i < n; i++) to[i] /= divisor;
      precondition(to, vectors[preconditioned]);
    },
    jacobiSweep(current, next, difference, rightHandSide) {
      const x = vectors[current];
      const updated = vectors[next];
      const residual = vectors[difference];
      const b = vectors[rightHandSide];
      let residualSquared = 0;
      let scaledSquared = 0;
      for (let start = 0; start < n; start += reductionBlockSize) {
        const end = Math.min(n, start + reductionBlockSize);
        let sum = 0;
        let scaledSum = 0;
        for (let i = start; i < end; i++) {
          let offDiagonalSum = 0;
          for (let k = rowPointers[i]; k < rowPointers[i + 1]; k++) {
            const j = columnIndices[k];
            if (j !== i) offDiagonalSum += values[k] * x[j];
          }
          updated[i] = (b[i] - offDiagonalSum) / diagonal[i];
          const step = updated[i] - x[i];
          residual[i] = diagonal[i] * step;
          sum += residual[i] * residual[i];
          scaledSum += step * step;
        }
        residualSquared += sum;
        scaledSquared += scaledSum;
      }
      return [residualSquared, scaledSquared];
    },
  };
}
