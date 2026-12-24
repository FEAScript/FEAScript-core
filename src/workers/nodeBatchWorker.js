/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2027 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

// The Node.js worker of a batch (see batchPool.js). Each message is the config object of one run; the worker
// solves it with its own model and sends back the result, or the error with its code. It loads FEAScript from
// the one-file bundle that batchPool.js names in workerData (dist/feascript.esm.js), as FEAScriptWorker does in
// the browser: from src/, the thousands of module files of math.js and @stdlib took 10 to 25 s to load in each
// worker, against well under a second for the bundle

// External imports
import { parentPort, workerData } from "node:worker_threads";

const { FEAScriptModel, logSystem } = await import(workerData.library);

// The worker starts and changes its log level without a word: the license notice and the start of the model were
// already shown in the calling thread, and each run logs at the level of the caller
const quietly = (run) => {
  const log = console.log;
  console.log = () => {};
  try {
    return run();
  } finally {
    console.log = log;
  }
};
const model = quietly(() => new FEAScriptModel());
let logLevel = "basic";

parentPort.on("message", ({ config, level }) => {
  if (level !== logLevel) {
    quietly(() => logSystem(level));
    logLevel = level;
  }
  try {
    model.setConfig(config);
    parentPort.postMessage({ result: model.solve() });
  } catch (error) {
    parentPort.postMessage({
      error: {
        name: error?.name,
        code: error?.code,
        message: String(error?.message ?? error),
        details: error?.details,
      },
    });
  }
});
