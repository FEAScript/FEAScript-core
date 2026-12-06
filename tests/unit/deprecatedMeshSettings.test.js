/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.4.3 | https://feascript.com
 *  MIT License © 2023–2026 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

/**
 * Unit tests for the mesh settings of FEAScript 0.3, deprecated in 0.4.0 and kept working until 0.7.0 at
 * least, so that old scripts and CodePen pens still run
 *
 * The old settings are meshDimension, numElementsX, maxX, numElementsY and maxY in setMeshConfig, and the
 * boundary keys "0" to "3" (bottom, left, top, right; "0" and "1" are left and right for a line)
 *
 * Regression: a model written the old way gives the same solution and the same node coordinates as the same
 * model written the new way (setGeometry, divisions, boundary names), for a line, and for a rectangle with
 * linear and quadratic elements
 *
 * Deprecation warnings, which are printed only once per process (warnOnce):
 *  - The old mesh settings warn on the first model only, however many models use them
 *  - Each old boundary key warns once, also when several models use it
 *  - The model information of 0.3 (meshConfig with numElementsX) warns once
 *  - resetWarnOnce makes the warnings print again
 *  - The new form prints no deprecation warning
 *
 * Run: node tests/unit/deprecatedMeshSettings.test.js (or npm test)
 */

import { FEAScriptModel } from "../../src/FEAScript.js";
import { getModelMesh } from "../../src/mesh/meshUtils.js";
import { basicLog, errorLog, resetWarnOnce } from "../../src/utilities/logging.js";

basicLog("");
basicLog("================================");
basicLog("Unit tests: deprecated mesh settings");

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

// Run a function and return its result and the deprecation warnings it logged. The other warnings and the
// [INFO] messages are dropped
function capture(run) {
  const warnings = [];
  const { log, time, timeEnd } = console;
  Object.assign(console, {
    log(message, ...rest) {
      if (typeof message === "string" && /\[(WARN|INFO)\]/.test(message)) {
        if (message.includes("[WARN]") && message.includes("deprecated")) warnings.push(message);
      } else {
        log(message, ...rest);
      }
    },
    time() {},
    timeEnd() {},
  });
  try {
    return { result: run(), warnings };
  } finally {
    Object.assign(console, { log, time, timeEnd });
  }
}

const countWarnings = (warnings, text) => warnings.filter((warning) => warning.includes(text)).length;

// The same model written the old way and the new way. Each case gives the mesh in the form of FEAScript 0.3
// with its boundary conditions by numeric key, and the same in the new form with the boundary names
const temperature = (value) => ({ type: "constantTemperature", temperature: value });
const convection = { type: "convection", h: 2, ambientTemperature: 20 };
const cases = [
  {
    label: "a line of 8 linear elements",
    oldMesh: { meshDimension: "1D", elementOrder: "linear", numElementsX: 8, maxX: 2 },
    oldConditions: { 0: temperature(10), 1: convection },
    geometry: { line: 2 },
    meshConfig: { elements: "quadrilaterals", elementOrder: "linear", divisions: 8 },
    newConditions: { left: temperature(10), right: convection },
  },
  {
    label: "a rectangle of 6 × 3 linear elements",
    oldMesh: {
      meshDimension: "2D",
      elementOrder: "linear",
      numElementsX: 6,
      maxX: 3,
      numElementsY: 3,
      maxY: 1.5,
    },
    oldConditions: { 0: temperature(10), 1: { type: "symmetry" }, 2: convection, 3: temperature(40) },
    geometry: { rectangle: [3, 1.5] },
    meshConfig: { elements: "quadrilaterals", elementOrder: "linear", divisions: [6, 3] },
    newConditions: {
      bottom: temperature(10),
      left: { type: "symmetry" },
      top: convection,
      right: temperature(40),
    },
  },
  {
    label: "a rectangle of 4 × 2 quadratic elements",
    oldMesh: {
      meshDimension: "2D",
      elementOrder: "quadratic",
      numElementsX: 4,
      maxX: 4,
      numElementsY: 2,
      maxY: 2,
    },
    oldConditions: { 0: temperature(200), 1: { type: "symmetry" }, 2: convection, 3: temperature(200) },
    geometry: { rectangle: [4, 2] },
    meshConfig: { elements: "quadrilaterals", elementOrder: "quadratic", divisions: [4, 2] },
    newConditions: {
      bottom: temperature(200),
      left: { type: "symmetry" },
      top: convection,
      right: temperature(200),
    },
  },
];

// Build and solve a heat conduction model, written the old way or the new way
function solveCase(testCase, oldWay) {
  const model = new FEAScriptModel();
  model.setModelConfig("heatConduction", { thermalConductivity: 1.5, heatSource: 3 });
  if (oldWay) {
    model.setMeshConfig({ ...testCase.oldMesh });
    Object.entries(testCase.oldConditions).forEach(([key, condition]) => {
      model.addBoundaryCondition(key, condition);
    });
  } else {
    model.setGeometry(testCase.geometry);
    model.setMeshConfig(testCase.meshConfig);
    Object.entries(testCase.newConditions).forEach(([name, condition]) => {
      model.addBoundaryCondition(name, condition);
    });
  }
  return model.solve();
}

const sameArray = (a, b) => a.length === b.length && Array.from(a).every((value, i) => value === b[i]);

// Regression: the old way gives the same solution as the new way
{
  basicLog("");
  basicLog("[Regression: old settings and new settings]");

  cases.forEach((testCase) => {
    resetWarnOnce();
    const { result: oldResult } = capture(() => solveCase(testCase, true));
    const { result: newResult } = capture(() => solveCase(testCase, false));

    const oldNodes = oldResult.nodesCoordinates;
    const newNodes = newResult.nodesCoordinates;
    assert(
      sameArray(oldNodes.nodesXCoordinates, newNodes.nodesXCoordinates) &&
        sameArray(oldNodes.nodesYCoordinates ?? [], newNodes.nodesYCoordinates ?? []),
      `${testCase.label}: the old settings give the same nodes as the new settings`,
    );
    assert(
      oldResult.solutionVector.length > 0 && sameArray(oldResult.solutionVector, newResult.solutionVector),
      `${testCase.label}: the old settings give the same solution as the new settings (${oldResult.solutionVector.length} values)`,
    );
  });
}

// Warnings: printed only once
{
  basicLog("");
  basicLog("[Warnings: printed only once]");

  const [line, rectangle] = cases;

  // Several models written the old way, in one process
  resetWarnOnce();
  const first = capture(() => solveCase(rectangle, true));
  const second = capture(() => solveCase(rectangle, true));
  const third = capture(() => solveCase(line, true));
  assert(
    countWarnings(first.warnings, "setMeshConfig with meshDimension") === 1,
    "the old mesh settings warn the first time they are used",
  );
  assert(
    countWarnings(second.warnings, "setMeshConfig with meshDimension") === 0 &&
      countWarnings(third.warnings, "setMeshConfig with meshDimension") === 0,
    "the old mesh settings do not warn again for a second model, nor for a model of another size or dimension",
  );

  // The boundary keys: one warning for each, the first time only
  ["0", "1", "2", "3"].forEach((key) => {
    assert(
      countWarnings(first.warnings, `Boundary key "${key}" is deprecated`) === 1,
      `the boundary key "${key}" warns the first time it is used`,
    );
  });
  assert(
    first.warnings.length === 5 && second.warnings.length === 0,
    "the first model prints 5 deprecation warnings (the mesh and 4 boundary keys) and the second none",
  );
  // "0" is "bottom" for the rectangle and "left" for the line, and "1" is "left" and "right": the line uses
  // them with another meaning, so they warn again for it
  assert(
    countWarnings(third.warnings, 'Boundary key "0" is deprecated') === 1 &&
      countWarnings(third.warnings, 'use the boundary name "left"') === 1 &&
      countWarnings(third.warnings, 'use the boundary name "right"') === 1,
    "a key that stands for another boundary (the line: 0 = left, 1 = right) warns for its own meaning",
  );

  // resetWarnOnce makes them print again
  resetWarnOnce();
  const afterReset = capture(() => solveCase(rectangle, true));
  assert(
    afterReset.warnings.length === 5,
    "after resetWarnOnce the deprecation warnings are printed again, once each",
  );

  // The new form
  resetWarnOnce();
  const newForm = capture(() => solveCase(rectangle, false));
  assert(newForm.warnings.length === 0, "a model written the new way prints no deprecation warning");

  // The model information of FEAScript 0.3, as built by hand for the plots
  resetWarnOnce();
  const oldModelInformation = { meshConfig: { ...rectangle.oldMesh } };
  const meshCalls = capture(() => [
    getModelMesh(oldModelInformation),
    getModelMesh(oldModelInformation),
    getModelMesh(oldModelInformation),
  ]);
  assert(
    meshCalls.warnings.length === 1 &&
      meshCalls.warnings[0].includes("Model information with the mesh settings of FEAScript 0.3"),
    "the model information of 0.3 warns once, however many times its mesh is read",
  );
  assert(
    meshCalls.result.every((mesh) => mesh.nodes.x.length === 7 * 4),
    "the model information of 0.3 still gives the mesh (7 × 4 nodes)",
  );
}

basicLog("");
if (failed > 0) {
  errorLog(`${passed} passed, ${failed} failed.`);
} else {
  basicLog(`${passed} passed, ${failed} failed.`);
}
basicLog("================================");
if (failed > 0) process.exit(1);
