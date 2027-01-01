/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2027 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

/**
 * Unit tests for VTP XML export in Node.js (without loading vtk.js)
 *
 * Covers:
 *  - Linear and quadratic quadrilaterals and triangles: point counts, cell counts, and total area
 *  - A 1D heat conduction model exported with mode: "line"
 *
 * Run: node tests/unit/vtpExport.test.js (or npm test)
 */

import { FEAScriptModel } from "../../src/FEAScript.js";
import { transformSolverOutputToVTP } from "../../src/visualization/vtkPlot.js";
import { basicLog, errorLog } from "../../src/utilities/logging.js";

basicLog("");
basicLog("================================");
basicLog("Unit tests: VTP XML export");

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

function readAttr(xml, name) {
  const match = xml.match(new RegExp(`${name}="(\\d+)"`));
  return match ? Number(match[1]) : null;
}

function readArray(xml, pattern) {
  const match = xml.match(pattern);
  if (!match) return null;
  const text = match[1].trim();
  return text ? text.split(/\\s+/).map(Number) : [];
}

function totalPolygonArea(points, connectivity, offsets) {
  let area = 0;
  let start = 0;
  for (const end of offsets) {
    let signed = 0;
    const count = end - start;
    for (let i = 0; i < count; i++) {
      const a = connectivity[start + i] * 3;
      const b = connectivity[start + ((i + 1) % count)] * 3;
      signed += points[a] * points[b + 1] - points[b] * points[a + 1];
    }
    area += Math.abs(signed) / 2;
    start = end;
  }
  return area;
}

const width = 2;
const height = 1;
const cases = [
  { elements: "quadrilaterals", elementOrder: "linear", divisions: [4, 2], expectedCells: 8 },
  { elements: "quadrilaterals", elementOrder: "quadratic", divisions: [4, 2], expectedCells: 8 },
  { elements: "triangles", elementOrder: "linear", divisions: [4, 2], expectedCells: 16 },
  { elements: "triangles", elementOrder: "quadratic", divisions: [4, 2], expectedCells: 16 },
];

for (const { elements, elementOrder, divisions, expectedCells } of cases) {
  const model = new FEAScriptModel();
  model.setModelConfig("heatConduction");
  model.setGeometry({ rectangle: [width, height] });
  model.setMeshConfig({ elements, elementOrder, divisions });
  model.addBoundaryCondition("left", { type: "constantTemperature", temperature: 100 });
  model.addBoundaryCondition("right", { type: "constantTemperature", temperature: 20 });
  model.setSolverMethod("lusolve");
  const result = model.solve();

  const vtp = await transformSolverOutputToVTP(model, result);
  const numPoints = readAttr(vtp, "NumberOfPoints");
  const numPolys = readAttr(vtp, "NumberOfPolys");
  const numLines = readAttr(vtp, "NumberOfLines");
  const points = readArray(vtp, /<Points>\s*<DataArray[^>]*>([^<]*)<\/DataArray>\s*<\/Points>/);
  const connectivity = readArray(vtp, /<DataArray[^>]*Name="connectivity"[^>]*>([^<]*)<\/DataArray>/);
  const offsets = readArray(vtp, /<DataArray[^>]*Name="offsets"[^>]*>([^<]*)<\/DataArray>/);
  const expectedPoints = result.nodesCoordinates.nodesXCoordinates.length;
  const area = totalPolygonArea(points, connectivity, offsets);
  const label = `${elementOrder} ${elements}`;

  assert(vtp.startsWith('<?xml version="1.0"?>'), `${label}: emits XML header`);
  assert(numPoints === expectedPoints, `${label}: NumberOfPoints=${numPoints} matches ${expectedPoints}`);
  assert(numPolys === expectedCells && numLines === 0, `${label}: NumberOfPolys=${numPolys} matches ${expectedCells}`);
  assert(
    Math.abs(area - width * height) < 1e-5,
    `${label}: total cell area ${area} matches rectangle area ${width * height}`,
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

  const vtp = await transformSolverOutputToVTP(line, lineResult, null, { mode: "line" });
  const numPoints = readAttr(vtp, "NumberOfPoints");
  const numLines = readAttr(vtp, "NumberOfLines");
  const numPolys = readAttr(vtp, "NumberOfPolys");
  assert(numPoints === 5, `1D line: NumberOfPoints=${numPoints} matches 5`);
  assert(numLines === 4 && numPolys === 0, `1D line: NumberOfLines=${numLines}, NumberOfPolys=${numPolys}`);
  assert(vtp.includes("<Lines>") && vtp.includes("</Lines>"), "1D line: writes <Lines> topology");
}

basicLog(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
