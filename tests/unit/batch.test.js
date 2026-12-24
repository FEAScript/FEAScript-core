/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2027 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

/**
 * Unit tests for batch runs, FEAScriptModel.solveBatch (#139)
 *
 * Merging the changes of a run (mergeRunConfig):
 *  - Coefficients, boundary conditions and the other merged keys change entry by entry, each entry whole
 *  - Other keys are replaced whole; a geometry drops the mesh of the model, and a mesh drops its geometry
 *
 * Results:
 *  - With 1, 2 and 4 threads, every result is the same, bit for bit, as solve() on the model with the run's
 *    changes (heat conduction on a rectangle, a convection coefficient per run)
 *  - The results come back in the order of the runs when the runs take different times (meshes of different sizes)
 *  - onResult is called once per run, with its index and result
 *  - The model itself is not changed
 *  - "auto" on a small model stays in the calling thread and gives the same results
 *  - A nonlinear general form PDE and a beam batch give the results of solve()
 *
 * Errors:
 *  - A run that is not valid throws INVALID_INPUT naming the run, before any solve
 *  - A run that fails (NOT_CONVERGED) gives its error in its place, with "Run i: " before its message and its code
 *    kept, and the other runs give their results, with 1 and 2 threads; onResult gets the error too
 *  - A Node.js worker that cannot load the library rejects its run with INTERNAL_ERROR at once, even when it
 *    failed before the run was sent, instead of never answering
 *  - A coefficient given as a function: refused with 2 threads, solved with 1 thread and with "auto"
 *  - A signal that aborts stops the batch, before the start and during it, also in the calling thread (an abort
 *    from a timer stops it before its next run); bad options throw INVALID_INPUT
 *
 * The worker cases need the ES module bundle (npm run build), which the workers load; without it they are skipped
 *
 * Run: node tests/unit/batch.test.js (or npm test)
 */

// External imports
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

// Internal imports
import { FEAScriptModel } from "../../src/FEAScript.js";
import { mergeRunConfig } from "../../src/utilities/batchConfig.js";
import { FEAScriptError } from "../../src/utilities/errors.js";
import { startNodeWorker } from "../../src/workers/batchPool.js";
import { basicLog, errorLog, logSystem } from "../../src/utilities/logging.js";

basicLog("");
basicLog("================================");
basicLog("Unit tests: batch runs (solveBatch)");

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

async function failureOf(run) {
  try {
    await run();
    return null;
  } catch (error) {
    return error;
  }
}

const sameBits = (a, b) =>
  a.length === b.length && Array.prototype.every.call(a, (value, i) => Object.is(value, b[i]));

// The workers load dist/feascript.esm.js; a checkout that has not been built has no bundle
const bundleBuilt = existsSync(fileURLToPath(new URL("../../dist/feascript.esm.js", import.meta.url)));

// Heat conduction on a rectangle, with a conductivity given as a formula; each run changes the convection of the top
const baseConfig = {
  model: "heatConduction",
  coefficients: { thermalConductivity: "1 + 0.1 * x" },
  geometry: { rectangle: [4, 2] },
  meshConfig: { elements: "quadrilaterals", elementOrder: "linear", divisions: [12, 6] },
  boundaryConditions: {
    bottom: { type: "constantTemperature", temperature: 200 },
    top: { type: "convection", h: 1, ambientTemperature: 20 },
  },
};
const convection = (h) => ({
  boundaryConditions: { top: { type: "convection", h, ambientTemperature: 20 } },
});
const runs = [1, 5, 10, 50].map(convection);

// The result of solve() on the model with the changes of a run, written out by hand
const solveOne = (h) =>
  new FEAScriptModel({
    ...baseConfig,
    boundaryConditions: { ...baseConfig.boundaryConditions, top: convection(h).boundaryConditions.top },
  }).solve();

logSystem("none");

// Merging the changes of a run
{
  basicLog("");
  basicLog("[Merging the changes of a run]");

  const merged = mergeRunConfig(baseConfig, {
    coefficients: { heatSource: "5" },
    boundaryConditions: { top: { type: "symmetry" } },
    meshConfig: { divisions: [4, 2] },
  });
  assert(
    merged.coefficients.thermalConductivity === "1 + 0.1 * x" && merged.coefficients.heatSource === "5",
    "Coefficients change entry by entry",
  );
  assert(
    merged.boundaryConditions.bottom.temperature === 200 &&
      JSON.stringify(merged.boundaryConditions.top) === '{"type":"symmetry"}',
    "A boundary condition replaces the whole condition of its boundary and keeps the others",
  );
  assert(
    merged.meshConfig.elements === "quadrilaterals" && merged.meshConfig.divisions.join() === "4,2",
    "Mesh settings change entry by entry; a list is replaced whole",
  );
  assert(baseConfig.coefficients.heatSource === undefined, "The base config is not changed");

  const withMesh = { ...baseConfig, mesh: { nodes: {} } };
  delete withMesh.geometry;
  delete withMesh.meshConfig;
  const toGeometry = mergeRunConfig(withMesh, {
    geometry: { rectangle: [1, 1] },
    meshConfig: { divisions: [2, 2] },
  });
  assert(
    !("mesh" in toGeometry) && toGeometry.geometry.rectangle.join() === "1,1",
    "A geometry drops the mesh",
  );
  const toMesh = mergeRunConfig(baseConfig, { mesh: { nodes: {} } });
  assert(
    !("geometry" in toMesh) && !("meshConfig" in toMesh),
    "A mesh drops the geometry and its mesh settings",
  );
}

// Results
{
  basicLog("");
  basicLog("[Results]");

  const reference = [1, 5, 10, 50].map((h) => solveOne(h).solutionVector);
  const threadCounts = bundleBuilt ? [1, 2, 4] : [1];
  if (!bundleBuilt) basicLog("SKIP: 2 and 4 threads, the bundle is not built (npm run build)");

  for (const threads of threadCounts) {
    const model = new FEAScriptModel(baseConfig);
    const before = JSON.stringify(model.toConfig());
    const called = [];
    const results = await model.solveBatch(runs, {
      threads,
      onResult: (index, result) => called.push([index, result]),
    });
    assert(
      results.length === runs.length &&
        results.every((result, i) => sameBits(result.solutionVector, reference[i])),
      `${threads} thread(s): every result is the same, bit for bit, as solve()`,
    );
    assert(
      results.every(
        (result) => result.model === "heatConduction" && result.fields?.temperature instanceof Float64Array,
      ),
      `${threads} thread(s): each result has the shape of a solve() result`,
    );
    assert(
      called.length === runs.length &&
        called
          .map(([index]) => index)
          .sort()
          .join() === "0,1,2,3" &&
        called.every(([index, result]) => result === results[index]),
      `${threads} thread(s): onResult is called once per run, with its index and result`,
    );
    assert(JSON.stringify(model.toConfig()) === before, `${threads} thread(s): the model is not changed`);
  }

  if (bundleBuilt) {
    // The first run is much the largest, so it finishes last
    const sizes = [
      [160, 80],
      [8, 4],
      [12, 6],
      [4, 2],
    ];
    const sizeRuns = sizes.map((divisions) => ({ meshConfig: { divisions } }));
    const expected = sizes.map(([nx, ny]) =>
      new FEAScriptModel({
        ...baseConfig,
        meshConfig: { ...baseConfig.meshConfig, divisions: [nx, ny] },
      }).solve(),
    );
    const order = [];
    const results = await new FEAScriptModel(baseConfig).solveBatch(sizeRuns, {
      threads: 2,
      onResult: (index) => order.push(index),
    });
    assert(
      results.every((result, i) => sameBits(result.solutionVector, expected[i].solutionVector)),
      `Results come back in the order of the runs (finished in the order ${order.join(", ")})`,
    );
  }

  const automatic = await new FEAScriptModel(baseConfig).solveBatch(runs);
  assert(
    automatic.every((result, i) => sameBits(result.solutionVector, reference[i])),
    '"auto" on a small model gives the same results (in the calling thread)',
  );

  // Nonlinear general form PDE: one value of the source term per run
  const pdeConfig = {
    model: "generalFormPDE",
    nonlinear: true,
    coefficients: { A: "1", B: "0", C: "0", D: "u * u", dDdu: "2 * u" },
    geometry: { line: 10 },
    meshConfig: { elementOrder: "linear", divisions: 20 },
    boundaryConditions: { left: { type: "constantValue", value: 1 }, right: { type: "zeroGradient" } },
  };
  const pdeRuns = ["u * u", "0.5 * u * u", "2 * u * u"].map((D, i) => ({
    coefficients: { D, dDdu: ["2 * u", "u", "4 * u"][i] },
  }));
  const pdeReference = pdeRuns.map(
    (run) => new FEAScriptModel(mergeRunConfig(pdeConfig, run)).solve().solutionVector,
  );
  const pdeResults = await new FEAScriptModel(pdeConfig).solveBatch(pdeRuns, {
    threads: bundleBuilt ? 2 : 1,
  });
  assert(
    pdeResults.every((result, i) => sameBits(result.solutionVector, pdeReference[i])),
    "A nonlinear general form PDE batch gives the results of solve()",
  );

  // Beam: one load per run
  const beamConfig = {
    model: "eulerBernoulliBeam",
    coefficients: { EI: "1", q: "-1" },
    geometry: { line: 1 },
    meshConfig: { elementOrder: "linear", divisions: 4 },
    boundaryConditions: { 1: { type: "fixed" } },
  };
  const beamRuns = ["-1", "-2", "-3"].map((q) => ({ coefficients: { q } }));
  const beamResults = await new FEAScriptModel(beamConfig).solveBatch(beamRuns, {
    threads: bundleBuilt ? 2 : 1,
  });
  const tip = beamResults.map((result) => result.fields.w[result.fields.w.length - 1]);
  assert(
    Math.abs(tip[1] / tip[0] - 2) < 1e-12 && Math.abs(tip[2] / tip[0] - 3) < 1e-12,
    `A beam batch scales the tip deflection with the load (${tip.map((w) => w.toPrecision(6)).join(", ")})`,
  );
}

{
  // Units: a run can remove the units of the model with units: null, as setUnits(null) does, or change them
  const wallConfig = {
    model: "heatConduction",
    units: { length: "mm" },
    geometry: { line: 1000 },
    meshConfig: { divisions: 4 },
    boundaryConditions: {
      left: { type: "constantTemperature", temperature: 0 },
      right: { type: "convection", h: 10, ambientTemperature: 100 },
    },
  };
  const unitRuns = [
    {},
    { units: null, geometry: { line: 1 } },
    { units: { length: "m" }, geometry: { line: 1 } },
  ];
  for (const threads of bundleBuilt ? [1, 2] : [1]) {
    const model = new FEAScriptModel(wallConfig);
    const results = await model.solveBatch(unitRuns, { threads });
    const lengthUnits = results.map((result) =>
      result instanceof Error ? result.message : result.units?.length ?? null,
    );
    const right = results.map((result) => result.fields?.temperature.at(-1));
    assert(
      JSON.stringify(lengthUnits) === '["mm",null,"m"]' &&
        right.every((value) => Math.abs(value - 1000 / 11) < 1e-9),
      `With ${threads} thread(s), a run with units: null has no units and the same wall solves alike (got ${JSON.stringify(
        lengthUnits,
      )})`,
    );
    assert(
      JSON.stringify(model.toConfig().units) === '{"length":"mm"}',
      "the model keeps its units after the batch",
    );
  }
}

if (bundleBuilt) {
  // The workers print nothing at the level "none", and start from a script run with node --input-type=module -e,
  // whose option stopped them. A new process, so that its output can be read
  const source = new URL("../../src/index.js", import.meta.url).href;
  const script = `
    const { FEAScriptModel, logSystem } = await import(${JSON.stringify(source)});
    logSystem("none");
    const model = new FEAScriptModel({ model: "heatConduction", geometry: { line: 1 }, meshConfig: { divisions: 4 },
      boundaryConditions: { left: { type: "constantTemperature", temperature: 0 },
        right: { type: "constantTemperature", temperature: 1 } } });
    console.log("BATCH START");
    const results = await model.solveBatch([{}, {}, {}], { threads: 2 });
    console.log("BATCH END", results.filter((result) => !(result instanceof Error)).length);`;
  const run = spawnSync(process.execPath, ["--input-type=module", "-e", script], { encoding: "utf8" });
  const output = `${run.stdout}${run.stderr}`;
  const during = output.slice(output.indexOf("BATCH START") + 11, output.indexOf("BATCH END")).trim();
  assert(
    run.status === 0 && output.includes("BATCH END 3") && during === "",
    `A batch from node --input-type=module solves in workers that print nothing at "none" (got ${JSON.stringify(
      during || output.slice(0, 300),
    )})`,
  );
}

// Errors
{
  basicLog("");
  basicLog("[Errors]");

  const model = new FEAScriptModel(baseConfig);

  const invalid = await failureOf(() =>
    model.solveBatch([
      convection(1),
      { coefficients: { kk: "1" } },
      { boundaryConditions: { top: { type: "hot" } } },
    ]),
  );
  assert(
    invalid instanceof FEAScriptError &&
      invalid.code === "INVALID_INPUT" &&
      invalid.details.some((detail) => detail.startsWith("Run 1:") && detail.includes("kk")) &&
      invalid.details.some((detail) => detail.startsWith("Run 2:")),
    `Runs that are not valid throw INVALID_INPUT naming each run (got ${invalid?.message})`,
  );

  // Jacobi with one iteration does not converge
  const failing = [convection(1), { solver: { method: "jacobi", maxIterations: 1 } }, convection(5)];
  const expected = [solveOne(1), solveOne(5)];
  for (const threads of bundleBuilt ? [1, 2] : [1]) {
    const reported = [];
    const results = await model.solveBatch(failing, {
      threads,
      onResult: (index, result) => reported.push([index, result]),
    });
    const failure = results[1];
    assert(
      failure instanceof FEAScriptError &&
        failure.code === "NOT_CONVERGED" &&
        failure.message.startsWith("Run 1: "),
      `${threads} thread(s): a failing run gives its error in its place, with its code and index (got ${failure?.message})`,
    );
    assert(
      results.length === 3 &&
        sameBits(results[0].solutionVector, expected[0].solutionVector) &&
        sameBits(results[2].solutionVector, expected[1].solutionVector),
      `${threads} thread(s): the other runs give their results`,
    );
    assert(
      reported.length === 3 && reported.some(([index, result]) => index === 1 && result === failure),
      `${threads} thread(s): onResult gets the error of the failing run`,
    );
  }

  // A worker whose library does not load. Its run is sent after it has failed, and must still settle
  const missing = new URL("./no-such-bundle.mjs", import.meta.url).href;
  const deadWorker = await startNodeWorker(missing);
  await new Promise((resolve) => setTimeout(resolve, 1000));
  const deadFailure = await Promise.race([
    deadWorker.run({}).then(
      () => null,
      (error) => error,
    ),
    new Promise((resolve) => setTimeout(() => resolve("timeout"), 5000)),
  ]);
  deadWorker.stop();
  assert(
    deadFailure instanceof FEAScriptError && deadFailure.code === "INTERNAL_ERROR",
    `A worker that cannot load the library rejects its run with INTERNAL_ERROR (got ${
      deadFailure?.message ?? deadFailure
    })`,
  );

  const withFunction = new FEAScriptModel({
    ...baseConfig,
    coefficients: { thermalConductivity: (x) => 1 + 0.1 * x },
  });
  const refused = await failureOf(() => withFunction.solveBatch(runs, { threads: 2 }));
  assert(
    refused instanceof FEAScriptError &&
      refused.code === "INVALID_INPUT" &&
      refused.message.includes("coefficient thermalConductivity is a function"),
    `A coefficient given as a function is refused with 2 threads (got ${refused?.message})`,
  );
  const reference = [1, 5, 10, 50].map((h) => solveOne(h).solutionVector);
  for (const threads of [1, "auto"]) {
    const results = await withFunction.solveBatch(runs, { threads });
    assert(
      results.every((result, i) => sameBits(result.solutionVector, reference[i])),
      `A coefficient given as a function is solved with threads ${JSON.stringify(threads)}`,
    );
  }

  const aborted = await failureOf(() => model.solveBatch(runs, { signal: AbortSignal.abort() }));
  assert(
    aborted?.name === "AbortError",
    `An aborted signal stops the batch before it starts (got ${aborted?.name})`,
  );
  // In the calling thread the event loop runs between runs, so an abort from a timer stops the batch before the
  // next run, instead of after the last
  const timerController = new AbortController();
  const solvedRuns = [];
  const stoppedHere = await failureOf(() =>
    model.solveBatch(runs, {
      threads: 1,
      signal: timerController.signal,
      onResult: (index) => {
        solvedRuns.push(index);
        if (index === 0) setTimeout(() => timerController.abort(), 0);
      },
    }),
  );
  assert(
    stoppedHere?.name === "AbortError" && solvedRuns.join() === "0",
    `A timer that aborts stops a batch in the calling thread before its next run (got ${stoppedHere?.name}, ` +
      `runs ${solvedRuns.join(", ")})`,
  );
  if (bundleBuilt) {
    const controller = new AbortController();
    const sizeRuns = [
      [160, 80],
      [160, 80],
      [160, 80],
      [160, 80],
    ].map((divisions) => ({ meshConfig: { divisions } }));
    const started = performance.now();
    setTimeout(() => controller.abort(), 200);
    const stopped = await failureOf(() =>
      model.solveBatch(sizeRuns, { threads: 2, signal: controller.signal }),
    );
    assert(
      stopped?.name === "AbortError" && performance.now() - started < 5000,
      `A signal that aborts during the batch stops it and its workers (got ${stopped?.name} after ${(
        performance.now() - started
      ).toFixed(0)} ms)`,
    );
  }

  const badOptions = await failureOf(() => model.solveBatch(runs, { threads: 0, thread: 2, onResult: 5 }));
  assert(
    badOptions instanceof FEAScriptError &&
      badOptions.code === "INVALID_INPUT" &&
      badOptions.details.length === 3,
    `Bad options throw INVALID_INPUT listing each (got ${badOptions?.message})`,
  );
  const badUrl = await failureOf(() => model.solveBatch(runs, { workerUrl: 5 }));
  assert(
    badUrl?.code === "INVALID_INPUT" && badUrl.message.includes("Option workerUrl must be a URL"),
    `A workerUrl that is not a URL throws INVALID_INPUT (got ${badUrl?.message})`,
  );
  const urlInNode = await model.solveBatch(runs.slice(0, 2), {
    threads: 2,
    workerUrl: "feascript-worker.esm.js",
  });
  assert(
    urlInNode.every((result) => !(result instanceof Error)),
    "workerUrl is for the browser: Node.js workers start as before",
  );
  const noRuns = await failureOf(() => model.solveBatch([]));
  assert(noRuns?.code === "INVALID_INPUT", "An empty list of runs throws INVALID_INPUT");
}

logSystem("basic");
basicLog("");
if (failed > 0) {
  errorLog(`${passed} passed, ${failed} failed.`);
} else {
  basicLog(`${passed} passed, ${failed} failed.`);
}
basicLog("================================");
if (failed > 0) process.exit(1);
