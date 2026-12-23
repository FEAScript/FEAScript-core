/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2026 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

/**
 * Function to start a module worker on a file of FEAScript. The worker imports the file from a small module of its
 * own, a Blob, so a file on another origin, such as a CDN, can be started too
 * @param {string} fileUrl - The URL of the worker file
 * @returns {Worker} The worker
 */
export function startModuleWorker(fileUrl: string): Worker;
/**
 * Function to wait until a worker is ready, failing at once when its file cannot be loaded. A bundler such as Vite
 * or webpack moves feascript.esm.js without the worker file beside it, and the worker then never answers
 * @param {Worker} worker - The worker
 * @param {Promise<*>} ready - Settles when the worker has answered
 * @param {string} fileUrl - The URL of the worker file, for the message
 * @param {string} advice - What to do about it, for the message
 * @returns {Promise<*>} The value of `ready`
 * @throws {FEAScriptError} WORKER_UNAVAILABLE, if the worker fails before it is ready
 */
export function untilStarted(worker: Worker, ready: Promise<any>, fileUrl: string, advice: string): Promise<any>;
