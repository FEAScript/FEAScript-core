/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2026 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

/**
 * Function to apply the changes of one run of a batch to the config object of the model
 * @param {object} base - The config object of the model, from toConfig()
 * @param {object} change - The changes of the run, in the form of a config object
 * @returns {object} The config object of the run (base is not changed)
 */
export function mergeRunConfig(base: object, change: object): object;
/**
 * Function to list the values of a config object that only a function can hold (coefficients and the mesh size
 * given as functions). They cannot be sent to a worker with their surrounding variables
 * @param {object} config - The config object
 * @returns {string[]} The names of those values, e.g. ["coefficient k", "mesh size"]
 */
export function functionsInConfig(config: object): string[];
/**
 * Function to name the run of a batch in an error that it threw, keeping the error code
 * @param {*} error - The error of the run
 * @param {number} index - The index of the run in the list of runs
 * @returns {Error} A FEAScriptError (or an Error, for an error without a code) whose message starts with "Run i: "
 */
export function runError(error: any, index: number): Error;
