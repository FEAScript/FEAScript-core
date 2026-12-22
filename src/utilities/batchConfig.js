/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2026 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

// Internal imports
import { FEAScriptError } from "./errors.js";

// The config keys whose entries a run changes one by one: a run that gives coefficients { k } keeps the other
// coefficients of the model. Each entry is replaced whole, so a boundary condition of a run replaces the whole
// condition of that boundary. Every other key (model, geometry, mesh, nonlinear) is replaced whole
const mergedKeys = ["coefficients", "meshConfig", "boundaryConditions", "solver", "newton", "units"];

/**
 * Function to tell whether a value is a plain object (not an array, a typed array, a function or null)
 * @param {*} value - The value
 * @returns {boolean} True for a plain object
 */
function isPlainObject(value) {
  return value !== null && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype;
}

/**
 * Function to apply the changes of one run of a batch to the config object of the model
 * @param {object} base - The config object of the model, from toConfig()
 * @param {object} change - The changes of the run, in the form of a config object
 * @returns {object} The config object of the run (base is not changed)
 */
export function mergeRunConfig(base, change) {
  const config = { ...base };
  for (const [key, value] of Object.entries(change)) {
    config[key] =
      mergedKeys.includes(key) && isPlainObject(value) && isPlainObject(base[key])
        ? { ...base[key], ...value }
        : value;
  }
  // A domain is given either as a geometry with its mesh settings or as a mesh: a run that gives one drops the
  // other of the model
  if ("geometry" in change && !("mesh" in change)) delete config.mesh;
  if ("mesh" in change && !("geometry" in change)) {
    delete config.geometry;
    if (!("meshConfig" in change)) delete config.meshConfig;
  }
  return config;
}

/**
 * Function to list the values of a config object that only a function can hold (coefficients and the mesh size
 * given as functions). They cannot be sent to a worker with their surrounding variables
 * @param {object} config - The config object
 * @returns {string[]} The names of those values, e.g. ["coefficient k", "mesh size"]
 */
export function functionsInConfig(config) {
  const names = Object.entries(config.coefficients ?? {})
    .filter(([, value]) => typeof value === "function")
    .map(([name]) => `coefficient ${name}`);
  if (typeof config.meshConfig?.size === "function") names.push("mesh size");
  return names;
}

/**
 * Function to name the run of a batch in an error that it threw, keeping the error code
 * @param {*} error - The error of the run
 * @param {number} index - The index of the run in the list of runs
 * @returns {Error} A FEAScriptError (or an Error, for an error without a code) whose message starts with "Run i: "
 */
export function runError(error, index) {
  const prefix = `Run ${index}: `;
  const message = String(error?.message ?? error);
  if (!error?.code) {
    const plain = new Error(prefix + message);
    plain.cause = error;
    return plain;
  }
  const details = Array.isArray(error.details) ? error.details : [message];
  return new FEAScriptError(
    error.code,
    prefix + message,
    details.map((detail) => prefix + detail),
  );
}
