/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2026 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

// Internal imports
import { FEAScriptError } from "../utilities/errors.js";

/**
 * Function to quote a CSV cell when it contains a comma, a quote or a line break
 * @param {string} text - The cell text
 * @returns {string} The cell, quoted when needed
 */
function csvCell(text) {
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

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
export function resultToCsv(result) {
  // The coordinates are in mesh.nodes; a result built by hand may have only the deprecated nodesCoordinates
  const nodes = result?.mesh?.nodes;
  const x = nodes ? nodes.x : result?.nodesCoordinates?.nodesXCoordinates;
  if (!x || typeof x.length !== "number") {
    throw new FEAScriptError(
      "INVALID_INPUT",
      "The result has no node coordinates: give the result of solve(), with mesh.nodes.",
    );
  }
  const nodeCount = x.length;
  const y = nodes ? nodes.y : result.nodesCoordinates?.nodesYCoordinates;
  // A 1D result has no y coordinates (or an empty array)
  const hasY = Boolean(y) && y.length > 0;
  if (hasY && y.length !== nodeCount) {
    throw new FEAScriptError(
      "INVALID_INPUT",
      `The result has ${nodeCount} x coordinates but ${y.length} y coordinates.`,
    );
  }

  // With units, each header gives its unit, e.g. "x [mm]" and "temperature [C]"
  const withUnit = (name, unit) => (unit ? `${name} [${unit}]` : name);
  const lengthUnit = result.units?.length;
  const columns = [[withUnit("x", lengthUnit), x]];
  if (hasY) columns.push([withUnit("y", lengthUnit), y]);
  if (result.fields) {
    for (const [name, values] of Object.entries(result.fields)) {
      columns.push([withUnit(name, result.fieldInfo?.[name]?.unit), values]);
    }
  } else {
    columns.push(["solution", result.solutionVector]);
  }
  for (const [name, values] of columns) {
    if (!values || values.length !== nodeCount) {
      throw new FEAScriptError(
        "INVALID_INPUT",
        `Column "${name}" has ${values?.length ?? 0} values, but the mesh has ${nodeCount} nodes.`,
      );
    }
  }

  const lines = [["node", ...columns.map(([name]) => csvCell(name))].join(",")];
  for (let node = 0; node < nodeCount; node++) {
    lines.push([node, ...columns.map(([, values]) => values[node])].join(","));
  }
  return `${lines.join("\n")}\n`;
}

/**
 * Function to download a solve result as a CSV file, in the browser
 * @param {import("../types.js").PlotResult} result - The result of solve(), solveAsync() or
 *   FEAScriptWorker.solve()
 * @param {string} [fileName] - The name of the downloaded file
 * @returns {void}
 */
export function downloadResultCsv(result, fileName = "result.csv") {
  const csv = resultToCsv(result);
  if (
    typeof document === "undefined" ||
    typeof Blob === "undefined" ||
    typeof URL?.createObjectURL !== "function"
  ) {
    throw new FEAScriptError(
      "INVALID_INPUT",
      "downloadResultCsv works in the browser only. In Node.js, use resultToCsv.",
    );
  }
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
