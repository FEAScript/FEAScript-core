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
 *  - Named arrays: every field by default, one field with the field option, "solution" without fields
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
  return text ? text.split(/\s+/).map(Number) : [];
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
  { elements: "triangles", elementOrder: "linear", size: 0.5, expectedCells: 32 },
  { elements: "triangles", elementOrder: "quadratic", size: 0.5, expectedCells: 32 },
];

for (const { expectedCells, ...meshConfig } of cases) {
  const model = new FEAScriptModel();
  model.setModelConfig("heatConduction");
  model.setGeometry({ rectangle: [width, height] });
  model.setMeshConfig(meshConfig);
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
  const label = `${meshConfig.elementOrder} ${meshConfig.elements}`;

  assert(vtp.startsWith('<?xml version="1.0"?>'), `${label}: emits XML header`);
  assert(numPoints === expectedPoints, `${label}: NumberOfPoints=${numPoints} matches ${expectedPoints}`);
  assert(
    numPolys === expectedCells && numLines === 0,
    `${label}: NumberOfPolys=${numPolys} matches ${expectedCells}`,
  );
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

function arrayNames(xml) {
  const pointData = xml.match(/<PointData[^>]*>([\s\S]*?)<\/PointData>/);
  return pointData ? [...pointData[1].matchAll(/Name="([^"]+)"/g)].map((match) => match[1]) : [];
}

function arrayValues(xml, name) {
  return readArray(xml, new RegExp(`<DataArray[^>]*Name="${name}"[^>]*>([^<]*)</DataArray>`));
}

{
  // Heat conduction: the array takes the name of its field
  const heat = new FEAScriptModel();
  heat.setModelConfig("heatConduction");
  heat.setGeometry({ rectangle: [1, 1] });
  heat.setMeshConfig({ elements: "quadrilaterals", elementOrder: "linear", divisions: [2, 2] });
  heat.addBoundaryCondition("left", { type: "constantTemperature", temperature: 100 });
  heat.addBoundaryCondition("right", { type: "constantTemperature", temperature: 20 });
  heat.setSolverMethod("lusolve");
  const vtp = await transformSolverOutputToVTP(heat, heat.solve());
  assert(
    arrayNames(vtp).join() === "temperature",
    `heat conduction: array named temperature (${arrayNames(vtp)})`,
  );
  assert(
    vtp.includes('<PointData Scalars="temperature">'),
    "heat conduction: temperature is the active scalar",
  );
}

{
  // Creeping flow: every field, with its name; the velocity magnitude stays the active one
  const wall = { type: "constantVelocity", u: 0, v: 0 };
  const flow = new FEAScriptModel({
    model: "creepingFlow",
    coefficients: { viscosity: 1 },
    geometry: { rectangle: [1, 1] },
    meshConfig: { elements: "quadrilaterals", elementOrder: "quadratic", divisions: [2, 2] },
    boundaryConditions: {
      left: wall,
      right: wall,
      bottom: wall,
      top: { type: "constantVelocity", u: 1, v: 0 },
    },
  });
  const flowResult = flow.solve();
  const nodes = flowResult.nodesCoordinates.nodesXCoordinates.length;

  const all = await transformSolverOutputToVTP(flow, flowResult);
  assert(
    arrayNames(all).join() === "velocityMagnitude,u,v,p",
    `creeping flow: one array per field (${arrayNames(all)})`,
  );
  assert(
    all.includes('<PointData Scalars="velocityMagnitude">'),
    "creeping flow: velocity magnitude is active",
  );
  for (const name of ["velocityMagnitude", "u", "v", "p"]) {
    const values = arrayValues(all, name);
    assert(
      values.length === nodes &&
        values.every(
          (value, i) => Math.abs(value - flowResult.fields[name][i]) < 1e-3 * (1 + Math.abs(value)),
        ),
      `creeping flow: ${name} array holds the field values`,
    );
  }

  const onlyP = await transformSolverOutputToVTP(flow, flowResult, null, { field: "p" });
  assert(arrayNames(onlyP).join() === "p", `creeping flow: field "p" writes only p (${arrayNames(onlyP)})`);
  assert(onlyP.includes('<PointData Scalars="p">'), 'creeping flow: field "p" is the active scalar');
}

{
  // Beam: deflection and rotation, exported along the line
  const beam = new FEAScriptModel({
    model: "eulerBernoulliBeam",
    coefficients: { EI: 2e6, q: -1000, c0: 0 },
    geometry: { line: 4 },
    meshConfig: { divisions: 4 },
    boundaryConditions: { 1: { type: "fixed" }, 5: { type: "force", force: -500 } },
  });
  const beamResult = beam.solve();
  const all = await transformSolverOutputToVTP(beam, beamResult, null, { mode: "line" });
  assert(arrayNames(all).join() === "w,theta", `beam: one array per field (${arrayNames(all)})`);
  assert(all.includes('<PointData Scalars="w">'), "beam: deflection is the active scalar");
  const theta = await transformSolverOutputToVTP(beam, beamResult, null, { mode: "line", field: "theta" });
  assert(
    arrayNames(theta).join() === "theta",
    `beam: field "theta" writes only theta (${arrayNames(theta)})`,
  );
}

{
  // A result without named fields keeps the name "solution"
  const plain = new FEAScriptModel();
  plain.setModelConfig("heatConduction");
  plain.setGeometry({ line: 1 });
  plain.setMeshConfig({ divisions: 2 });
  plain.addBoundaryCondition("left", { type: "constantTemperature", temperature: 0 });
  plain.addBoundaryCondition("right", { type: "constantTemperature", temperature: 1 });
  plain.setSolverMethod("lusolve");
  const { fields, ...withoutFields } = plain.solve();
  const vtp = await transformSolverOutputToVTP(plain, withoutFields, null, { mode: "line" });
  assert(
    arrayNames(vtp).join() === "solution",
    `result without fields: array named solution (${arrayNames(vtp)})`,
  );
}

basicLog(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
