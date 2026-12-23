/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2026 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

/**
 * Unit tests for solveAsync({ threads }) (#139)
 *
 * The result of solve(), bit for bit, on 3 threads:
 *  - Heat conduction with "pcg", "gmres" with "jacobi" and "jacobi" (on the threads), and "pcg" with "ic0",
 *    "gmres" with "ilu0", "lusolve" and "frontal" (on one thread); info.threads says which
 *  - The nonlinear general form PDE (1D) with "gmres" and "jacobi": the same Newton iterations, each linear
 *    system on the threads
 *  - Front propagation (five Newton solves) and the Euler-Bernoulli beam with "pcg"
 * threads: "auto":
 *  - One thread below 20,000 unknowns, and up to 4 above (a heat conduction plate of 29,161 unknowns)
 * Options:
 *  - Unknown options, a wrong threads and a computeEngine for another solver throw INVALID_INPUT
 *  - solve({ threads }) throws INVALID_INPUT and points to solveAsync
 *  - The form of 0.4, solveAsync(computeEngine, options), still runs (and refuses what it refused)
 *
 * Run: node tests/unit/solveAsync.test.js (or npm test)
 */

import { FEAScriptModel } from "../../src/FEAScript.js";
import { FEAScriptError } from "../../src/utilities/errors.js";
import { terminateThreadPool } from "../../src/workers/threadPool.js";
import { logicalCores } from "../../src/workers/batchPool.js";
import { basicLog, errorLog, logSystem } from "../../src/utilities/logging.js";

basicLog("");
basicLog("================================");
basicLog("Unit tests: solveAsync with threads");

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

// A hang must fail the test, not hold the machine: stop after 10 minutes (the file takes well under one)
setTimeout(() => {
  errorLog("FAIL: the solveAsync tests did not finish within 10 minutes");
  process.exit(1);
}, 600000).unref();

const sameBits = (first, second) =>
  first.length === second.length && first.every((value, i) => Object.is(value, second[i]));

async function failureOf(run) {
  try {
    await run();
    return null;
  } catch (error) {
    return error;
  }
}

// Solve the config with solve() and with solveAsync(options), quietly, and compare
async function compare(config, options) {
  logSystem("none");
  try {
    const once = new FEAScriptModel(config).solve();
    const threaded = await new FEAScriptModel(config).solveAsync(options);
    return { once, threaded, same: sameBits(threaded.solutionVector, once.solutionVector) };
  } finally {
    logSystem("basic");
  }
}

const heat = (solver, divisions = [60, 30]) => ({
  model: "heatConduction",
  coefficients: { thermalConductivity: "1 + 0.1 * x" },
  geometry: { rectangle: [4, 2] },
  meshConfig: { elements: "quadrilaterals", elementOrder: "quadratic", divisions },
  boundaryConditions: {
    bottom: { type: "constantTemperature", temperature: 200 },
    left: { type: "symmetry" },
    top: { type: "convection", h: 1, ambientTemperature: 20 },
    right: { type: "constantTemperature", temperature: 200 },
  },
  solver,
});

{
  basicLog("");
  basicLog("[1] Heat conduction on 3 threads");
  const cases = [
    [{ method: "pcg", preconditioner: "jacobi" }, 3],
    [{ preconditioner: "jacobi" }, 3], // The default method, "pcg"
    [{ method: "gmres", preconditioner: "jacobi" }, 3],
    [{ method: "jacobi", maxIterations: 200000 }, 3],
    [{ method: "pcg", preconditioner: "ic0" }, 1],
    [{ method: "pcg" }, 1], // "ic0", the default preconditioner
    [{}, 1], // The default method and preconditioner
    [{ method: "gmres" }, 1],
    [{ method: "lusolve" }, 1],
    [{ method: "frontal" }, 1],
  ];
  for (const [solver, expectedThreads] of cases) {
    const method = solver.method ?? "pcg (default)";
    const label = solver.preconditioner ? `${method} with ${solver.preconditioner}` : method;
    const { threaded, same } = await compare(
      heat(solver, solver.method === "jacobi" ? [20, 10] : undefined),
      {
        threads: 3,
      },
    );
    assert(
      same && threaded.info.threads === expectedThreads,
      `${label}: the bits of solve() on ${threaded.info.threads} thread(s) (expected ${expectedThreads})`,
    );
  }
}

{
  basicLog("");
  basicLog("[2] Nonlinear models and the beam");
  const nonlinear = {
    model: "generalFormPDE",
    nonlinear: true,
    coefficients: { A: 1, B: "0.5 * x", C: 0, D: "u * u", dDdu: "2 * u" },
    geometry: { line: 1 },
    meshConfig: { elementOrder: "quadratic", divisions: 40 },
    boundaryConditions: { left: { type: "constantValue", value: 1 }, right: { type: "zeroGradient" } },
    solver: { method: "gmres", preconditioner: "jacobi" },
    newton: { maxIterations: 50, tolerance: 1e-8 },
  };
  const pde = await compare(nonlinear, { threads: 3 });
  assert(
    pde.same &&
      pde.threaded.info.threads === 3 &&
      pde.threaded.info.newton.iterations === pde.once.info.newton.iterations,
    `Nonlinear general form PDE: the bits of solve() on 3 threads, in ${pde.threaded.info.newton.iterations} ` +
      `Newton iterations`,
  );

  const front = {
    model: "frontPropagation",
    geometry: { rectangle: [1, 1] },
    meshConfig: { elements: "quadrilaterals", elementOrder: "quadratic", divisions: [20, 20] },
    boundaryConditions: {
      bottom: { type: "constantValue", value: 0 },
      left: { type: "constantValue", value: 0 },
      top: { type: "zeroGradient" },
      right: { type: "constantValue", value: 0 },
    },
    solver: { method: "gmres", preconditioner: "jacobi" },
  };
  const propagation = await compare(front, { threads: 3 });
  assert(
    propagation.same && propagation.threaded.info.threads === 3,
    `Front propagation: the bits of solve() on ${propagation.threaded.info.threads} thread(s)`,
  );

  const beam = {
    model: "eulerBernoulliBeam",
    coefficients: { EI: 2e6, q: "-1000 * x", c0: 0 },
    geometry: { line: 4 },
    meshConfig: { divisions: 200 },
    boundaryConditions: { 1: { type: "fixed" }, 201: { type: "force", force: -500 } },
    solver: { method: "pcg", preconditioner: "jacobi" },
  };
  const beamResult = await compare(beam, { threads: 3 });
  assert(
    beamResult.same && beamResult.threaded.info.threads === 3,
    "Euler-Bernoulli beam with pcg: the bits of solve() on 3 threads",
  );
}

{
  basicLog("");
  basicLog('[3] threads: "auto"');
  const small = await compare(heat({ method: "pcg" }), {});
  assert(
    small.same && small.threaded.info.threads === 1,
    `${small.once.solutionVector.length} unknowns: one thread`,
  );
  const large = await compare(heat({ method: "pcg", preconditioner: "jacobi" }, [120, 60]), {
    threads: "auto",
  });
  const expected = Math.min(4, await logicalCores());
  assert(
    large.same && large.threaded.info.threads === expected,
    `${large.once.solutionVector.length} unknowns: ${large.threaded.info.threads} threads (expected ${expected})`,
  );
}

{
  basicLog("");
  basicLog("[4] Options");
  const model = new FEAScriptModel(heat({ method: "pcg" }, [4, 2]));
  const wrong = await failureOf(() => model.solveAsync({ threads: 0, thread: 2 }));
  assert(
    wrong instanceof FEAScriptError && wrong.code === "INVALID_INPUT" && wrong.details.length === 2,
    `An unknown option and a wrong threads throw INVALID_INPUT listing each (got ${wrong?.message})`,
  );
  const engine = await failureOf(() => model.solveAsync({ computeEngine: {} }));
  assert(
    engine?.code === "INVALID_INPUT" && engine.message.includes("jacobi-gpu"),
    `A computeEngine for "pcg" throws INVALID_INPUT (got ${engine?.message})`,
  );
  const syncThreads = await failureOf(() => model.solve({ threads: 2 }));
  assert(
    syncThreads?.code === "INVALID_INPUT" && syncThreads.message.includes("solveAsync"),
    `solve({ threads }) throws INVALID_INPUT and points to solveAsync (got ${syncThreads?.message})`,
  );

  // The form of 0.4 runs the GPU solver, which refuses another solver method as it did
  const deprecated = await failureOf(() => model.solveAsync(null, { maxIterations: 10 }));
  assert(
    deprecated?.code === "UNSUPPORTED_SOLVER",
    `solveAsync(null, options), the form of 0.4, still runs the GPU path (got ${deprecated?.code})`,
  );
}

{
  basicLog("");
  basicLog('[5] The default "pcg" falls back to "lusolve"');
  // Without a method, heat conduction uses "pcg"; capped at one iteration it does not converge, and the solve falls
  // back to "lusolve" (with a warning), in solve() and in solveAsync(). A method that is set does not fall back
  const { solver: _unused, ...defaultConfig } = heat({});
  logSystem("none");
  const fellBack = new FEAScriptModel(defaultConfig).solve({ maxIterations: 1 });
  const fellBackAsync = await new FEAScriptModel(defaultConfig).solveAsync({ maxIterations: 1, threads: 2 });
  const direct = new FEAScriptModel(heat({ method: "lusolve" })).solve();
  const defaultSolve = new FEAScriptModel(defaultConfig).solve();
  logSystem("basic");
  assert(
    defaultSolve.info.method === "pcg" && defaultSolve.info.iterations > 0,
    `Without a method, heat conduction solves with "pcg" (got "${defaultSolve.info.method}")`,
  );
  assert(
    fellBack.info.method === "lusolve" && sameBits(fellBack.solutionVector, direct.solutionVector),
    `solve(): a default "pcg" that does not converge falls back to "lusolve" (got "${fellBack.info.method}")`,
  );
  assert(
    fellBackAsync.info.method === "lusolve" && sameBits(fellBackAsync.solutionVector, direct.solutionVector),
    `solveAsync(): the same fallback (got "${fellBackAsync.info.method}")`,
  );
  const setPcg = await failureOf(() =>
    new FEAScriptModel(heat({ method: "pcg" })).solveAsync({ maxIterations: 1 }),
  );
  assert(setPcg?.code === "NOT_CONVERGED", `A "pcg" that is set throws NOT_CONVERGED (got ${setPcg?.code})`);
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
