/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2026 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

// Internal imports
import { euclideanNorm } from "../linalg/blasUtilities.js";
import { SparseMatrix } from "../linalg/sparseMatrix.js";
import { createGmresPreconditioner } from "./preconditioners.js";

// The Krylov basis size before a restart. Each basis vector costs one vector of memory, and each iteration
// orthogonalizes against all of them, so larger values converge in fewer iterations but cost more per iteration
export const defaultRestart = 50;

/**
 * Function to solve a general (non-symmetric or indefinite) system of linear equations with the restarted
 * generalized minimal residual method, GMRES(m), right-preconditioned with the Jacobi (diagonal) or incomplete LU
 * (ILU(0)) preconditioner
 *
 * Right preconditioning, A M⁻¹ y = b with x = M⁻¹ y, keeps the residual that GMRES minimizes equal to the true
 * residual b − A x, so the method stops on ‖b − A x‖₂ / ‖b‖₂, the same measure as the other iterative solvers.
 * Within a cycle that norm comes from the Givens rotations at no cost; at each restart it is computed again from
 * the matrix, so rounding in the rotations cannot report convergence that the solution does not have
 * @param {SparseMatrix|array} systemMatrix - The system matrix (SparseMatrix or dense array of arrays)
 * @param {array} rightHandSideVector - The right-hand side vector
 * @param {array} initialGuess - Initial guess for solution vector
 * @param {object} [options] - Optional parameters for the solver:
 *  - maxIterations: The most iterations (matrix-vector products) to perform, over all restart cycles (default 10000)
 *  - tolerance: The convergence tolerance on the residual relative to the right-hand side, ‖b − A x‖₂ / ‖b‖₂
 *    (default 1e-8)
 *  - preconditioner: "ilu0" (default) or "jacobi" (see preconditioners.js)
 *  - restart: The Krylov basis size before a restart (default 50)
 * @returns {object} An object containing:
 *  - solutionVector: The solution vector (Float64Array)
 *  - iterations: The number of iterations performed
 *  - converged: Boolean indicating whether the method converged
 * @throws {FEAScriptError} UNSUPPORTED_SOLVER if the preconditioner cannot be built (a zero pivot)
 */
export function gmresSolver(systemMatrix, rightHandSideVector, initialGuess, options = {}) {
  // Extract options
  // Defaults as in solveLinearSystem: without them the loop would neither converge nor reach a limit
  const {
    maxIterations = 10000,
    tolerance = 1e-8,
    preconditioner = "ilu0",
    restart = defaultRestart,
  } = options;

  // Convert the system matrix to compressed sparse row (CSR) format
  const sparseMatrix =
    systemMatrix instanceof SparseMatrix ? systemMatrix : SparseMatrix.fromDense(systemMatrix);
  const csr = sparseMatrix.toCSR();
  const { rowPointers, columnIndices, values } = csr;
  const n = sparseMatrix.size;

  // z = M⁻¹ r
  const precondition = createGmresPreconditioner(preconditioner, csr, n);

  // y = A x
  const multiply = (x, y) => {
    for (let i = 0; i < n; i++) {
      let sum = 0;
      for (let k = rowPointers[i]; k < rowPointers[i + 1]; k++) sum += values[k] * x[columnIndices[k]];
      y[i] = sum;
    }
  };

  const rhs = Float64Array.from(rightHandSideVector);
  const solutionVector = new Float64Array(initialGuess);
  const rightHandSideNorm = euclideanNorm(rhs) || 1; // An absolute residual for a zero right-hand side
  const m = Math.max(1, Math.min(restart, n));

  // The Krylov basis V (m + 1 vectors), the Hessenberg matrix H stored by columns, the Givens rotations and the
  // right-hand side g of the small least-squares problem
  const basis = Array.from({ length: m + 1 }, () => new Float64Array(n));
  const hessenberg = Array.from({ length: m }, () => new Float64Array(m + 1));
  const cosines = new Float64Array(m);
  const sines = new Float64Array(m);
  const g = new Float64Array(m + 1);
  const preconditioned = new Float64Array(n);
  const work = new Float64Array(n);
  const coefficients = new Float64Array(m);

  let iterations = 0;
  while (true) {
    // r = b − A x, computed from the matrix at the start of each cycle
    multiply(solutionVector, work);
    const residual = basis[0];
    for (let i = 0; i < n; i++) residual[i] = rhs[i] - work[i];
    const beta = euclideanNorm(residual);
    if (beta / rightHandSideNorm < tolerance) return { solutionVector, iterations, converged: true };
    if (iterations >= maxIterations) return { solutionVector, iterations, converged: false };

    for (let i = 0; i < n; i++) residual[i] /= beta;
    g.fill(0);
    g[0] = beta;

    // Arnoldi with modified Gram-Schmidt, A M⁻¹ V_j = V_{j+1} H_j
    let j = 0;
    for (; j < m && iterations < maxIterations; j++) {
      iterations++;
      precondition(basis[j], preconditioned);
      const w = basis[j + 1];
      multiply(preconditioned, w);
      const column = hessenberg[j];
      for (let i = 0; i <= j; i++) {
        const vi = basis[i];
        let h = 0;
        for (let k = 0; k < n; k++) h += w[k] * vi[k];
        column[i] = h;
        for (let k = 0; k < n; k++) w[k] -= h * vi[k];
      }
      const wNorm = euclideanNorm(w);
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
      for (let k = 0; k < n; k++) w[k] /= wNorm;
    }

    // y from the triangular system H y = g, then x += M⁻¹ V y
    for (let i = j - 1; i >= 0; i--) {
      let sum = g[i];
      for (let k = i + 1; k < j; k++) sum -= hessenberg[k][i] * coefficients[k];
      coefficients[i] = hessenberg[i][i] === 0 ? 0 : sum / hessenberg[i][i];
    }
    work.fill(0);
    for (let i = 0; i < j; i++) {
      const vi = basis[i];
      const yi = coefficients[i];
      for (let k = 0; k < n; k++) work[k] += yi * vi[k];
    }
    precondition(work, preconditioned);
    for (let k = 0; k < n; k++) solutionVector[k] += preconditioned[k];
  }
}
