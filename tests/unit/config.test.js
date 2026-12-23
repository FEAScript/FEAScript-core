/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2026 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

/**
 * Unit tests for the config object of a whole model (setConfig, toConfig, new FEAScriptModel(config))
 *
 * Covers:
 *  - A config with a formula gives the same result as the builder methods with the same JavaScript function, for
 *    heat conduction, the nonlinear general form PDE (also the Newton iterations) and the Euler-Bernoulli beam
 *    (a number for EI, node numbers as keys, a list of conditions on one node)
 *  - toConfig gives back what setConfig took, also through JSON.stringify and JSON.parse
 *  - toConfig of a model built with the builder methods, deprecated array conditions given back as objects
 *  - toConfig({ json: true }) refuses function coefficients and a function mesh size
 *  - Formulas for the mesh size and for the nonlinear coefficients (with u), and a mesh as the domain
 *  - setConfig replaces everything set before
 *  - Each config problem throws INVALID_INPUT with its message, all problems at once
 *  - The worker path: the config sent as FEAScriptWorker sends it (function source, structured clone)
 *  - Units in a config: checked with the other problems, given back by toConfig
 *
 * Run: node tests/unit/config.test.js (or npm test)
 */

import { FEAScriptModel } from "../../src/FEAScript.js";
import { generateQuadrilateralMesh } from "../../src/mesh/structuredMesh.js";
import { version } from "../../src/version.js";
import { serializeFunctions, deserializeFunctions } from "../../src/workers/functionSerialization.js";
import { basicLog, logSystem } from "../../src/utilities/logging.js";

logSystem("none");
let passed = 0;
let failed = 0;

function assert(condition, message) {
  if (!condition) {
    // The logs are off during the solves, so failures are printed directly
    console.error(`[ERROR] FAIL: ${message}`);
    failed++;
  } else {
    passed++;
  }
}

// The error a function throws, or null
function errorOf(action) {
  try {
    action();
    return null;
  } catch (error) {
    return error;
  }
}

const heatConfig = {
  model: "heatConduction",
  coefficients: { thermalConductivity: "1 + 0.1 * x", heatSource: 0 },
  geometry: { rectangle: [1, 0.5] },
  meshConfig: { divisions: [8, 4] },
  boundaryConditions: {
    left: { type: "constantTemperature", temperature: 200 },
    right: { type: "convection", h: 1, ambientTemperature: 20 },
  },
  solver: { method: "lusolve" },
};

// A formula gives the same result as the builder methods with the same function
{
  const fromConfig = new FEAScriptModel(heatConfig).solve();
  const built = new FEAScriptModel();
  built.setModelConfig("heatConduction", {
    coefficientFunctions: { thermalConductivity: (x) => 1 + 0.1 * x, heatSource: 0 },
    solver: { method: "lusolve" },
  });
  built.setGeometry({ rectangle: [1, 0.5] });
  built.setMeshConfig({ divisions: [8, 4] });
  built.addBoundaryCondition("left", { type: "constantTemperature", temperature: 200 });
  built.addBoundaryCondition("right", { type: "convection", h: 1, ambientTemperature: 20 });
  const fromBuilders = built.solve();
  assert(
    fromConfig.fields.temperature.every((value, i) => value === fromBuilders.fields.temperature[i]),
    "heat conduction: a config with a formula gives the same temperatures as the builder methods",
  );
}

// The nonlinear general form PDE: formulas in x and u, and the newton settings, as the builder methods
{
  const fromConfig = new FEAScriptModel({
    model: "generalFormPDE",
    nonlinear: true,
    coefficients: { A: 1, B: "0.5 * x", C: 0, D: "u * u", dDdu: "2 * u" },
    geometry: { line: 1 },
    meshConfig: { elementOrder: "quadratic", divisions: 10 },
    boundaryConditions: { left: { type: "constantValue", value: 1 }, right: { type: "zeroGradient" } },
    newton: { maxIterations: 50, tolerance: 1e-8 },
  }).solve();
  const built = new FEAScriptModel();
  built.setModelConfig("generalFormPDE", {
    nonlinear: true,
    coefficientFunctions: {
      A: () => 1,
      B: (x) => 0.5 * x,
      C: () => 0,
      D: (x, u) => u * u,
      dDdu: (x, u) => 2 * u,
    },
    maxIterations: 50,
    tolerance: 1e-8,
  });
  built.setGeometry({ line: 1 });
  built.setMeshConfig({ elementOrder: "quadratic", divisions: 10 });
  built.addBoundaryCondition("left", { type: "constantValue", value: 1 });
  built.addBoundaryCondition("right", { type: "zeroGradient" });
  const fromBuilders = built.solve();
  assert(
    fromConfig.info.newton.iterations === fromBuilders.info.newton.iterations &&
      fromConfig.fields.u.every((value, i) => value === fromBuilders.fields.u[i]),
    `nonlinear general form PDE: a config gives the same u and Newton iterations as the builder methods (${fromConfig.info.newton.iterations} iterations)`,
  );
}

// The Euler-Bernoulli beam: a number for EI, node numbers as keys and a list of conditions on one node
{
  const fromConfig = new FEAScriptModel({
    model: "eulerBernoulliBeam",
    coefficients: { EI: 2e6, q: "-1000 * x", c0: 0 },
    geometry: { line: 4 },
    meshConfig: { divisions: 4 },
    boundaryConditions: {
      1: { type: "fixed" },
      3: { type: "spring", stiffness: 1e5 },
      5: [
        { type: "force", force: -500 },
        { type: "moment", moment: 200 },
      ],
    },
  }).solve();
  const built = new FEAScriptModel();
  built.setModelConfig("eulerBernoulliBeam", {
    coefficientFunctions: { EI: () => 2e6, q: (x) => -1000 * x, c0: () => 0 },
  });
  built.setGeometry({ line: 4 });
  built.setMeshConfig({ divisions: 4 });
  built.addBoundaryCondition(1, { type: "fixed" });
  built.addBoundaryCondition(3, { type: "spring", stiffness: 1e5 });
  built.addBoundaryCondition(5, [
    { type: "force", force: -500 },
    { type: "moment", moment: 200 },
  ]);
  const fromBuilders = built.solve();
  assert(
    ["w", "theta"].every((field) =>
      fromConfig.fields[field].every((value, i) => value === fromBuilders.fields[field][i]),
    ) && fromConfig.fields.w[4] !== 0,
    "Euler-Bernoulli beam: a config gives the same w and theta as the builder methods",
  );
}

// toConfig gives back what setConfig took, also through JSON
{
  const config = new FEAScriptModel(heatConfig).toConfig({ json: true });
  assert(
    JSON.stringify(config) === JSON.stringify({ formatVersion: 1, coreVersion: version, ...heatConfig }),
    "toConfig gives back the config, with formatVersion and coreVersion",
  );
  const reloaded = new FEAScriptModel(JSON.parse(JSON.stringify(config)));
  assert(
    JSON.stringify(reloaded.toConfig()) === JSON.stringify(config),
    "a config read back from JSON gives the same config",
  );
  const first = new FEAScriptModel(heatConfig).solve().fields.temperature;
  const second = reloaded.solve().fields.temperature;
  assert(
    first.every((value, i) => value === second[i]),
    "a config read back from JSON gives the same result",
  );
}

// toConfig of a model built with the builder methods
{
  const model = new FEAScriptModel();
  model.setModelConfig("generalFormPDE", {
    coefficientFunctions: { A: () => 1, B: () => 0, C: () => 0, D: () => 1 },
    maxIterations: 40,
  });
  model.setGeometry({ line: 1 });
  model.setMeshConfig({ divisions: 5 });
  model.addBoundaryCondition("left", { type: "constantValue", value: 0 });
  model.addBoundaryCondition("right", ["constantValue", 2]); // Deprecated array form
  const config = model.toConfig();
  assert(
    config.model === "generalFormPDE" &&
      JSON.stringify(config.geometry) === '{"line":1}' &&
      JSON.stringify(config.meshConfig) === '{"divisions":5}' &&
      typeof config.coefficients.D === "function" &&
      JSON.stringify(config.newton) === '{"maxIterations":40}',
    "toConfig of the builder methods gives the model, geometry, mesh settings, coefficients and newton",
  );
  assert(
    JSON.stringify(config.boundaryConditions) ===
      '{"left":{"type":"constantValue","value":0},"right":{"type":"constantValue","value":2}}',
    "toConfig gives the boundary conditions as objects, also those given in the array form",
  );
  const error = errorOf(() => model.toConfig({ json: true }));
  assert(
    error?.code === "INVALID_INPUT" &&
      error.details.length === 4 &&
      error.details[0].startsWith("Coefficient A"),
    `toConfig({ json: true }) names each function coefficient (got ${error?.details?.length} problems)`,
  );
  assert(
    errorOf(() => new FEAScriptModel().toConfig())?.code === "INVALID_INPUT",
    "toConfig of a model without a model name throws INVALID_INPUT",
  );
}

// Formulas for the mesh size and for the nonlinear coefficients, and a mesh as the domain
{
  const triangles = new FEAScriptModel({
    ...heatConfig,
    meshConfig: { elements: "triangles", size: "0.1 + 0.2 * x" },
  });
  const nodes = triangles.solve().mesh.nodes.x.length;
  const uniform = new FEAScriptModel({ ...heatConfig, meshConfig: { elements: "triangles", size: 0.1 } });
  assert(
    nodes > 0 && nodes < uniform.solve().mesh.nodes.x.length,
    `a mesh size formula that grows with x gives fewer nodes than its smallest value (${nodes} nodes)`,
  );
  assert(
    triangles.toConfig().meshConfig.size === "0.1 + 0.2 * x",
    "toConfig gives the mesh size formula back as text",
  );
  const functionSize = new FEAScriptModel({
    ...heatConfig,
    meshConfig: { elements: "triangles", size: () => 0.2 },
  });
  assert(
    errorOf(() => functionSize.toConfig({ json: true }))?.details?.[0]?.startsWith(
      "The mesh size is a function",
    ),
    "toConfig({ json: true }) refuses a mesh size function",
  );

  const nonlinear = new FEAScriptModel({
    model: "generalFormPDE",
    nonlinear: true,
    coefficients: { A: 1, B: 0, C: 0, D: "u * u", dDdu: "2 * u" },
    geometry: { line: 1 },
    meshConfig: { divisions: 20 },
    boundaryConditions: { left: { type: "constantValue", value: 1 }, right: { type: "zeroGradient" } },
    newton: { maxIterations: 100, tolerance: 1e-5 },
  }).solve();
  assert(
    nonlinear.info.newton.iterations > 1 && nonlinear.fields.u[0] === 1,
    "a nonlinear config solves with formulas in u and the newton settings",
  );

  const mesh = generateQuadrilateralMesh({ rectangle: [1, 0.5] }, { divisions: [8, 4] });
  const { geometry, meshConfig, ...rest } = heatConfig;
  const onMesh = new FEAScriptModel({ ...rest, mesh });
  const config = onMesh.toConfig();
  assert(
    config.mesh === onMesh.getMesh() && config.geometry === undefined && config.meshConfig === undefined,
    "a config with a mesh gives the mesh back, without a geometry",
  );
  const onGeometry = new FEAScriptModel(heatConfig).solve().fields.temperature;
  assert(
    onMesh.solve().fields.temperature.every((value, i) => value === onGeometry[i]),
    "a mesh as the domain gives the same result as the geometry it was made from",
  );
}

// setConfig replaces everything set before
{
  const model = new FEAScriptModel();
  model.setModelConfig("heatConduction", { solver: { method: "jacobi" }, maxIterations: 7 });
  model.setGeometry({ line: 1 });
  model.setMeshConfig({ divisions: 4 });
  model.addBoundaryCondition("left", { type: "constantTemperature", temperature: 1 });
  model.setConfig({
    model: "heatConduction",
    geometry: { rectangle: [1, 1] },
    meshConfig: { divisions: [2, 2] },
  });
  const config = model.toConfig();
  assert(
    config.boundaryConditions === undefined &&
      config.solver === undefined &&
      config.newton === undefined &&
      model.solverMethod === "lusolve",
    "setConfig leaves nothing of the model set before",
  );
}

// Each config problem throws INVALID_INPUT with its message
const configProblems = [
  [
    { model: "heatConductionScript", geometry: { line: 1 } },
    ['Config model "heatConductionScript" is a name of FEAScript 0.3; use "heatConduction".'],
  ],
  [{ model: "heat", geometry: { line: 1 } }, ['Config model "heat" is not known.']],
  [
    { model: "heatConduction", geometry: { line: 1 }, units: { length: "mm", force: "N", x: "m" }, foo: 1 },
    ["Unknown config key foo.", "Unknown quantity x.", "heatConduction has no quantity force."],
  ],
  [
    { model: "generalFormPDE", geometry: { line: 1 }, units: { length: "mm" } },
    ["generalFormPDE takes no units"],
  ],
  [
    { model: "heatConduction", formatVersion: 2, geometry: { line: 1 } },
    ["Config formatVersion 2 is not supported"],
  ],
  [{ model: "heatConduction" }, ["The config needs a domain"]],
  [
    {
      model: "heatConduction",
      geometry: { line: 1 },
      mesh: generateQuadrilateralMesh({ rectangle: [1, 1] }, { divisions: [2, 2] }),
    },
    ["The config has a mesh and a geometry or meshConfig"],
  ],
  [
    { model: "heatConduction", geometry: { line: 1 }, coefficients: { k: 1 } },
    ["Unknown coefficient k for heatConduction. Coefficients: thermalConductivity, heatSource."],
  ],
  [
    { model: "heatConduction", geometry: { line: 1 }, coefficients: { heatSource: [1] } },
    ["Coefficient heatSource must be a number, a formula as text or a function"],
  ],
  [
    { model: "frontPropagation", geometry: { line: 1 }, coefficients: { k: 1 } },
    ["Unknown coefficient k for frontPropagation. This model has no coefficients."],
  ],
  [
    { model: "heatConduction", geometry: { line: 1 }, nonlinear: "yes" },
    ["Config nonlinear must be true or false"],
  ],
  [
    { model: "heatConduction", geometry: { line: 1 }, newton: { steps: 3 } },
    ["Unknown newton option steps."],
  ],
  [
    {
      model: "heatConduction",
      geometry: { line: 1 },
      boundaryConditions: { left: ["constantTemperature", 1] },
    },
    ["Boundary condition for boundary left must be an object"],
  ],
  [
    {
      model: "heatConduction",
      geometry: { line: 1 },
      meshConfig: { divisions: 4 },
      coefficients: { thermalConductivity: "1 + y" },
    },
    [
      'The coefficient thermalConductivity "1 + y" is not valid: "y" is not a variable, function or constant of this formula (its variables are x) at position 5.',
    ],
  ],
  [
    { model: "heatConduction", geometry: { line: 1 }, meshConfig: { size: "0.1 +" } },
    ['The mesh size "0.1 +"'],
  ],
  [[1, 2], ["The config must be an object"]],
];
for (const [config, expectedStarts] of configProblems) {
  const error = errorOf(() => new FEAScriptModel(config));
  const details = error?.details ?? [];
  assert(
    error?.code === "INVALID_INPUT" &&
      details.length === expectedStarts.length &&
      expectedStarts.every((start, i) => details[i].startsWith(start)),
    `${expectedStarts[0]} (got ${details.join(" | ") || error})`,
  );
}

// A wrong value is shown as it was written: an array with its brackets, an object as JSON, never
// "[object Object]"
{
  const shown = [
    [
      { ...heatConfig, boundaryConditions: { left: ["constantTemperature", 1] } },
      'got ["constantTemperature",1].',
    ],
    [{ ...heatConfig, boundaryConditions: [{ left: 1 }] }, 'got [{"left":1}].'],
    [
      { ...heatConfig, model: { name: "heatConduction" } },
      'Config model {"name":"heatConduction"} is not known',
    ],
    [{ ...heatConfig, units: { length: { m: 1 } } }, 'got {"m":1}.'],
  ];
  for (const [config, expected] of shown) {
    const error = errorOf(() => new FEAScriptModel(config));
    assert(
      error?.message.includes(expected) && !error.message.includes("[object Object]"),
      `a wrong value is shown as written: ${expected} (got ${error?.message})`,
    );
  }
}

// The worker path: functions sent as source code, through a structured clone
{
  const config = {
    ...heatConfig,
    coefficients: { thermalConductivity: (x) => 1 + 0.1 * x, heatSource: "0" },
  };
  const received = deserializeFunctions(structuredClone(serializeFunctions(config)));
  const temperatures = new FEAScriptModel(received).solve().fields.temperature;
  const reference = new FEAScriptModel(heatConfig).solve().fields.temperature;
  assert(
    temperatures.every((value, i) => value === reference[i]),
    "a config sent as FEAScriptWorker sends it gives the same result",
  );
}

logSystem("basic");
basicLog("");
basicLog("================================");
basicLog(`Config object tests: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
