/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2026 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

/**
 * Function to compile a formula into a function of its variables, without running any JavaScript from the text
 * @param {string} text - The formula, e.g. "1 + 0.1 * x" or "if(x < 2, 10, 1)"
 * @param {string[]} variables - The names of the variables, in the order of the arguments of the returned
 *  function, e.g. ["x", "y"]
 * @param {string} [label] - What the formula is for, e.g. "coefficient thermalConductivity", for the messages
 * @returns {(...values: number[]) => number} A function of the variables, in their order, that returns a number
 * @throws {FEAScriptError} INVALID_INPUT for a formula that is not valid, naming the position in the text
 */
export function compileFormula(text: string, variables: string[], label?: string): (...values: number[]) => number;
