/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2026 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

/**
 * Unit tests for the CSV export of a result (resultToCsv, downloadResultCsv)
 *
 * Covers:
 *  - A solved 2D heat conduction problem: the CSV read back gives the node coordinates and the solution
 *  - A solved 1D problem (no y column) and a result with named fields (one column per field)
 *  - Header quoting, and input errors (missing coordinates, a column of the wrong length)
 *  - Writing the text to a file in Node.js and reading it back; the browser download refused outside a
 *    browser
 *
 * Run: node tests/unit/csvExport.test.js (or npm test)
 */

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { FEAScriptModel } from "../../src/FEAScript.js";
import { resultToCsv, downloadResultCsv } from "../../src/io/csvExport.js";
import { transformSolverOutputToMLBuffers } from "../../src/visualization/vtkPlot.js";
import { FEAScriptError } from "../../src/utilities/errors.js";
import { basicLog, errorLog } from "../../src/utilities/logging.js";

basicLog("");
basicLog("================================");
basicLog("Unit tests: CSV export of a result");

let passed = 0;
let failed = 0;

function assert(condition, message) {
  if (!condition) {
    errorLog(`FAIL: ${message}`);
    failed++;
  } else {
    basicLog(`PASS: ${message}`);
    passed++;
  }
}

function throwsInvalidInput(callback) {
  try {
    callback();
  } catch (error) {
    return error instanceof FEAScriptError && error.code === "INVALID_INPUT";
  }
  return false;
}

// Parse the CSV text back to a header and numeric rows
function parse(csv) {
  const lines = csv.split("\n");
  const last = lines.pop();
  const [header, ...rows] = lines;
  return { header, rows: rows.map((row) => row.split(",").map(Number)), endsWithLineFeed: last === "" };
}

// A solved 2D heat conduction problem: T = 100 on the left, 20 on the right, insulated top and bottom
const model = new FEAScriptModel();
model.setModelConfig("heatConduction");
model.setGeometry({ rectangle: [2, 1] });
model.setMeshConfig({ elements: "quadrilaterals", elementOrder: "linear", divisions: [4, 2] });
model.addBoundaryCondition("left", { type: "constantTemperature", temperature: 100 });
model.addBoundaryCondition("right", { type: "constantTemperature", temperature: 20 });
model.setSolverMethod("lusolve");
const result = model.solve();

{
  const { header, rows, endsWithLineFeed } = parse(resultToCsv(result));
  const { x: nodesXCoordinates, y: nodesYCoordinates } = result.mesh.nodes;
  assert(header === "node,x,y,temperature", `2D result header is node,x,y,temperature (got ${header})`);
  assert(rows.length === nodesXCoordinates.length, "one row per node");
  assert(endsWithLineFeed, "the text ends with a line feed");
  assert(
    rows.every(
      (row, i) =>
        row[0] === i &&
        row[1] === nodesXCoordinates[i] &&
        row[2] === nodesYCoordinates[i] &&
        row[3] === result.fields.temperature[i],
    ),
    "every row reads back to the node number, coordinates and temperature of the result, exactly",
  );
  const temperatures = rows.map((row) => row[3]);
  assert(
    Math.min(...temperatures) > 19.999 && Math.max(...temperatures) < 100.001,
    "the exported temperatures lie between the two boundary values",
  );
}

{
  const line = new FEAScriptModel();
  line.setModelConfig("heatConduction");
  line.setGeometry({ line: 1 });
  line.setMeshConfig({ divisions: 4 });
  line.addBoundaryCondition("left", { type: "constantTemperature", temperature: 0 });
  line.addBoundaryCondition("right", { type: "constantTemperature", temperature: 1 });
  line.setSolverMethod("lusolve");
  const lineResult = line.solve();
  const { header, rows } = parse(resultToCsv(lineResult));
  assert(header === "node,x,temperature", `1D result has no y column (got ${header})`);
  assert(rows.length === 5 && rows.every((row) => row.length === 3), "a 1D mesh of 4 divisions has 5 rows");
  assert(
    rows.every((row) => Math.abs(row[2] - row[1]) < 1e-9),
    "the 1D solution T = x is exported against x",
  );
}

{
  const fieldsResult = {
    nodesCoordinates: { nodesXCoordinates: [0, 1, 2], nodesYCoordinates: [0, 0, 1] },
    solutionVector: new Float64Array(6),
    fields: { u: Float64Array.of(1, 2, 3), "p, kPa": Float64Array.of(4, 5, 6) },
  };
  const csv = resultToCsv(fieldsResult);
  assert(
    csv === 'node,x,y,u,"p, kPa"\n0,0,0,1,4\n1,1,0,2,5\n2,2,1,3,6\n',
    "named fields give one column each, and a header with a comma is quoted",
  );
}

assert(
  throwsInvalidInput(() => resultToCsv({ solutionVector: new Float64Array(2) })),
  "a result without node coordinates throws INVALID_INPUT",
);
assert(
  throwsInvalidInput(() =>
    resultToCsv({ nodesCoordinates: { nodesXCoordinates: [0, 1, 2] }, solutionVector: new Float64Array(2) }),
  ),
  "a solution with the wrong number of values throws INVALID_INPUT",
);
assert(
  throwsInvalidInput(() =>
    resultToCsv({
      nodesCoordinates: { nodesXCoordinates: [0, 1], nodesYCoordinates: [0] },
      solutionVector: new Float64Array(2),
    }),
  ),
  "y coordinates of the wrong length throw INVALID_INPUT",
);

{
  // The coordinates come from mesh.nodes: a result without the deprecated nodesCoordinates exports the same, and
  // mesh.nodes is used when the two differ
  const { nodesCoordinates, ...withoutDeprecated } = result;
  assert(
    nodesCoordinates && resultToCsv(withoutDeprecated) === resultToCsv(result),
    "a result without nodesCoordinates exports the same CSV, from mesh.nodes",
  );
  const moved = {
    ...result,
    mesh: {
      ...result.mesh,
      nodes: { x: result.mesh.nodes.x.map((x) => x + 10), y: result.mesh.nodes.y, z: null },
    },
  };
  assert(
    parse(resultToCsv(moved)).rows.every((row, i) => row[1] === result.mesh.nodes.x[i] + 10),
    "mesh.nodes is used before nodesCoordinates",
  );
  const lineResult = {
    mesh: { nodes: { x: [0, 0.5, 1], y: null, z: null } },
    fields: { temperature: [1, 2, 3] },
    fieldInfo: { temperature: { unit: "C" } },
    units: { length: "mm" },
  };
  assert(
    resultToCsv(lineResult) === "node,x [mm],temperature [C]\n0,0,1\n1,0.5,2\n2,1,3\n",
    "a 1D result with mesh.nodes.y null has no y column, and the headers give the units",
  );
}

{
  // A result built by hand, without named fields, exports its solution vector as "solution"
  const handBuilt = { solutionVector: [5, 6], nodesCoordinates: { nodesXCoordinates: [0, 1] } };
  assert(
    resultToCsv(handBuilt) === "node,x,solution\n0,0,5\n1,1,6\n",
    "a result without named fields exports its solution vector as the solution column",
  );
}

{
  const directory = mkdtempSync(join(tmpdir(), "feascript-csv-"));
  try {
    const file = join(directory, "result.csv");
    writeFileSync(file, resultToCsv(result));
    const { header, rows } = parse(readFileSync(file, "utf8"));
    assert(
      header === "node,x,y,temperature" && rows.length === result.solutionVector.length,
      "the CSV written to a file reads back with the header and one row per node",
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

{
  // The machine learning buffers of a 1D result: y counts as 0. They threw a TypeError, as the result has no y
  const line = new FEAScriptModel();
  line.setModelConfig("heatConduction");
  line.setGeometry({ line: 1 });
  line.setMeshConfig({ divisions: 4 });
  line.addBoundaryCondition("left", { type: "constantTemperature", temperature: 0 });
  line.addBoundaryCondition("right", { type: "constantTemperature", temperature: 1 });
  line.setSolverMethod("lusolve");
  const buffers = transformSolverOutputToMLBuffers(line.solve());
  assert(
    buffers.featuresShape.join() === "5,3" &&
      Array.from(buffers.features.slice(0, 6)).join() === "0,0,0,0.25,0,0.25" &&
      Array.from(buffers.labels).join() === "0,0.25,0.5,0.75,1",
    "the machine learning buffers of a 1D result give x, 0 and the temperature of each node",
  );
  assert(
    throwsInvalidInput(() => transformSolverOutputToMLBuffers({})),
    "machine learning buffers of a result without coordinates throw INVALID_INPUT",
  );
}

assert(
  throwsInvalidInput(() => downloadResultCsv(result)),
  "downloadResultCsv outside a browser throws INVALID_INPUT",
);

basicLog(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
