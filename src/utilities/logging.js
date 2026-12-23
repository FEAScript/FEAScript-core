/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2026 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

// Global logging level
let currentLogLevel = "basic";

/**
 * Function to set the logging system level
 * @param {"none" | "basic" | "debug"} level - Logging level (none, basic, debug)
 */
export function logSystem(level) {
  if (level !== "none" && level !== "basic" && level !== "debug") {
    console.log(
      "%c[WARN] Invalid log level: " + level + ". Using basic instead. Allowed levels: none, basic, debug.",
      "color: #FFC107; font-weight: bold;",
    ); // Yellow for warnings
    currentLogLevel = "basic";
  } else {
    currentLogLevel = level;
    basicLog(`Log level set to: ${level}`);
  }
}

/**
 * Function to get the current logging level, so that work run elsewhere (the workers of a batch) can log at it
 * @returns {string} "basic", "debug" or "none"
 */
export function getLogLevel() {
  return currentLogLevel;
}

/**
 * Function to log debug messages - only logs if level is 'debug'
 * @param {string} message - Message to log
 */
export function debugLog(message) {
  if (currentLogLevel === "debug") {
    console.log("%c[DEBUG] " + message, "color: #2196F3; font-weight: bold;");
  }
}

/**
 * Function to log basic information - always logs
 * @param {string} message - Message to log
 */
export function basicLog(message) {
  if (currentLogLevel === "basic" || currentLogLevel === "debug") {
    console.log("%c[INFO] " + message, "color: #4CAF50; font-weight: bold;");
  }
}

/**
 * Function to log error messages
 * @param {string} message - Message to log
 */
export function errorLog(message) {
  console.log("%c[ERROR] " + message, "color: #F44336; font-weight: bold;");
}

/**
 * Function to log warning messages
 * @param {string} message - Message to log
 */
export function warnLog(message) {
  console.log("%c[WARN] " + message, "color: #FF9800; font-weight: bold;");
}

// Keys of the warnings shown by warnOnce, so that each is shown once per page load or Node.js run
const shownWarnings = new Set();

/**
 * Function to log a warning message the first time it is called with a given key, and never again
 * @param {string} key - Identifies the warning, e.g. "boundaryKey:0->bottom"
 * @param {string} message - Message to log
 */
export function warnOnce(key, message) {
  if (shownWarnings.has(key)) return;
  shownWarnings.add(key);
  warnLog(message);
}

/**
 * Function to show the license notice, once per page load, Node.js run or worker. FEAScriptModel shows it, and so
 * does FEAScriptWorker in the page, as its worker starts its model without a word
 */
export function showLicenseNotice() {
  warnOnce(
    "license",
    "FEAScript is provided “as is” without any warranty. The authors are not responsible for any damages or losses that may result from using the software. See the license for more details: https://github.com/FEAScript/FEAScript-core/blob/main/LICENSE",
  );
}

/**
 * Function to forget the warnings shown by warnOnce, so that each is shown again. Used only by the tests, to
 * start each test from a clean state
 */
export function resetWarnOnce() {
  shownWarnings.clear();
}
