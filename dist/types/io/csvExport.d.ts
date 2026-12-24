/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2027 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

/**
 * Function to convert a solve result to CSV text: one row per node with its coordinates and every result
 * field
 * @param {import("../types.js").PlotResult} result - The result of solve(), solveAsync() or
 *   FEAScriptWorker.solve()
 * @returns {string} The CSV text, to write to a file in Node.js with
 *   `fs.writeFileSync(path, resultToCsv(result))`. The header row is `node`, `x`, `y` (2D meshes only),
 *   then one column per named field, or `solution` for a result without named fields. With units set, each
 *   header gives its unit, e.g. `x [mm]` and `temperature [C]`. Rows end with a line feed, nodes are numbered
 *   from 0
 */
export function resultToCsv(result: import("../types.js").PlotResult): string;
/**
 * Function to download a solve result as a CSV file, in the browser
 * @param {import("../types.js").PlotResult} result - The result of solve(), solveAsync() or
 *   FEAScriptWorker.solve()
 * @param {string} [fileName] - The name of the downloaded file
 * @returns {void}
 */
export function downloadResultCsv(result: import("../types.js").PlotResult, fileName?: string): void;
