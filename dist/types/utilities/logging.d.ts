/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2027 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

/**
 * Function to set the logging system level
 * @param {"none" | "basic" | "debug"} level - Logging level (none, basic, debug)
 */
export function logSystem(level: "none" | "basic" | "debug"): void;
/**
 * Function to get the current logging level, so that work run elsewhere (the workers of a batch) can log at it
 * @returns {string} "basic", "debug" or "none"
 */
export function getLogLevel(): string;
/**
 * Function to log debug messages - only logs if level is 'debug'
 * @param {string} message - Message to log
 */
export function debugLog(message: string): void;
/**
 * Function to log basic information - always logs
 * @param {string} message - Message to log
 */
export function basicLog(message: string): void;
/**
 * Function to log error messages
 * @param {string} message - Message to log
 */
export function errorLog(message: string): void;
/**
 * Function to log warning messages
 * @param {string} message - Message to log
 */
export function warnLog(message: string): void;
/**
 * Function to log a warning message the first time it is called with a given key, and never again
 * @param {string} key - Identifies the warning, e.g. "boundaryKey:0->bottom"
 * @param {string} message - Message to log
 */
export function warnOnce(key: string, message: string): void;
/**
 * Function to show the license notice, once per page load, Node.js run or worker. FEAScriptModel shows it, and so
 * does FEAScriptWorker in the page, as its worker starts its model without a word
 */
export function showLicenseNotice(): void;
/**
 * Function to forget the warnings shown by warnOnce, so that each is shown again. Used only by the tests, to
 * start each test from a clean state
 */
export function resetWarnOnce(): void;
