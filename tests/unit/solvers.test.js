/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2027 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

/**
 * Unit tests for the linear solvers and sparse matrices
 *
 * Jacobi solver:
 *  - Success case on a diagonally dominant 2x2 system
 *  - Non-convergence when maxIterations is too small
 *
 * PCG solver:
 *  - A 1D Laplacian (symmetric positive definite) matches LU, within n iterations
 *  - The negative definite form the models assemble (J = −K, +1 on the Dirichlet rows) matches LU
 *  - A zero right-hand side returns zeros without iterating
 *  - Non-convergence when maxIterations is too small; solveLinearSystem then throws NOT_CONVERGED
 *  - Heat conduction with small conductivities reaches the exact solution (the prescribed temperatures do not make
 *    the residual look small), with "pcg" and "gmres" and each of their preconditioners, "jacobi" and the default
 *    method; on threads, bit for bit
 *  - A non-symmetric matrix, a zero diagonal entry and a symmetric indefinite matrix throw UNSUPPORTED_SOLVER
 *
 * PCG preconditioners ("jacobi", "ssor", "ic0"):
 *  - SSOR applies M⁻¹ with M = (D + L) D⁻¹ (D + Lᵀ), checked against the dense product
 *  - IC(0) of a tridiagonal matrix has no dropped fill-in, so it is the exact Cholesky factor: PCG takes one
 *    iteration
 *  - On a 2D Laplacian every preconditioner matches LU, with fewer iterations for SSOR and IC(0) than for Jacobi
 *  - IC(0) on Kershaw's matrix (positive definite, but a pivot turns negative) succeeds with a diagonal shift
 *  - An unknown preconditioner throws INVALID_INPUT
 *
 * GMRES solver (with the "ilu0" and "jacobi" preconditioners):
 *  - A 2D convection-diffusion matrix (non-symmetric) matches LU with both preconditioners, with fewer iterations
 *    for ILU(0), the default; without options it uses the default iteration limit and tolerance
 *  - ILU(0) of a tridiagonal matrix has no dropped fill-in, so it is the exact LU: GMRES takes one iteration
 *  - A symmetric indefinite matrix and the negative definite form the models assemble, which PCG refuses or needs
 *    row signs for, match LU
 *  - GMRES(5) restarts and still matches LU
 *  - A zero right-hand side returns zeros without iterating
 *  - Non-convergence when maxIterations is too small; solveLinearSystem then throws NOT_CONVERGED
 *  - A zero or missing diagonal entry (a saddle point) and a zero ILU(0) pivot throw UNSUPPORTED_SOLVER
 *  - An unknown preconditioner throws INVALID_INPUT
 *
 * Sparse matrix:
 *  - Accumulation with addValue and addLocalMatrix, overwriting with setValue and row clearing with clearRow
 *  - Conversion to dense, CSR and CSC formats (sorted indices, exact zeros dropped)
 *  - Round trip through fromDense
 *  - Assembly into a pattern from fromElementDofs, with entries outside the pattern
 *  - Sparse and dense input give the same solution in the LU and Jacobi solvers
 *
 * Direct solvers ("lusolve" and "frontal"):
 *  - The error does not depend on the size of the coefficients or of the values, from 1e-40 to 1e20
 *  - With "frontal", a line with no fixed value throws SINGULAR_MATRIX at any scale
 *  - With LU, a singular matrix, sparse or dense, throws SINGULAR_MATRIX at any scale
 *
 * WebGPU availability ("jacobi-gpu"):
 *  - No navigator.gpu, no adapter, and a failing adapter request each throw UNSUPPORTED_SOLVER with the reason
 *  - An available adapter passes the check
 *  - solveLinearSystemAsync with "jacobi-gpu" where WebGPU is missing (Node.js) throws UNSUPPORTED_SOLVER
 *    before starting a worker
 *
 * WebGPU Jacobi solver, on a GPU through the "wgblas" package (skipped when Node.js finds no GPU adapter):
 *  - A sparse system matches LU, with a relative residual below the default tolerance of 1e-8
 *  - One engine solves systems of different sizes in turn
 *  - Dense input gives the same solution as the CPU Jacobi solver
 *  - Too few iterations throw NOT_CONVERGED
 *  - The error of a plate does not depend on its conductivity, down to 1e-9 W/(mm·K)
 *  - A heat conduction model solved with solveAsync matches solve() with "lusolve"
 *
 * Run: node tests/unit/solvers.test.js (or npm test)
 */

import { FEAScriptModel } from "../../src/FEAScript.js";
import { jacobiSolver } from "../../src/solvers/jacobiSolver.js";
import { gmresSolver } from "../../src/solvers/gmresSolver.js";
import { pcgSolver } from "../../src/solvers/pcgSolver.js";
import { createPreconditioner } from "../../src/solvers/preconditioners.js";
import { SparseMatrix } from "../../src/linalg/sparseMatrix.js";
import { solveLinearSystem, solveLinearSystemAsync } from "../../src/solvers/linearSystemSolver.js";
import { mathjsLUSolver } from "../../src/solvers/mathjsLUSolver.js";
import { assertWebGPUAvailable } from "../../src/solvers/webgpuAvailability.js";
import { WebGPUComputeEngine } from "../../src/solvers/webgpuJacobiSolver.js";
import { FEAScriptError } from "../../src/utilities/errors.js";
import { basicLog, errorLog } from "../../src/utilities/logging.js";

basicLog("");
basicLog("================================");
basicLog("Unit tests: the linear solvers and sparse matrices");

let passed = 0;
let failed = 0;

function assert(condition, message) {
  if (!condition) {
    errorLog(`FAIL: ${message}`);
    failed++;
  } else {
    basicLog(`PASS: ${message}`);
    passed++;
  }
}

// Jacobi solver
{
  basicLog("");
  basicLog("[Jacobi solver]");

  // Diagonally dominant system with exact solution x = 1, y = 1
  //   10x + 2y = 12      exact solution: x = 1, y = 1
  //    1x + 5y = 6
  basicLog("");
  basicLog("[1] Success case");

  const A = [
    [10, 2],
    [1, 5],
  ];
  const b = [12, 6];
  const x0 = [0, 0];

  const result = jacobiSolver(A, b, x0, {
    maxIterations: 500,
    tolerance: 1e-10,
  });

  assert(result.converged === true, "Method converges");
  assert(result.iterations > 0, "At least one iteration was performed");
  assert(result.iterations <= 500, "Converges within configured iteration limit");

  const tolerance = 1e-6;
  assert(Math.abs(result.solutionVector[0] - 1) < tolerance, `x ~= 1 (got ${result.solutionVector[0]})`);
  assert(Math.abs(result.solutionVector[1] - 1) < tolerance, `y ~= 1 (got ${result.solutionVector[1]})`);

  basicLog("");
  basicLog("[2] Non-convergence case");

  const hardResult = jacobiSolver(A, b, x0, {
    maxIterations: 1,
    tolerance: 1e-20,
  });

  assert(hardResult.converged === false, "Method reports non-convergence with too few iterations");
  assert(hardResult.iterations === 1, "Method reports the configured iteration cap");
  assert(hardResult.solutionVector.length === 2, "Returns a solution vector of expected size");
}

// PCG solver
{
  basicLog("");
  basicLog("[PCG solver]");

  const failureOf = (run) => {
    try {
      run();
      return null;
    } catch (error) {
      return error;
    }
  };
  const largestDifference = (a, b) => Math.max(...Array.from(a, (value, i) => Math.abs(value - b[i])));

  // 1D Laplacian, tridiagonal [-1, 2, -1], with a varying right-hand side
  const n = 40;
  const laplacian = new SparseMatrix(n);
  const b = new Array(n);
  for (let i = 0; i < n; i++) {
    laplacian.setValue(i, i, 2);
    if (i > 0) laplacian.setValue(i, i - 1, -1);
    if (i < n - 1) laplacian.setValue(i, i + 1, -1);
    b[i] = Math.sin(i) + 1;
  }
  const reference = mathjsLUSolver(laplacian, b).solutionVector;

  basicLog("");
  basicLog("[1] Symmetric positive definite system");

  const result = pcgSolver(laplacian, b, new Float64Array(n), { maxIterations: 1000, tolerance: 1e-12 });
  assert(result.converged === true, "Method converges");
  assert(
    result.iterations > 0 && result.iterations <= n,
    `Converges within n = ${n} iterations, as CG does in exact arithmetic (got ${result.iterations})`,
  );
  assert(result.solutionVector instanceof Float64Array, "Solution vector is a Float64Array");
  const difference = largestDifference(result.solutionVector, reference);
  assert(difference < 1e-9, `Matches LU (largest difference ${difference.toExponential(3)})`);

  basicLog("");
  basicLog("[2] Negative definite system with Dirichlet rows, as the models assemble it");

  // −K on the free rows; rows 0 and n − 1 hold a Dirichlet value, decoupled with +1 on the diagonal
  const assembled = new SparseMatrix(n);
  const assembledRhs = b.map((value) => -value);
  for (let i = 0; i < n; i++) laplacian.forEachInRow(i, (j, value) => assembled.setValue(i, j, -value));
  assembled.imposeDirichletValues(
    new Map([
      [0, 3],
      [n - 1, -2],
    ]),
    assembledRhs,
  );
  const assembledReference = mathjsLUSolver(assembled, assembledRhs).solutionVector;
  const assembledResult = pcgSolver(assembled, assembledRhs, new Float64Array(n), {
    maxIterations: 1000,
    tolerance: 1e-12,
  });
  const assembledDifference = largestDifference(assembledResult.solutionVector, assembledReference);
  assert(
    assembledResult.converged === true && assembledDifference < 1e-9,
    `Converges and matches LU (largest difference ${assembledDifference.toExponential(3)})`,
  );
  assert(
    Math.abs(assembledResult.solutionVector[0] - 3) < 1e-12 &&
      Math.abs(assembledResult.solutionVector[n - 1] + 2) < 1e-12,
    "Keeps the Dirichlet values",
  );

  basicLog("");
  basicLog("[3] Zero right-hand side");

  const zeroResult = pcgSolver(laplacian, new Array(n).fill(0), new Float64Array(n), {
    maxIterations: 1000,
    tolerance: 1e-12,
  });
  assert(
    zeroResult.converged === true &&
      zeroResult.iterations === 0 &&
      zeroResult.solutionVector.every((value) => value === 0),
    "Returns zeros without iterating",
  );

  basicLog("");
  basicLog("[4] Non-convergence case");

  // With the Jacobi preconditioner: IC(0), the default, is exact for this tridiagonal matrix and converges at once
  const capped = pcgSolver(laplacian, b, new Float64Array(n), {
    maxIterations: 2,
    tolerance: 1e-12,
    preconditioner: "jacobi",
  });
  assert(
    capped.converged === false && capped.iterations === 2,
    "Reports non-convergence at the iteration cap",
  );
  const notConverged = failureOf(() =>
    solveLinearSystem("pcg", laplacian, b, { maxIterations: 2, preconditioner: "jacobi" }),
  );
  assert(
    notConverged instanceof FEAScriptError &&
      notConverged.code === "NOT_CONVERGED" &&
      notConverged.message.includes("PCG"),
    `solveLinearSystem throws NOT_CONVERGED naming PCG (got ${notConverged?.message})`,
  );
  // The message counts the iterations in good English and says what to try next
  for (const [method, maxIterations, text] of [
    [
      "pcg",
      2,
      "PCG method did not converge after 2 iterations. PCG needs a symmetric positive definite system",
    ],
    ["jacobi", 1, 'Jacobi method did not converge after 1 iteration. Raise maxIterations, or use "pcg"'],
  ]) {
    const message =
      failureOf(() => solveLinearSystem(method, laplacian, b, { maxIterations, preconditioner: "jacobi" }))
        ?.message ?? "";
    assert(message.startsWith(text), `${method}: the message says "${text}" (got ${message})`);
  }
  const solved = solveLinearSystem("pcg", laplacian, b);
  assert(
    solved.converged === true && solved.iterations > 0 && solved.residual < 1e-8,
    `solveLinearSystem reports iterations and a residual below the default tolerance (got ${solved.residual})`,
  );

  basicLog("");
  basicLog("[5] Matrices PCG cannot solve");

  const refused = [
    [
      "A non-symmetric matrix",
      [
        [4, 1],
        [2, 3],
      ],
    ],
    [
      "A zero diagonal entry",
      [
        [0, 1],
        [1, 2],
      ],
    ],
    [
      // The right-hand side lies along the eigenvector of eigenvalue −1, so the first direction has p·Ap < 0
      "A symmetric indefinite matrix with a positive diagonal",
      [
        [1, 2],
        [2, 1],
      ],
      [1, -1],
    ],
  ];
  for (const [name, matrix, rightHandSide = [1, 1]] of refused) {
    const failure = failureOf(() =>
      pcgSolver(matrix, rightHandSide, [0, 0], { maxIterations: 100, tolerance: 1e-10 }),
    );
    assert(
      failure instanceof FEAScriptError &&
        failure.code === "UNSUPPORTED_SOLVER" &&
        failure.message.includes('"lusolve"'),
      `${name} throws UNSUPPORTED_SOLVER, naming "lusolve" (got ${failure?.message})`,
    );
  }
}

// PCG preconditioners
{
  basicLog("");
  basicLog("[PCG preconditioners]");

  const failureOf = (run) => {
    try {
      run();
      return null;
    } catch (error) {
      return error;
    }
  };
  const largestDifference = (a, b) => Math.max(...Array.from(a, (value, i) => Math.abs(value - b[i])));
  const options = { maxIterations: 2000, tolerance: 1e-12 };

  basicLog("");
  basicLog("[1] SSOR against the dense product");

  const small = [
    [4, -1, 0, -2],
    [-1, 5, -2, 0],
    [0, -2, 6, -1],
    [-2, 0, -1, 7],
  ];
  const ssor = createPreconditioner("ssor", SparseMatrix.fromDense(small).toCSR(), 4);
  // M = (D + L) D⁻¹ (D + Lᵀ); then M z must give back r
  const lowerPlusDiagonal = small.map((row, i) => row.map((value, j) => (j <= i ? value : 0)));
  const ssorMatrix = small.map((row, i) =>
    row.map((_, j) => {
      let sum = 0;
      for (let m = 0; m < 4; m++) sum += (lowerPlusDiagonal[i][m] * lowerPlusDiagonal[j][m]) / small[m][m];
      return sum;
    }),
  );
  const r = Float64Array.from([1, -2, 3, 0.5]);
  const z = new Float64Array(4);
  ssor(r, z);
  const back = ssorMatrix.map((row) => row.reduce((sum, value, j) => sum + value * z[j], 0));
  const ssorDifference = largestDifference(back, r);
  assert(ssorDifference < 1e-12, `M z = r (largest difference ${ssorDifference.toExponential(3)})`);

  basicLog("");
  basicLog("[2] IC(0) of a tridiagonal matrix is exact");

  const n1 = 30;
  const tridiagonal = new SparseMatrix(n1);
  for (let i = 0; i < n1; i++) {
    tridiagonal.setValue(i, i, 2 + i / n1);
    if (i > 0) tridiagonal.setValue(i, i - 1, -1);
    if (i < n1 - 1) tridiagonal.setValue(i, i + 1, -1);
  }
  const b1 = Array.from({ length: n1 }, (_, i) => Math.cos(i));
  const exact = pcgSolver(tridiagonal, b1, new Float64Array(n1), { ...options, preconditioner: "ic0" });
  const exactDifference = largestDifference(
    exact.solutionVector,
    mathjsLUSolver(tridiagonal, b1).solutionVector,
  );
  assert(
    exact.converged && exact.iterations === 1 && exactDifference < 1e-10,
    `PCG with IC(0) converges in one iteration and matches LU (got ${
      exact.iterations
    }, difference ${exactDifference.toExponential(3)})`,
  );

  basicLog("");
  basicLog("[3] 2D Laplacian");

  // 5-point Laplacian on a 20 × 20 grid of unknowns
  const side = 20;
  const n2 = side * side;
  const laplacian2D = new SparseMatrix(n2);
  for (let row = 0; row < side; row++) {
    for (let column = 0; column < side; column++) {
      const i = row * side + column;
      laplacian2D.setValue(i, i, 4);
      if (column > 0) laplacian2D.setValue(i, i - 1, -1);
      if (column < side - 1) laplacian2D.setValue(i, i + 1, -1);
      if (row > 0) laplacian2D.setValue(i, i - side, -1);
      if (row < side - 1) laplacian2D.setValue(i, i + side, -1);
    }
  }
  const b2 = Array.from({ length: n2 }, (_, i) => 1 + Math.sin(i));
  const reference2D = mathjsLUSolver(laplacian2D, b2).solutionVector;
  const iterations = {};
  for (const preconditioner of ["jacobi", "ssor", "ic0"]) {
    const result = pcgSolver(laplacian2D, b2, new Float64Array(n2), { ...options, preconditioner });
    const difference = largestDifference(result.solutionVector, reference2D);
    iterations[preconditioner] = result.iterations;
    assert(
      result.converged && difference < 1e-9,
      `${preconditioner}: matches LU in ${
        result.iterations
      } iterations (largest difference ${difference.toExponential(3)})`,
    );
  }
  assert(
    iterations.ssor < iterations.jacobi && iterations.ic0 < iterations.jacobi,
    `SSOR and IC(0) need fewer iterations than Jacobi (${iterations.ssor} and ${iterations.ic0} against ${iterations.jacobi})`,
  );

  basicLog("");
  basicLog("[4] IC(0) with a diagonal shift");

  // Kershaw's matrix: positive definite (eigenvalues 3 ± 2√2), but the fourth IC(0) pivot is −5
  const kershaw = [
    [3, -2, 0, 2],
    [-2, 3, -2, 0],
    [0, -2, 3, -2],
    [2, 0, -2, 3],
  ];
  const b3 = [1, 2, 3, 4];
  const shifted = pcgSolver(kershaw, b3, new Float64Array(4), { ...options, preconditioner: "ic0" });
  const shiftedDifference = largestDifference(
    shifted.solutionVector,
    mathjsLUSolver(kershaw, b3).solutionVector,
  );
  assert(
    shifted.converged && shiftedDifference < 1e-9,
    `Converges and matches LU (largest difference ${shiftedDifference.toExponential(3)})`,
  );

  basicLog("");
  basicLog("[5] Unknown preconditioner");

  const unknown = failureOf(() =>
    pcgSolver(kershaw, b3, new Float64Array(4), { ...options, preconditioner: "ilu0" }),
  );
  assert(
    unknown instanceof FEAScriptError && unknown.code === "INVALID_INPUT" && unknown.message.includes("ic0"),
    `"ilu0" throws INVALID_INPUT listing the preconditioners (got ${unknown?.message})`,
  );
}

// GMRES solver
{
  basicLog("");
  basicLog("[GMRES solver]");

  const failureOf = (run) => {
    try {
      run();
      return null;
    } catch (error) {
      return error;
    }
  };
  const largestDifference = (a, b) => Math.max(...Array.from(a, (value, i) => Math.abs(value - b[i])));
  const options = { maxIterations: 2000, tolerance: 1e-12 };

  // Convection-diffusion −Δu + c·∇u on a 20 × 20 grid of unknowns with central differences: a non-symmetric
  // matrix. With a cell Péclet number c h of 2 the downwind entry is zero and the upwind entry −2
  const side = 20;
  const n = side * side;
  const peclet = 2; // The x-neighbor entries are −1 ∓ Pe / 2
  const convectionDiffusion = new SparseMatrix(n);
  for (let row = 0; row < side; row++) {
    for (let column = 0; column < side; column++) {
      const i = row * side + column;
      convectionDiffusion.setValue(i, i, 4);
      if (column > 0) convectionDiffusion.setValue(i, i - 1, -1 - peclet / 2);
      if (column < side - 1) convectionDiffusion.setValue(i, i + 1, -1 + peclet / 2);
      if (row > 0) convectionDiffusion.setValue(i, i - side, -1);
      if (row < side - 1) convectionDiffusion.setValue(i, i + side, -1);
    }
  }
  const b = Array.from({ length: n }, (_, i) => 1 + Math.sin(i));
  const reference = mathjsLUSolver(convectionDiffusion, b).solutionVector;

  basicLog("");
  basicLog("[1] Non-symmetric system");

  const iterations = {};
  for (const preconditioner of ["ilu0", "jacobi"]) {
    const result = gmresSolver(convectionDiffusion, b, new Float64Array(n), { ...options, preconditioner });
    const difference = largestDifference(result.solutionVector, reference);
    iterations[preconditioner] = result.iterations;
    assert(
      result.converged && result.solutionVector instanceof Float64Array && difference < 1e-9,
      `${preconditioner}: matches LU in ${
        result.iterations
      } iterations (largest difference ${difference.toExponential(3)})`,
    );
  }
  assert(
    iterations.ilu0 < iterations.jacobi,
    `ILU(0) needs fewer iterations than Jacobi (${iterations.ilu0} against ${iterations.jacobi})`,
  );
  const byDefault = gmresSolver(convectionDiffusion, b, new Float64Array(n), options);
  assert(byDefault.iterations === iterations.ilu0, "ILU(0) is the default preconditioner");
  const noOptions = gmresSolver(convectionDiffusion, b, new Float64Array(n));
  assert(
    noOptions.converged &&
      noOptions.iterations > 0 &&
      largestDifference(noOptions.solutionVector, reference) < 1e-6,
    `Without options it uses the default iteration limit and tolerance (converged in ${noOptions.iterations} iterations)`,
  );

  basicLog("");
  basicLog("[2] ILU(0) of a tridiagonal matrix is exact");

  // A tridiagonal matrix has no fill-in in its LU factors, so ILU(0) is the exact LU: one iteration
  const m = 30;
  const tridiagonal = new SparseMatrix(m);
  for (let i = 0; i < m; i++) {
    tridiagonal.setValue(i, i, 3);
    if (i > 0) tridiagonal.setValue(i, i - 1, -2);
    if (i < m - 1) tridiagonal.setValue(i, i + 1, 0.5);
  }
  const bm = Array.from({ length: m }, (_, i) => Math.cos(i));
  const exact = gmresSolver(tridiagonal, bm, new Float64Array(m), options);
  const exactDifference = largestDifference(
    exact.solutionVector,
    mathjsLUSolver(tridiagonal, bm).solutionVector,
  );
  assert(
    exact.converged && exact.iterations === 1 && exactDifference < 1e-12,
    `Converges in one iteration and matches LU (got ${
      exact.iterations
    }, largest difference ${exactDifference.toExponential(3)})`,
  );

  basicLog("");
  basicLog("[3] Systems PCG refuses");

  const indefinite = gmresSolver(
    [
      [1, 2],
      [2, 1],
    ],
    [1, -1],
    [0, 0],
    options,
  );
  assert(
    indefinite.converged && largestDifference(indefinite.solutionVector, [-1, 1]) < 1e-12,
    `A symmetric indefinite matrix: solution [-1, 1] (got [${Array.from(indefinite.solutionVector)}])`,
  );

  // −A on the free rows, as the models assemble it, with Dirichlet rows of +1: rows of both signs
  const assembled = new SparseMatrix(n);
  const assembledRhs = b.map((value) => -value);
  for (let i = 0; i < n; i++)
    convectionDiffusion.forEachInRow(i, (j, value) => assembled.setValue(i, j, -value));
  assembled.imposeDirichletValues(
    new Map([
      [0, 3],
      [n - 1, -2],
    ]),
    assembledRhs,
  );
  const assembledResult = gmresSolver(assembled, assembledRhs, new Float64Array(n), options);
  const assembledDifference = largestDifference(
    assembledResult.solutionVector,
    mathjsLUSolver(assembled, assembledRhs).solutionVector,
  );
  assert(
    assembledResult.converged && assembledDifference < 1e-9,
    `Negative definite rows with Dirichlet rows: matches LU (largest difference ${assembledDifference.toExponential(
      3,
    )})`,
  );

  basicLog("");
  basicLog("[4] Restarts");

  const restarted = gmresSolver(convectionDiffusion, b, new Float64Array(n), {
    ...options,
    preconditioner: "jacobi",
    restart: 5,
  });
  const restartedDifference = largestDifference(restarted.solutionVector, reference);
  assert(
    restarted.converged && restarted.iterations > 5 && restartedDifference < 1e-9,
    `GMRES(5) restarts and matches LU in ${
      restarted.iterations
    } iterations (largest difference ${restartedDifference.toExponential(3)})`,
  );

  basicLog("");
  basicLog("[5] Zero right-hand side");

  const zeroResult = gmresSolver(convectionDiffusion, new Array(n).fill(0), new Float64Array(n), options);
  assert(
    zeroResult.converged === true &&
      zeroResult.iterations === 0 &&
      zeroResult.solutionVector.every((value) => value === 0),
    "Returns zeros without iterating",
  );

  basicLog("");
  basicLog("[6] Non-convergence case");

  const capped = gmresSolver(convectionDiffusion, b, new Float64Array(n), {
    ...options,
    preconditioner: "jacobi",
    maxIterations: 2,
  });
  assert(
    capped.converged === false && capped.iterations === 2,
    "Reports non-convergence at the iteration cap",
  );
  const notConverged = failureOf(() =>
    solveLinearSystem("gmres", convectionDiffusion, b, { maxIterations: 2, preconditioner: "jacobi" }),
  );
  assert(
    notConverged instanceof FEAScriptError &&
      notConverged.code === "NOT_CONVERGED" &&
      notConverged.message.includes("GMRES"),
    `solveLinearSystem throws NOT_CONVERGED naming GMRES (got ${notConverged?.message})`,
  );
  const solved = solveLinearSystem("gmres", convectionDiffusion, b);
  assert(
    solved.converged === true && solved.iterations > 0 && solved.residual < 1e-8,
    `solveLinearSystem reports iterations and a residual below the default tolerance (got ${solved.residual})`,
  );

  basicLog("");
  basicLog("[7] Matrices the preconditioners cannot handle");

  // A saddle-point matrix [[A, Bᵀ], [B, 0]] with the zero block not stored, as in creeping flow
  const saddlePoint = new SparseMatrix(3);
  saddlePoint.setValue(0, 0, 2);
  saddlePoint.setValue(1, 1, 2);
  saddlePoint.setValue(0, 2, 1);
  saddlePoint.setValue(1, 2, -1);
  saddlePoint.setValue(2, 0, 1);
  saddlePoint.setValue(2, 1, -1);
  const refused = [
    [
      "A zero diagonal entry",
      [
        [0, 1],
        [1, 2],
      ],
    ],
    ["A diagonal entry that is not stored (saddle point)", saddlePoint],
  ];
  for (const [name, matrix] of refused) {
    for (const preconditioner of ["ilu0", "jacobi"]) {
      const size = matrix instanceof SparseMatrix ? matrix.size : matrix.length;
      const failure = failureOf(() =>
        gmresSolver(matrix, new Array(size).fill(1), new Float64Array(size), { ...options, preconditioner }),
      );
      assert(
        failure instanceof FEAScriptError &&
          failure.code === "UNSUPPORTED_SOLVER" &&
          failure.message.includes('"lusolve"'),
        `${name}, ${preconditioner}: throws UNSUPPORTED_SOLVER, naming "lusolve" (got ${failure?.message})`,
      );
    }
  }

  // Non-zero diagonal, but elimination produces a zero pivot: [[1, 1], [1, 1]] gives U[1][1] = 0
  const zeroPivot = failureOf(() =>
    gmresSolver(
      [
        [1, 1],
        [1, 1],
      ],
      [1, 1],
      [0, 0],
      { ...options, preconditioner: "ilu0" },
    ),
  );
  assert(
    zeroPivot instanceof FEAScriptError &&
      zeroPivot.code === "UNSUPPORTED_SOLVER" &&
      zeroPivot.message.includes("pivot"),
    `A zero ILU(0) pivot throws UNSUPPORTED_SOLVER (got ${zeroPivot?.message})`,
  );

  basicLog("");
  basicLog("[8] Unknown preconditioner");

  const unknown = failureOf(() =>
    gmresSolver(convectionDiffusion, b, new Float64Array(n), { ...options, preconditioner: "ic0" }),
  );
  assert(
    unknown instanceof FEAScriptError && unknown.code === "INVALID_INPUT" && unknown.message.includes("ilu0"),
    `"ic0" throws INVALID_INPUT listing the preconditioners (got ${unknown?.message})`,
  );
}

// Sparse matrix
{
  basicLog("");
  basicLog("[Sparse matrix]");

  const sameArray = (a, b) => a.length === b.length && Array.from(a).every((value, i) => value === b[i]);

  basicLog("");
  basicLog("[1] Entry access");

  const matrix = new SparseMatrix(3);
  matrix.addValue(0, 0, 4);
  matrix.addValue(0, 0, 6);
  matrix.addValue(0, 2, 1);
  matrix.addValue(1, 1, 5);
  matrix.addValue(2, 1, 2);
  matrix.setValue(2, 2, 8);

  assert(matrix.getValue(0, 0) === 10, "addValue accumulates into the same entry");
  assert(matrix.getValue(1, 0) === 0, "Entries that are not stored read as zero");
  assert(matrix.getValue(2, 2) === 8, "setValue stores the value");

  matrix.addValue(1, 2, 3);
  matrix.addValue(1, 2, -3); // Stored, but exactly zero
  matrix.clearRow(1);
  matrix.setValue(1, 1, 1);
  assert(
    matrix.rowNonZeros(1) === 1 && matrix.getValue(1, 1) === 1,
    "clearRow removes every entry of the row",
  );

  basicLog("");
  basicLog("[2] Local (element) matrix assembly");

  // Two 2-node elements sharing global node 1: [0, 1] and [1, 2]
  const assembledMatrix = new SparseMatrix(3);
  const elementMatrix = Float64Array.from([1, -1, -1, 1]);
  assembledMatrix.addLocalMatrix([0, 1], elementMatrix);
  assembledMatrix.addLocalMatrix([1, 2], elementMatrix);
  const expectedAssembled = [
    [1, -1, 0],
    [-1, 2, -1],
    [0, -1, 1],
  ];
  assert(
    assembledMatrix.toDense().every((row, i) => sameArray(row, expectedAssembled[i])),
    "addLocalMatrix accumulates element contributions at shared nodes",
  );

  const zeroBlockMatrix = new SparseMatrix(2);
  zeroBlockMatrix.addLocalMatrix([0, 1], Float64Array.from([5, 0, 0, 7]));
  assert(
    zeroBlockMatrix.rowNonZeros(0) === 1 && zeroBlockMatrix.rowNonZeros(1) === 1,
    "addLocalMatrix skips zero entries of the local matrix",
  );

  // The same elements, assembled into the pattern computed from the element connectivity
  const elementNodes = [
    [0, 1],
    [1, 2],
  ];
  const patternMatrix = SparseMatrix.fromElementDofs(3, 2, (elementIndex) => elementNodes[elementIndex]);
  assert(
    sameArray(patternMatrix.rowPointers, [0, 2, 5, 7]) &&
      sameArray(patternMatrix.columnIndices, [0, 1, 0, 1, 2, 1, 2]),
    "fromElementDofs computes the CSR pattern of the element connectivity, with sorted columns",
  );
  patternMatrix.addLocalMatrix([0, 1], elementMatrix);
  patternMatrix.addLocalMatrix([1, 2], elementMatrix);
  assert(
    patternMatrix.toDense().every((row, i) => sameArray(row, expectedAssembled[i])),
    "addLocalMatrix accumulates into the pattern",
  );
  patternMatrix.addValue(0, 2, 5); // Outside the pattern
  patternMatrix.clearRow(1);
  patternMatrix.setValue(1, 1, 1);
  const patternCSR = patternMatrix.toCSR();
  assert(
    patternMatrix.getValue(0, 2) === 5 &&
      sameArray(patternCSR.rowPointers, [0, 3, 4, 6]) &&
      sameArray(patternCSR.columnIndices, [0, 1, 2, 1, 1, 2]) &&
      sameArray(patternCSR.values, [1, -1, 5, 1, -1, 1]),
    "Entries outside the pattern are kept and merged in column order; clearRow empties a pattern row",
  );

  basicLog("");
  basicLog("[3] Format conversion");

  const dense = [
    [10, 0, 1],
    [0, 1, 0],
    [0, 2, 8],
  ];
  assert(
    matrix.toDense().every((row, i) => sameArray(row, dense[i])),
    "toDense returns the expected dense matrix",
  );

  matrix.addValue(0, 1, 0); // Explicit zero, must not appear in the compressed formats
  const csr = matrix.toCSR();
  assert(sameArray(csr.rowPointers, [0, 2, 3, 5]), "CSR row pointers");
  assert(sameArray(csr.columnIndices, [0, 2, 1, 1, 2]), "CSR column indices are sorted, zeros dropped");
  assert(sameArray(csr.values, [10, 1, 1, 2, 8]), "CSR values");

  const csc = matrix.toCSC();
  assert(sameArray(csc.ptr, [0, 1, 3, 5]), "CSC column pointers");
  assert(sameArray(csc.index, [0, 1, 2, 0, 2]), "CSC row indices are sorted, zeros dropped");
  assert(sameArray(csc.values, [10, 1, 2, 1, 8]), "CSC values");
  assert(sameArray(csc.size, [3, 3]), "CSC size");

  const roundTrip = SparseMatrix.fromDense(dense);
  assert(
    roundTrip.toDense().every((row, i) => sameArray(row, dense[i])),
    "fromDense followed by toDense returns the original matrix",
  );

  basicLog("");
  basicLog("[4] Solvers accept sparse and dense input");

  // Diagonally dominant system with exact solution x = [1, 2, 3]
  const systemDense = [
    [10, -1, 2],
    [-1, 11, -1],
    [2, -1, 10],
  ];
  const rightHandSide = [14, 18, 30];
  const systemSparse = SparseMatrix.fromDense(systemDense);

  const luSparse = mathjsLUSolver(systemSparse, rightHandSide, { matrixType: "sparse" }).solutionVector;
  const luDense = mathjsLUSolver(systemDense, rightHandSide, { matrixType: "sparse" }).solutionVector;
  assert(
    luSparse.every((value, i) => Math.abs(value - (i + 1)) < 1e-12),
    `LU solver with sparse input (got ${luSparse})`,
  );
  assert(sameArray(luSparse, luDense), "LU solver gives identical results for sparse and dense input");

  const jacobiOptions = { maxIterations: 500, tolerance: 1e-12 };
  const jacobiSparse = jacobiSolver(systemSparse, rightHandSide, [0, 0, 0], jacobiOptions);
  const jacobiDense = jacobiSolver(systemDense, rightHandSide, [0, 0, 0], jacobiOptions);
  assert(
    jacobiSparse.converged &&
      jacobiSparse.solutionVector.every((value, i) => Math.abs(value - (i + 1)) < 1e-10),
    `Jacobi solver with sparse input (got ${jacobiSparse.solutionVector})`,
  );
  assert(
    sameArray(jacobiSparse.solutionVector, jacobiDense.solutionVector),
    "Jacobi solver gives identical results for sparse and dense input",
  );
}

// WebGPU availability
{
  basicLog("");
  basicLog("[WebGPU availability]");

  // Replaces globalThis.navigator for one check (Node.js 21 and later define it, older versions do not)
  const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const withNavigator = async (navigatorValue, check) => {
    Object.defineProperty(globalThis, "navigator", {
      value: navigatorValue,
      configurable: true,
      writable: true,
    });
    try {
      return await check().then(
        () => null,
        (failure) => failure,
      );
    } finally {
      if (originalNavigator) Object.defineProperty(globalThis, "navigator", originalNavigator);
      else delete globalThis.navigator;
    }
  };
  const isUnsupported = (failure, text) =>
    failure instanceof FEAScriptError &&
    failure.code === "UNSUPPORTED_SOLVER" &&
    failure.message.includes(text);

  const noGpu = await withNavigator({}, () => assertWebGPUAvailable());
  assert(isUnsupported(noGpu, "navigator.gpu is undefined"), "No navigator.gpu throws UNSUPPORTED_SOLVER");

  const noAdapter = await withNavigator({ gpu: { requestAdapter: async () => null } }, () =>
    assertWebGPUAvailable(),
  );
  assert(isUnsupported(noAdapter, "no GPU adapter"), "No adapter throws UNSUPPORTED_SOLVER");

  const failedRequest = await withNavigator(
    {
      gpu: {
        requestAdapter: async () => {
          throw new Error("adapter request failed");
        },
      },
    },
    () => assertWebGPUAvailable(),
  );
  assert(
    isUnsupported(failedRequest, "no GPU adapter"),
    "A failing adapter request throws UNSUPPORTED_SOLVER",
  );

  const available = await withNavigator({ gpu: { requestAdapter: async () => ({}) } }, () =>
    assertWebGPUAvailable(),
  );
  assert(available === null, "An available adapter passes the check");

  const inWorker = await withNavigator({}, () => assertWebGPUAvailable("a web worker of this browser"));
  assert(isUnsupported(inWorker, "a web worker of this browser"), "The message says where the check ran");

  // In Node.js there is no WebGPU: the solve must stop with the reason, not fail on new Worker()
  const nodeSolve = await withNavigator({}, () =>
    solveLinearSystemAsync("jacobi-gpu", [[2]], [2], { maxIterations: 10, tolerance: 1e-4 }),
  );
  assert(
    isUnsupported(nodeSolve, "navigator.gpu is undefined"),
    `solveLinearSystemAsync with "jacobi-gpu" and no WebGPU throws UNSUPPORTED_SOLVER (got ${nodeSolve?.message})`,
  );
}

// WebGPU Jacobi solver
{
  basicLog("");
  basicLog("[WebGPU Jacobi solver]");

  // The vendored browser modules of wgblas cannot link shaders in Node.js, so the engine uses the "wgblas" package,
  // which reaches the GPU through Dawn (its "webgpu" dependency)
  let engine = null;
  try {
    engine = new WebGPUComputeEngine(await import("wgblas"));
    await engine.initialize();
  } catch (error) {
    basicLog(`SKIP: no GPU through wgblas in this environment (${error.message})`);
    engine = null;
  }

  if (engine) {
    const failureOf = (promise) =>
      promise.then(
        () => null,
        (failure) => failure,
      );
    const maxDifference = (a, b) => Math.max(...Array.from(a, (value, i) => Math.abs(value - b[i])));

    // A tridiagonal system with diagonal 3 and off-diagonals -1: Jacobi converges at a rate of about 2/3
    const tridiagonal = (n) => {
      const matrix = new SparseMatrix(n);
      for (let i = 0; i < n; i++) {
        matrix.setValue(i, i, 3);
        if (i > 0) matrix.setValue(i, i - 1, -1);
        if (i < n - 1) matrix.setValue(i, i + 1, -1);
      }
      return matrix;
    };

    try {
      for (const n of [200, 7]) {
        const matrix = tridiagonal(n);
        const rightHandSideVector = Array.from({ length: n }, (_, i) => Math.sin(i + 1));
        const result = await solveLinearSystemAsync("jacobi-gpu", matrix, rightHandSideVector, {
          computeEngine: engine,
        });
        const reference = mathjsLUSolver(matrix, rightHandSideVector, {
          matrixType: "sparse",
        }).solutionVector;
        const difference = maxDifference(result.solutionVector, reference);
        assert(
          result.converged && result.residual < 1e-8 && difference < 1e-8,
          `GPU Jacobi on a ${n}x${n} sparse system matches LU (residual ${result.residual}, max difference ${difference})`,
        );
      }

      // The diagonally dominant system of [4] above, with exact solution x = [1, 2, 3]
      const systemDense = [
        [10, -1, 2],
        [-1, 11, -1],
        [2, -1, 10],
      ];
      const rightHandSide = [14, 18, 30];
      const dense = await solveLinearSystemAsync("jacobi-gpu", systemDense, rightHandSide, {
        computeEngine: engine,
      });
      const cpu = jacobiSolver(systemDense, rightHandSide, [0, 0, 0], {
        maxIterations: 10000,
        tolerance: 1e-8,
      });
      assert(
        maxDifference(dense.solutionVector, cpu.solutionVector) < 1e-8,
        `GPU Jacobi with dense input matches the CPU Jacobi solver (got ${dense.solutionVector})`,
      );

      // A plate with T = 600 − 0.3 x, in mm: small coefficients make the plain residual look small
      for (const thermalConductivity of [50, 2.6e-5, 1e-9]) {
        const model = new FEAScriptModel();
        model.setModelConfig("heatConduction", {
          coefficientFunctions: { thermalConductivity },
          solver: { method: "jacobi-gpu" },
        });
        model.setGeometry({ rectangle: [1000, 1000] });
        model.setMeshConfig({ elementOrder: "linear", divisions: [8, 8] });
        model.addBoundaryCondition("left", { type: "constantTemperature", temperature: 600 });
        model.addBoundaryCondition("right", { type: "constantTemperature", temperature: 300 });
        const plate = await model.solveAsync({ computeEngine: engine });
        const largestError = Math.max(
          ...plate.mesh.nodes.x.map((x, i) => Math.abs(plate.solutionVector[i] - (600 - 0.3 * x))),
        );
        assert(
          plate.info.method === "jacobi-gpu" && largestError < 1e-3,
          `GPU Jacobi with k = ${thermalConductivity}: largest error ${largestError.toExponential(1)} K in ${
            plate.info.iterations
          } iterations`,
        );
      }

      const tooFewIterations = await failureOf(
        solveLinearSystemAsync("jacobi-gpu", tridiagonal(50), new Array(50).fill(1), {
          computeEngine: engine,
          maxIterations: 3,
        }),
      );
      assert(
        tooFewIterations?.code === "NOT_CONVERGED",
        `Too few iterations throw NOT_CONVERGED (got ${tooFewIterations?.message})`,
      );

      // A heat conduction model, as in the browser test (tests/umd/umd.test.html)
      const createModel = (solverMethod) => {
        const model = new FEAScriptModel();
        model.setModelConfig("heatConduction", { solver: { method: solverMethod } });
        model.setGeometry({ line: 0.15 });
        model.setMeshConfig({ elementOrder: "linear", divisions: 4 });
        model.addBoundaryCondition("left", { type: "constantTemperature", temperature: 25 });
        model.addBoundaryCondition("right", { type: "constantTemperature", temperature: 5 });
        return model;
      };
      const reference = createModel("lusolve").solve().solutionVector;
      const gpuResult = await createModel("jacobi-gpu").solveAsync({
        computeEngine: engine,
        maxIterations: 2000,
      });
      const modelDifference = maxDifference(gpuResult.solutionVector, reference);
      assert(
        modelDifference < 1e-6 && gpuResult.info.residual < 1e-8,
        `Heat conduction with solveAsync matches "lusolve" (max difference ${modelDifference}, residual ${gpuResult.info.residual})`,
      );
    } finally {
      await engine.destroy();
    }
  }
}

{
  basicLog("");
  basicLog("Direct solvers with small coefficients and small values");
  // u'' = 2 with u = 0 at both ends has the solution x² − x, exact at the nodes; every equation but those of the ends
  // is scaled by the coefficient. With no source and u = value at the right end, the solution is value · x
  const solveLine = (method, coefficient, source, value) => {
    const model = new FEAScriptModel();
    model.setModelConfig("generalFormPDE", {
      solver: { method },
      coefficientFunctions: { A: coefficient, B: 0, C: 0, D: source },
    });
    model.setGeometry({ line: 1 });
    model.setMeshConfig({ elementOrder: "quadratic", divisions: 20 });
    model.addBoundaryCondition("left", { type: "constantValue", value: 0 });
    model.addBoundaryCondition("right", { type: "constantValue", value });
    try {
      const { solutionVector, mesh } = model.solve();
      return Array.from(mesh.nodes.x, (x, i) => [x, solutionVector[i]]);
    } catch (error) {
      errorLog(error.message);
      return [[0, NaN]];
    }
  };
  for (const method of ["lusolve", "frontal"]) {
    for (const scale of [1, 1e-14, 1e-16, 1e-20, 1e-40, 1e20]) {
      const coefficientError = Math.max(
        ...solveLine(method, scale, 2 * scale, 0).map(([x, u]) => Math.abs(u - (x * x - x))),
      );
      const valueError = Math.max(...solveLine(method, 1, 0, scale).map(([x, u]) => Math.abs(u / scale - x)));
      assert(
        coefficientError < 1e-12 && valueError < 1e-12,
        `${method}, scale ${scale}: largest error ${coefficientError.toExponential(
          1,
        )} (coefficients), ${valueError.toExponential(1)} (values)`,
      );

      // With no fixed value the system is singular. LU may miss it, as its limit is close to rounding
      if (method === "lusolve") continue;
      let failure = null;
      try {
        const model = new FEAScriptModel();
        model.setModelConfig("generalFormPDE", {
          solver: { method },
          coefficientFunctions: { A: (x) => scale * (1 + x), B: 0, C: 0, D: scale },
        });
        model.setGeometry({ line: 1 });
        model.setMeshConfig({ elementOrder: "quadratic", divisions: 20 });
        model.addBoundaryCondition("left", { type: "zeroGradient" });
        model.addBoundaryCondition("right", { type: "zeroGradient" });
        model.solve();
      } catch (error) {
        failure = error;
      }
      assert(
        failure?.code === "SINGULAR_MATRIX",
        `${method}, scale ${scale}: no fixed value throws SINGULAR_MATRIX`,
      );
    }
  }

  // A singular matrix is found at any scale: rows that sum to zero, but for rounding
  const singular = [
    [0.3, -0.1, -0.2],
    [-0.1, 0.8, -0.7],
    [-0.2, -0.7, 0.9],
  ];
  for (const scale of [1, 1e-20, 1e20]) {
    for (const matrixType of ["sparse", "dense"]) {
      const matrix =
        matrixType === "dense"
          ? [
              [scale, 2 * scale],
              [2 * scale, 4 * scale],
            ]
          : singular.map((row) => row.map((value) => value * scale));
      let failure = null;
      try {
        mathjsLUSolver(
          matrix,
          matrix.map(() => scale),
          { matrixType },
        );
      } catch (error) {
        failure = error;
      }
      assert(
        failure?.code === "SINGULAR_MATRIX",
        `Singular ${matrixType} matrix of scale ${scale} throws SINGULAR_MATRIX`,
      );
    }
  }
}

{
  basicLog("");
  basicLog("Iterative solvers with small coefficients");
  // A plate with T = 600 − 0.3 x, in mm. The error must not depend on the conductivity
  const length = 1000;
  for (const thermalConductivity of [50, 0.026, 2.6e-5, 1e-9]) {
    for (const [method, preconditioner] of [
      [],
      ["pcg", "ic0"],
      ["pcg", "ssor"],
      ["pcg", "jacobi"],
      ["gmres", "ilu0"],
      ["gmres", "jacobi"],
      ["jacobi"],
    ]) {
      const model = new FEAScriptModel();
      model.setModelConfig("heatConduction", {
        coefficientFunctions: { thermalConductivity },
        ...(method && { solver: { method, ...(preconditioner && { preconditioner }) } }),
      });
      model.setGeometry({ rectangle: [length, length] });
      model.setMeshConfig({
        elementOrder: method === "jacobi" ? "linear" : "quadratic",
        divisions: [12, 12],
      });
      model.addBoundaryCondition("left", { type: "constantTemperature", temperature: 600 });
      model.addBoundaryCondition("right", { type: "constantTemperature", temperature: 300 });
      const result = model.solve();
      const largestError = Math.max(
        ...result.mesh.nodes.x.map((x, i) => Math.abs(result.solutionVector[i] - (600 - (300 * x) / length))),
      );
      assert(
        result.info.method === (method ?? "pcg") && result.info.residual < 1e-8 && largestError < 1e-3,
        `k = ${thermalConductivity}, ${[method ?? "default", preconditioner].join(
          " ",
        )}: largest error ${largestError.toExponential(1)} K`,
      );
      if (method === "jacobi" || preconditioner === "jacobi") {
        const threaded = (await model.solveAsync({ threads: 2 })).solutionVector;
        assert(
          threaded.every((value, i) => value === result.solutionVector[i]),
          `k = ${thermalConductivity}, ${method}: two threads give the same solution bit for bit`,
        );
      }
    }
  }
}

basicLog("");
if (failed > 0) {
  errorLog(`${passed} passed, ${failed} failed.`);
} else {
  basicLog(`${passed} passed, ${failed} failed.`);
}
basicLog("================================");
if (failed > 0) process.exit(1);
