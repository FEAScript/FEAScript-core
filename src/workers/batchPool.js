/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2027 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

// The worker pool of solveBatch. Each worker holds its own model and solves one run at a time; the next free
// worker takes the next run. Runs are independent, so they need no shared memory. A worker is reached through one
// small interface, run(config) and stop(), with one implementation for the browser (FEAScriptWorker, the existing
// worker bundle) and one for Node.js (worker_threads). The lite build replaces this module with one that has no
// workers (rollup.lite.config.js), so there every batch runs in the calling thread

// Internal imports
import { FEAScriptWorker } from "./worker.js";
import { runError } from "../utilities/batchConfig.js";
import { FEAScriptError } from "../utilities/errors.js";
import { getLogLevel } from "../utilities/logging.js";

/** Whether this build can start workers */
export const workersAvailable = true;

const isNode =
  typeof process !== "undefined" && Boolean(process.versions?.node) && typeof window === "undefined";

// A Node.js built-in module, imported only when running in Node.js. The specifier is built at run time, so that
// bundlers leave the import as it is and browsers never try to load it
const importNodeModule = (name) => import(/* webpackIgnore: true */ `node:${name}`);

/**
 * Function to get the number of logical processors (hardware threads) of this machine
 * @returns {Promise<number>} The number, at least 1
 */
export async function logicalCores() {
  if (typeof navigator !== "undefined" && navigator.hardwareConcurrency > 0)
    return navigator.hardwareConcurrency;
  if (isNode) {
    const os = await importNodeModule("os");
    return Math.max(1, os.availableParallelism?.() ?? os.cpus().length);
  }
  return 1;
}

/**
 * Function to start a worker in the browser, on the worker bundle of FEAScriptWorker
 * @param {string | URL} [workerUrl] - The URL of the worker file, when a bundler moved it
 * @returns {Promise<object>} The worker: run(config) resolves with { result } or, when the run fails, { error };
 *  stop() ends the worker
 */
async function startBrowserWorker(workerUrl) {
  if (typeof Worker === "undefined") {
    throw new FEAScriptError(
      "WORKER_UNAVAILABLE",
      "This page cannot start web workers; use solveBatch(runs, { threads: 1 }).",
    );
  }
  const worker = new FEAScriptWorker({ workerUrl });
  // A worker that cannot start stops the batch, rather than failing each of its runs
  await worker.started;
  return {
    async run(config) {
      try {
        await worker.setConfig(config);
        // The worker adds these two for FEAScriptWorker; a batch result is what solve() returns
        const { solverConfig, meshDimension, ...result } = await worker.solve();
        return { result };
      } catch (error) {
        return { error };
      }
    },
    stop() {
      worker.terminate();
    },
  };
}

/**
 * Function to start a worker in Node.js, on nodeBatchWorker.js
 * @returns {Promise<object>} The worker: run(config) resolves with { result } or, when the run fails, { error },
 *  and rejects when the worker itself fails (it cannot load the library, or it stops); stop() ends the worker
 * @param {string} [libraryUrl] - The URL of the bundle the worker loads; the tests give one that does not exist
 */
export async function startNodeWorker(libraryUrl) {
  const { Worker: NodeWorker } = await importNodeModule("worker_threads");
  // From src/ the worker is beside this file; from a bundle in dist/ it is in the src/ folder that the package
  // ships beside dist/. It loads the ES module bundle either way, as FEAScriptWorker does in the browser, so in
  // source mode it uses the last build (npm run build)
  const base = import.meta.url;
  const fromSource = base.includes("/src/workers/");
  const file = fromSource ? "./nodeBatchWorker.js" : "../src/workers/nodeBatchWorker.js";
  const library =
    libraryUrl ?? new URL(fromSource ? "../../dist/feascript.esm.js" : "./feascript.esm.js", base).href;
  // A worker takes the Node.js options of the process, but --input-type (of node -e scripts) is for a string, and
  // stops a worker started from a file. Only then are the options given, without it: given at other times, some
  // options that a worker inherits without harm are refused (Node.js 24 under node --test)
  const inputType = process.execArgv.some((option) => option.startsWith("--input-type"));
  const worker = new NodeWorker(new URL(file, base), {
    workerData: { library },
    ...(inputType && { execArgv: process.execArgv.filter((option) => !option.startsWith("--input-type")) }),
  });
  // The run waiting for an answer, and the failure of the worker itself. A worker that fails while no run waits
  // (while it loads the library, or between runs) would never answer the next one, so that run fails at once
  let pending = null;
  let dead = null;
  const settle = (outcome) => {
    const current = pending;
    pending = null;
    current?.(outcome);
  };
  const die = (error) => {
    dead ??= error;
    settle({ failure: dead });
  };
  worker.on("message", ({ result, error }) => {
    if (!error) return settle({ outcome: { result } });
    const rebuilt = error.code
      ? new FEAScriptError(error.code, error.message, error.details)
      : Object.assign(new Error(error.message), { name: error.name ?? "Error" });
    settle({ outcome: { error: rebuilt } });
  });
  worker.on("error", (error) =>
    die(new FEAScriptError("INTERNAL_ERROR", `A batch worker failed: ${error?.message ?? error}`)),
  );
  worker.on("exit", (code) =>
    die(new FEAScriptError("INTERNAL_ERROR", `A batch worker stopped (exit code ${code}).`)),
  );
  return {
    run(config) {
      if (dead) return Promise.reject(dead);
      return new Promise((resolve, reject) => {
        pending = ({ outcome, failure }) => (failure ? reject(failure) : resolve(outcome));
        worker.postMessage({ config, level: getLogLevel() });
      });
    },
    stop() {
      worker.terminate();
    },
  };
}

/**
 * Function to solve the runs of a batch on a pool of workers. A run that fails gives its error, with "Run i: "
 * before its message, in its place among the results; the other runs go on
 * @param {object[]} configs - The config object of each run, checked already
 * @param {object} options - The options:
 *  - threads: The number of workers, at least 2 and at most the number of runs
 *  - signal: An AbortSignal that stops the batch and its workers
 *  - onResult: Called with (index, result) as each run finishes
 *  - firstIndex: The index of the first of these runs in the whole batch (default 0), for onResult and errors
 *  - workerUrl: In the browser, the URL of the worker file, when a bundler moved it
 * @returns {Promise<Array<object|Error>>} The results, in the order of the runs, with the error of each run
 *  that fails in its place
 * @throws {FEAScriptError} WORKER_UNAVAILABLE when a worker cannot start; INTERNAL_ERROR when a worker itself
 *  fails; the reason of the signal when it aborts; the error that onResult throws
 */
export async function runBatchInWorkers(configs, { threads, signal, onResult, firstIndex = 0, workerUrl }) {
  const results = new Array(configs.length);
  const workers = [];
  let next = 0;
  let failure = null;

  // A failing worker, an abort or an error in onResult stops every worker. A browser worker that is stopped never
  // answers, so each run also waits on this promise, which rejects at the first failure
  let stopRuns;
  const stopped = new Promise((_, reject) => (stopRuns = reject));
  stopped.catch(() => {});
  const fail = (error) => {
    if (failure) return;
    failure = error;
    stopRuns(error);
    workers.forEach((worker) => worker.stop());
  };
  const onAbort = () =>
    fail(signal.reason ?? Object.assign(new Error("The batch was aborted."), { name: "AbortError" }));
  signal?.addEventListener("abort", onAbort, { once: true });

  const start = isNode ? () => startNodeWorker() : () => startBrowserWorker(workerUrl);
  try {
    // The workers start together; when one cannot start, the batch stops, and those that started are stopped
    const starts = await Promise.allSettled(Array.from({ length: threads }, () => start()));
    starts.forEach((started) => started.status === "fulfilled" && workers.push(started.value));
    const notStarted = starts.find((started) => started.status === "rejected");
    if (notStarted) throw notStarted.reason;
    await Promise.all(
      workers.map(async (worker) => {
        while (!failure && next < configs.length) {
          const index = next++;
          let outcome;
          try {
            outcome = await Promise.race([worker.run(configs[index]), stopped]);
          } catch (error) {
            fail(error);
            return;
          }
          const result = outcome.error ? runError(outcome.error, firstIndex + index) : outcome.result;
          results[index] = result;
          try {
            onResult?.(firstIndex + index, result);
          } catch (error) {
            fail(error);
            return;
          }
        }
      }),
    );
  } finally {
    signal?.removeEventListener("abort", onAbort);
    workers.forEach((worker) => worker.stop());
  }
  if (failure) throw failure;
  return results;
}
