/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2027 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

// Sums whose result does not depend on the number of threads. A sum of floating-point numbers depends on the order
// in which they are added, so a dot product split among threads in a different way each time would change the
// solution by rounding. Here the entries are summed in fixed blocks of rows, and the block sums are added in order:
// a thread owns whole blocks, so one thread and any number of threads add the same numbers in the same order, and
// give the same result bit for bit (see threadPool.js)

/** Rows of one block of a sum; the threads of a solve own whole blocks */
export const reductionBlockSize = 4096;

/**
 * Function to compute the dot product of two vectors, block by block (see above)
 * @param {Float64Array|Array} x - First vector
 * @param {Float64Array|Array} y - Second vector, of the same length
 * @returns {number} The dot product x · y
 */
export function blockedDot(x, y) {
  const n = x.length;
  let total = 0;
  for (let start = 0; start < n; start += reductionBlockSize) {
    const end = Math.min(n, start + reductionBlockSize);
    let sum = 0;
    for (let i = start; i < end; i++) sum += x[i] * y[i];
    total += sum;
  }
  return total;
}
