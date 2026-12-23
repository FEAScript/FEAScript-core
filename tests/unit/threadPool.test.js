/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2026 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

/**
 * Unit tests for one solve on several threads (the thread pool, #139)
 *
 * Threaded PCG with the Jacobi preconditioner, on the system of a heat conduction model (about 29,000 unknowns, 8
 * blocks of rows):
 *  - 1, 2 and 4 threads give the solution of pcgSolver on one thread, bit for bit, in the same iterations
 *  - The relative residual is below the tolerance
 *  - A system smaller than one block per thread gives the same result bit for bit
 *  - Solves one after another and at the same time reuse the pool; a stopped pool starts again
 * Threaded Jacobi and GMRES (with the Jacobi preconditioner):
 *  - On the same system, capped at a few hundred iterations (several GMRES restarts), 2 and 4 threads give the
 *    iterate of one thread bit for bit
 *  - A non-symmetric convection-diffusion system (about 20,000 unknowns) converges with GMRES on 4 threads, bit for
 *    bit as on one thread; a diagonally dominant system converges with Jacobi on 4 threads
 *  - solveLinearSystemAsync takes "jacobi" and "gmres" with threads
 * Fallback to one thread:
 *  - The "ssor" and "ic0" preconditioners of PCG and "ilu0" of GMRES, threads: 1, and no SharedArrayBuffer each
 *    run on one thread
 * Errors:
 *  - A symmetric indefinite matrix throws UNSUPPORTED_SOLVER from the threads
 *  - Ten solves in a row of 3,000 iterations each on 3 threads give the same bits every time: a worker woken
 *    before the next operation once ran the last one again, counted twice at the barrier, and let the leader go
 *    on while another worker was still working (about one solve in eight was wrong)
 *  - An operation that throws in the workers, an unknown routine and a pool stopped during a solve each throw
 *    INTERNAL_ERROR instead of hanging, and the next solve works
 *  - Too few iterations give converged: false; solveLinearSystemAsync then throws NOT_CONVERGED
 *
 * Run: node tests/unit/threadPool.test.js (or npm test)
 */

import { FEAScriptModel } from "../../src/FEAScript.js";
import { prepareMesh } from "../../src/mesh/meshUtils.js";
import { assembleHeatConductionMat } from "../../src/physics/heatConduction.js";
import { pcgSolver, pcgSolverThreaded } from "../../src/solvers/pcgSolver.js";
import { jacobiSolver, jacobiSolverThreaded } from "../../src/solvers/jacobiSolver.js";
import { gmresSolver, gmresSolverThreaded } from "../../src/solvers/gmresSolver.js";
import { SparseMatrix } from "../../src/linalg/sparseMatrix.js";
import { relativeResidual, solveLinearSystemAsync } from "../../src/solvers/linearSystemSolver.js";
import { FEAScriptError } from "../../src/utilities/errors.js";
import { runOnThreads, terminateThreadPool } from "../../src/workers/threadPool.js";
import { basicLog, errorLog, logSystem } from "../../src/utilities/logging.js";

basicLog("");
basicLog("================================");
basicLog("Unit tests: one solve on several threads");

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

// A hang must fail the test, not hold the machine: stop after 10 minutes (the file takes about one)
setTimeout(() => {
  errorLog("FAIL: the thread pool tests did not finish within 10 minutes");
  process.exit(1);
}, 600000).unref();

const sameBits = (first, second) =>
  first.length === second.length && first.every((value, i) => Object.is(value, second[i]));

async function throwsCode(run, code) {
  try {
    await run();
    return false;
  } catch (error) {
    return error instanceof FEAScriptError && error.code === code;
  }
}

// The assembled system of a heat conduction model: the negative definite form, with +1 on the Dirichlet rows
function heatConductionSystem(nx, ny) {
  logSystem("none");
  const model = new FEAScriptModel();
  model.setModelConfig("heatConduction");
  model.setGeometry({ rectangle: [4, 2] });
  model.setMeshConfig({ elements: "quadrilaterals", elementOrder: "quadratic", divisions: [nx, ny] });
  model.addBoundaryCondition("bottom", { type: "constantTemperature", temperature: 200 });
  model.addBoundaryCondition("left", { type: "symmetry" });
  model.addBoundaryCondition("top", { type: "convection", h: 1, ambientTemperature: 20 });
  model.addBoundaryCondition("right", { type: "constantTemperature", temperature: 200 });
  let meshData = prepareMesh(model);
  let boundaryConditions = model.resolveBoundaryConditions(meshData);
  let coefficientFunctions;
  ({ meshData, boundaryConditions, coefficientFunctions } = model.inputsInSI(meshData, boundaryConditions));
  const system = assembleHeatConductionMat(meshData, boundaryConditions, coefficientFunctions);
  logSystem("basic");
  return system;
}

const options = { maxIterations: 10000, tolerance: 1e-8, preconditioner: "jacobi" }; // The threaded preconditioner

{
  basicLog("");
  basicLog("[1] Threaded PCG against PCG on one thread");
  const { jacobianMatrix, residualVector } = heatConductionSystem(120, 60);
  const n = residualVector.length;
  const zeros = new Float64Array(n);
  const reference = pcgSolver(jacobianMatrix, residualVector, zeros, options);
  assert(
    reference.converged && n > 7 * 4096,
    `One thread converges (${n} unknowns, ${reference.iterations} iterations)`,
  );

  for (const threads of [1, 2, 4]) {
    const result = await pcgSolverThreaded(jacobianMatrix, residualVector, zeros, { ...options, threads });
    assert(
      result.threads === threads,
      `threads: ${threads} uses ${threads} thread(s) (got ${result.threads})`,
    );
    assert(
      sameBits(result.solutionVector, reference.solutionVector) && result.iterations === reference.iterations,
      `${threads} thread(s): the same solution bit for bit, in ${result.iterations} iterations`,
    );
  }
  const residual = relativeResidual(
    jacobianMatrix,
    residualVector,
    (await pcgSolverThreaded(jacobianMatrix, residualVector, zeros, { ...options, threads: 4 }))
      .solutionVector,
  );
  assert(
    residual < options.tolerance,
    `Relative residual below the tolerance (${residual.toExponential(2)})`,
  );

  basicLog("");
  basicLog("[2] Pool reused: solves one after another and at the same time, and after a stop");
  const together = await Promise.all([
    pcgSolverThreaded(jacobianMatrix, residualVector, zeros, { ...options, threads: 2 }),
    pcgSolverThreaded(jacobianMatrix, residualVector, zeros, { ...options, threads: 3 }),
  ]);
  assert(
    together.every((result) => sameBits(result.solutionVector, reference.solutionVector)),
    "Two solves at the same time both give the solution bit for bit",
  );
  terminateThreadPool();
  const restarted = await pcgSolverThreaded(jacobianMatrix, residualVector, zeros, {
    ...options,
    threads: 2,
  });
  assert(sameBits(restarted.solutionVector, reference.solutionVector), "A stopped pool starts again");

  basicLog("");
  basicLog("[3] Fallback to one thread");
  const ssor = pcgSolver(jacobianMatrix, residualVector, zeros, { ...options, preconditioner: "ssor" });
  const ssorThreaded = await pcgSolverThreaded(jacobianMatrix, residualVector, zeros, {
    ...options,
    preconditioner: "ssor",
    threads: 4,
  });
  assert(
    ssorThreaded.threads === 1 && sameBits(ssorThreaded.solutionVector, ssor.solutionVector),
    '"ssor" runs on one thread, with the result of pcgSolver',
  );
  const ic0Threaded = await pcgSolverThreaded(jacobianMatrix, residualVector, zeros, {
    ...options,
    preconditioner: "ic0",
    threads: 4,
  });
  assert(ic0Threaded.threads === 1 && ic0Threaded.converged, '"ic0" runs on one thread');

  const sharedArrayBuffer = globalThis.SharedArrayBuffer;
  delete globalThis.SharedArrayBuffer;
  let noSharedMemory;
  try {
    noSharedMemory = await pcgSolverThreaded(jacobianMatrix, residualVector, zeros, {
      ...options,
      threads: 4,
    });
  } finally {
    globalThis.SharedArrayBuffer = sharedArrayBuffer;
  }
  assert(
    noSharedMemory.threads === 1 && sameBits(noSharedMemory.solutionVector, reference.solutionVector),
    "Without SharedArrayBuffer the solve runs on one thread, with the same result",
  );

  basicLog("");
  basicLog('[4] solveLinearSystemAsync with "pcg"');
  const asyncResult = await solveLinearSystemAsync("pcg", jacobianMatrix, residualVector, {
    preconditioner: "jacobi",
    threads: 4,
  });
  assert(
    asyncResult.threads === 4 && sameBits(asyncResult.solutionVector, reference.solutionVector),
    `Runs on 4 threads with the solution bit for bit (residual ${asyncResult.residual.toExponential(2)})`,
  );
  assert(
    await throwsCode(
      () => solveLinearSystemAsync("pcg", jacobianMatrix, residualVector, { threads: 2, maxIterations: 3 }),
      "NOT_CONVERGED",
    ),
    "Too few iterations throw NOT_CONVERGED",
  );
}

{
  basicLog("");
  basicLog("[5] Small systems and errors");
  // A 1D Laplacian of 50 rows: one block, so three of the four threads own no rows
  const n = 50;
  const laplacian = Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j) => (i === j ? 2 : Math.abs(i - j) === 1 ? -1 : 0)),
  );
  const b = Array.from({ length: n }, (_, i) => Math.sin(i));
  const reference = pcgSolver(laplacian, b, new Float64Array(n), options);
  const threaded = await pcgSolverThreaded(laplacian, b, new Float64Array(n), { ...options, threads: 4 });
  assert(
    sameBits(threaded.solutionVector, reference.solutionVector),
    "Fewer blocks than threads: the same bits",
  );

  const capped = await pcgSolverThreaded(laplacian, b, new Float64Array(n), {
    maxIterations: 1,
    tolerance: 1e-12,
    preconditioner: "jacobi",
    threads: 2,
  });
  assert(capped.converged === false && capped.iterations === 1, "Too few iterations give converged: false");

  // Symmetric, positive diagonal, indefinite: the first direction has p·Ap < 0
  const indefinite = [
    [1, 2],
    [2, 1],
  ];
  assert(
    await throwsCode(
      () => pcgSolverThreaded(indefinite, [1, -1], new Float64Array(2), { ...options, threads: 2 }),
      "UNSUPPORTED_SOLVER",
    ),
    "A symmetric indefinite matrix throws UNSUPPORTED_SOLVER",
  );
}

{
  basicLog("");
  basicLog("[6] Threaded Jacobi and GMRES");
  const { jacobianMatrix, residualVector } = heatConductionSystem(120, 60);
  const n = residualVector.length;
  const zeros = new Float64Array(n);
  const capped = { maxIterations: 300, tolerance: 1e-14 };
  const jacobiReference = jacobiSolver(jacobianMatrix, residualVector, zeros, capped);
  const gmresCapped = { ...capped, preconditioner: "jacobi", restart: 40 };
  const gmresReference = gmresSolver(jacobianMatrix, residualVector, zeros, gmresCapped);
  for (const threads of [2, 4]) {
    const jacobi = await jacobiSolverThreaded(jacobianMatrix, residualVector, zeros, { ...capped, threads });
    assert(
      jacobi.threads === threads && sameBits(jacobi.solutionVector, jacobiReference.solutionVector),
      `Jacobi, 300 iterations on ${threads} threads: the iterate of one thread bit for bit`,
    );
    const gmres = await gmresSolverThreaded(jacobianMatrix, residualVector, zeros, {
      ...gmresCapped,
      threads,
    });
    assert(
      gmres.threads === threads && sameBits(gmres.solutionVector, gmresReference.solutionVector),
      `GMRES(40), 300 iterations on ${threads} threads: the iterate of one thread bit for bit`,
    );
  }

  // Convection-diffusion on a square grid, upwind: non-symmetric and diagonally dominant
  const side = 140;
  const size = side * side;
  const convection = new SparseMatrix(size);
  for (let i = 0; i < size; i++) {
    const row = Math.floor(i / side);
    const column = i % side;
    convection.setValue(i, i, 4.5);
    if (column > 0) convection.setValue(i, i - 1, -1.5);
    if (column < side - 1) convection.setValue(i, i + 1, -1);
    if (row > 0) convection.setValue(i, i - side, -1);
    if (row < side - 1) convection.setValue(i, i + side, -1);
  }
  const b = Array.from({ length: size }, (_, i) => 1 + Math.sin(i / 7));
  const start = new Float64Array(size);
  const gmresOptions = { maxIterations: 2000, tolerance: 1e-8, preconditioner: "jacobi" };
  const gmresOne = gmresSolver(convection, b, start, gmresOptions);
  const gmresFour = await gmresSolverThreaded(convection, b, start, { ...gmresOptions, threads: 4 });
  assert(
    gmresFour.converged &&
      gmresFour.threads === 4 &&
      sameBits(gmresFour.solutionVector, gmresOne.solutionVector),
    `GMRES converges on 4 threads on a non-symmetric system, bit for bit (${gmresFour.iterations} iterations)`,
  );
  const jacobiOptions = { maxIterations: 5000, tolerance: 1e-8 };
  const jacobiOne = jacobiSolver(convection, b, start, jacobiOptions);
  const jacobiFour = await jacobiSolverThreaded(convection, b, start, { ...jacobiOptions, threads: 4 });
  assert(
    jacobiFour.converged && sameBits(jacobiFour.solutionVector, jacobiOne.solutionVector),
    `Jacobi converges on 4 threads, bit for bit (${jacobiFour.iterations} iterations)`,
  );
  const ilu = await gmresSolverThreaded(convection, b, start, {
    ...gmresOptions,
    preconditioner: "ilu0",
    threads: 4,
  });
  assert(ilu.threads === 1 && ilu.converged, '"ilu0" runs on one thread');

  for (const method of ["jacobi", "gmres"]) {
    const result = await solveLinearSystemAsync(method, convection, b, {
      threads: 2,
      preconditioner: method === "gmres" ? "jacobi" : undefined,
    });
    assert(
      result.threads === 2 && result.residual < 1e-8,
      `solveLinearSystemAsync("${method}") on 2 threads (residual ${result.residual.toExponential(2)})`,
    );
  }
}

{
  basicLog("");
  basicLog("[7] Failures end the solve instead of hanging");
  const n = 3 * 4096;
  const tridiagonal = new SparseMatrix(n);
  for (let i = 0; i < n; i++) {
    tridiagonal.setValue(i, i, 2);
    if (i > 0) tridiagonal.setValue(i, i - 1, -1);
    if (i < n - 1) tridiagonal.setValue(i, i + 1, -1);
  }
  const csr = tridiagonal.toCSR();
  const b = Array.from({ length: n }, (_, i) => Math.cos(i));
  const options = { maxIterations: 20000, tolerance: 1e-10, preconditioner: "jacobi" };
  const reference = pcgSolver(tridiagonal, b, new Float64Array(n), options);

  const capped = { maxIterations: 3000, tolerance: 1e-14, preconditioner: "jacobi" };
  const cappedReference = pcgSolver(tridiagonal, b, new Float64Array(n), capped);
  let repeatedSame = true;
  for (let round = 0; round < 10; round++) {
    const result = await pcgSolverThreaded(tridiagonal, b, new Float64Array(n), { ...capped, threads: 3 });
    repeatedSame &&= sameBits(result.solutionVector, cappedReference.solutionVector);
  }
  assert(repeatedSame, "Ten solves in a row on 3 threads: the same bits every time");
  const works = async () =>
    sameBits(
      (await pcgSolverThreaded(tridiagonal, b, new Float64Array(n), { ...options, threads: 3 }))
        .solutionVector,
      reference.solutionVector,
    );

  // Only the first vector: every thread fails at its first operation on a missing one
  const missingVectors = () =>
    runOnThreads({
      routine: "pcg",
      csr,
      inverseDiagonal: new Float64Array(n).fill(0.5),
      vectors: [new Float64Array(n)],
      parameters: options,
      threads: 3,
    });
  assert(
    await throwsCode(missingVectors, "INTERNAL_ERROR"),
    "An operation that throws in the workers: INTERNAL_ERROR",
  );
  assert(await works(), "The next solve works");

  const unknownRoutine = () =>
    runOnThreads({ routine: "none", csr, vectors: [new Float64Array(n)], parameters: options, threads: 2 });
  assert(await throwsCode(unknownRoutine, "INTERNAL_ERROR"), "An unknown routine: INTERNAL_ERROR");

  // A stop while the workers start, and one while they solve (the solve takes about a second)
  const starting = pcgSolverThreaded(tridiagonal, b, new Float64Array(n), { ...options, threads: 3 });
  await new Promise((resolve) => setTimeout(resolve, 0));
  terminateThreadPool();
  assert(
    await throwsCode(() => starting, "INTERNAL_ERROR"),
    "A pool stopped while it starts: INTERNAL_ERROR",
  );
  assert(await works(), "The next solve starts a new pool and works");
  const running = pcgSolverThreaded(tridiagonal, b, new Float64Array(n), { ...options, threads: 3 });
  setTimeout(terminateThreadPool, 200);
  assert(await throwsCode(() => running, "INTERNAL_ERROR"), "A pool stopped during a solve: INTERNAL_ERROR");
  assert(await works(), "The next solve starts a new pool and works");
}

terminateThreadPool();

basicLog("");
if (failed > 0) {
  errorLog(`${passed} passed, ${failed} failed.`);
} else {
  basicLog(`${passed} passed, ${failed} failed.`);
}
basicLog("================================");
if (failed > 0) process.exit(1);
