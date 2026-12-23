/**
 * Function to compute the dot product of two vectors, block by block (see above)
 * @param {Float64Array|Array} x - First vector
 * @param {Float64Array|Array} y - Second vector, of the same length
 * @returns {number} The dot product x · y
 */
export function blockedDot(x: Float64Array | any[], y: Float64Array | any[]): number;
/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2026 FEAScript
 * ════════════════════════════════════════════════════════════════
 */
/** Rows of one block of a sum; the threads of a solve own whole blocks */
export const reductionBlockSize: 4096;
