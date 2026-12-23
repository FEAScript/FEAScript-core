/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2026 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

/**
 * Function to get the number of logical processors (hardware threads) of this machine
 * @returns {Promise<number>} The number, at least 1
 */
export function logicalCores(): Promise<number>;
/**
 * Function to start a worker in Node.js, on nodeBatchWorker.js
 * @returns {Promise<object>} The worker: run(config) resolves with { result } or, when the run fails, { error },
 *  and rejects when the worker itself fails (it cannot load the library, or it stops); stop() ends the worker
 * @param {string} [libraryUrl] - The URL of the bundle the worker loads; the tests give one that does not exist
 */
export function startNodeWorker(libraryUrl?: string): Promise<object>;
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
export function runBatchInWorkers(configs: object[], { threads, signal, onResult, firstIndex, workerUrl }: object): Promise<Array<object | Error>>;
/** Whether this build can start workers */
export const workersAvailable: true;
