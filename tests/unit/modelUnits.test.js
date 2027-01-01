/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2027 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

/**
 * Unit tests for the units of a model (setUnits, the units key of a config)
 *
 * Covers:
 *  - Heat conduction gives the same temperatures in m and mm, and in K, °C and °F, with functions and formulas
 *  - The Euler-Bernoulli beam gives the same deflections and rotations in m, N and rad as in mm, kN and deg
 *  - Creeping flow gives the same velocities and pressures in SI as in mm, mm/s, cP and mPa
 *  - The structural plate gives the same displacements in SI as in mm and MPa, with coefficients that vary with the
 *    position, and those of the book in inches and psi
 *  - The mesh, the fields and the CSV headers are in the user's units; fieldInfo and result.units give them
 *  - A model without units gives the same numbers as before, with no unit reported
 *  - Units the model cannot take (a quantity it does not have, the models without units) throw INVALID_INPUT
 *  - A conductivity or viscosity that is not given is 1 in the unit set for it
 *  - setUnits(null) removes the units; toConfig gives them back; the worker path keeps them
 *
 * Run: node tests/unit/modelUnits.test.js (or npm test)
 */

import { FEAScriptModel } from "../../src/FEAScript.js";
import { resultToCsv } from "../../src/io/csvExport.js";
import { FEAScriptError } from "../../src/utilities/errors.js";
import { basicLog, errorLog, logSystem } from "../../src/utilities/logging.js";

basicLog("");
basicLog("================================");
basicLog("Unit tests: units of a model");
logSystem("none");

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

// The largest difference between two arrays, relative to the largest value of the first
const relativeDifference = (a, b) => {
  const scale = Math.max(...Array.from(a, Math.abs));
  return Math.max(...Array.from(a, (value, i) => Math.abs(value - b[i]))) / scale;
};
const errorOf = (action) => {
  try {
    action();
    return null;
  } catch (error) {
    return error;
  }
};

// Heat conduction: a plate with a conductivity that varies with x, a fixed temperature and convection
const heat = ({ units, width, conductivity, temperatures, h }) =>
  new FEAScriptModel({
    model: "heatConduction",
    coefficients: { thermalConductivity: conductivity, heatSource: 0 },
    geometry: { rectangle: [width, width / 2] },
    meshConfig: { divisions: [8, 4] },
    boundaryConditions: {
      left: { type: "constantTemperature", temperature: temperatures[0] },
      right: { type: "convection", h, ambientTemperature: temperatures[1] },
    },
    ...(units && { units }),
  }).solve();

const kelvin = heat({ width: 1, conductivity: (x) => 1 + 0.1 * x, temperatures: [473.15, 293.15], h: 10 });
{
  const millimetres = heat({
    units: { length: "mm" },
    width: 1000,
    conductivity: (x) => 1 + 0.0001 * x,
    temperatures: [473.15, 293.15],
    h: 10,
  });
  assert(
    relativeDifference(kelvin.fields.temperature, millimetres.fields.temperature) < 1e-12,
    "heat conduction: the same temperatures in m and in mm (a function of x in mm)",
  );
  assert(
    Math.max(...millimetres.mesh.nodes.x) === 1000 &&
      Math.max(...millimetres.nodesCoordinates.nodesXCoordinates) === 1000,
    "the mesh of the result is in the user's length unit",
  );
  assert(
    millimetres.fieldInfo.temperature.unit === "K" &&
      millimetres.units.length === "mm" &&
      millimetres.units.thermalConductivity === "W/(m*K)",
    "fieldInfo and result.units give the unit set, or SI for a quantity not named",
  );

  const celsius = heat({
    units: { length: "mm", temperature: "C" },
    width: 1000,
    conductivity: "1 + 0.0001 * x",
    temperatures: [200, 20],
    h: 10,
  });
  assert(
    relativeDifference(
      kelvin.fields.temperature.map((t) => t - 273.15),
      celsius.fields.temperature,
    ) < 1e-12 && celsius.fieldInfo.temperature.unit === "C",
    "heat conduction: the same temperatures in °C as in K, with a formula of x in mm",
  );

  const fahrenheit = heat({
    units: { temperature: "F", thermalConductivity: "W/(m*F)", heatTransferCoefficient: "W/(m^2*F)" },
    width: 1,
    conductivity: (x) => ((1 + 0.1 * x) * 5) / 9,
    temperatures: [392, 68],
    h: (10 * 5) / 9,
  });
  assert(
    relativeDifference(
      kelvin.fields.temperature.map((t) => (t - 273.15) * 1.8 + 32),
      fahrenheit.fields.temperature,
    ) < 1e-12,
    "heat conduction: the same temperatures in °F, with a conductivity and h per °F",
  );

  const perMillimetre = heat({
    units: { length: "mm", thermalConductivity: "W/(mm*K)", heatTransferCoefficient: "W/(mm^2*K)" },
    width: 1000,
    conductivity: (x) => (1 + 0.0001 * x) / 1000,
    temperatures: [473.15, 293.15],
    h: 1e-5,
  });
  assert(
    relativeDifference(kelvin.fields.temperature, perMillimetre.fields.temperature) < 1e-12,
    "heat conduction: the same temperatures with a conductivity in W/(mm*K)",
  );

  const csv = resultToCsv(celsius).split("\n")[0];
  assert(csv === "node,x [mm],y [mm],temperature [C]", `the CSV headers give the units (got ${csv})`);
}

// A model without units: the same numbers as before, and no unit
{
  assert(
    kelvin.units === null && kelvin.fieldInfo.temperature.unit === null,
    "without units, result.units and fieldInfo.unit are null",
  );
  const model = new FEAScriptModel({
    model: "heatConduction",
    geometry: { line: 1 },
    meshConfig: { divisions: 4 },
    boundaryConditions: {
      left: { type: "constantTemperature", temperature: 0 },
      right: { type: "constantTemperature", temperature: 1 },
    },
    units: { length: "mm" },
    solver: { method: "lusolve" }, // Exact to rounding in either unit, unlike an iterative solver
  });
  const withUnits = model.solve().fields.temperature;
  model.setUnits(null);
  const result = model.solve();
  assert(
    result.units === null && result.fields.temperature.every((t, i) => t === withUnits[i]),
    "setUnits(null) removes the units",
  );
}

// The Euler-Bernoulli beam: a cantilever with a distributed load, a force and a moment at the free end
{
  const beam = (units, length, EI, q, force, moment) =>
    new FEAScriptModel({
      model: "eulerBernoulliBeam",
      coefficients: { EI, q },
      geometry: { line: length },
      meshConfig: { divisions: 4 },
      boundaryConditions: {
        1: { type: "fixed" },
        5: [
          { type: "force", force },
          { type: "moment", moment },
        ],
      },
      ...(units && { units }),
    }).solve();
  const si = beam(null, 4, 2e6, (x) => -1000 * x, -500, 200);
  const engineering = beam(
    {
      length: "mm",
      force: "kN",
      moment: "kN*m",
      bendingStiffness: "kN*m^2",
      distributedLoad: "kN/m",
      angle: "deg",
    },
    4000,
    2000,
    (x) => -x / 1000,
    -0.5,
    0.2,
  );
  assert(
    relativeDifference(
      si.fields.w.map((w) => w * 1000),
      engineering.fields.w,
    ) < 1e-12 &&
      relativeDifference(
        si.fields.theta.map((theta) => (theta * 180) / Math.PI),
        engineering.fields.theta,
      ) < 1e-12 &&
      Math.abs(engineering.fields.w[4]) > 1,
    "beam: the same deflection in mm and rotation in deg as in m and rad",
  );
  assert(
    engineering.fieldInfo.w.unit === "mm" && engineering.fieldInfo.theta.unit === "deg",
    "beam: w and theta give their units",
  );
}

// Creeping flow: a lid-driven cavity
{
  const cavity = (units, side, lidVelocity, viscosity) =>
    new FEAScriptModel({
      model: "creepingFlow",
      coefficients: { viscosity },
      geometry: { rectangle: [side, side] },
      meshConfig: { elementOrder: "quadratic", divisions: [6, 6] },
      boundaryConditions: {
        top: { type: "constantVelocity", u: lidVelocity, v: 0 },
        left: { type: "constantVelocity", u: 0, v: 0 },
        right: { type: "constantVelocity", u: 0, v: 0 },
        bottom: { type: "constantVelocity", u: 0, v: 0 },
      },
      ...(units && { units }),
    }).solve();
  const si = cavity(null, 0.01, 0.002, 0.001);
  const small = cavity({ length: "mm", velocity: "mm/s", viscosity: "cP", pressure: "mPa" }, 10, 2, 1);
  assert(
    relativeDifference(
      si.fields.u.map((u) => u * 1000),
      small.fields.u,
    ) < 1e-12 &&
      relativeDifference(
        si.fields.p.map((p) => p * 1000),
        small.fields.p,
      ) < 1e-12,
    "creeping flow: the same velocities and pressures in mm/s and mPa as in SI",
  );
}

// The structural plate: held on the left, pulled on the right and moved at the top
{
  const plate = ({ units, size, divisions, coefficients, load, displacement }) =>
    new FEAScriptModel({
      model: "structuralPlate",
      coefficients,
      geometry: { rectangle: size },
      meshConfig: { elements: "quadrilaterals", divisions },
      boundaryConditions: {
        left: { type: "fixed" },
        right: { type: "edgeLoad", ...load },
        ...(displacement && { top: { type: "constantDisplacement", ...displacement } }),
      },
      ...(units && { units }),
      solver: { method: "lusolve" }, // Exact to rounding in either unit, unlike an iterative solver
    }).solve();
  const si = plate({
    size: [2, 1],
    divisions: [4, 2],
    coefficients: {
      E: (x) => (200 + x) * 1e9,
      nu: (x) => 0.2 + 0.1 * x,
      thickness: (x, y) => 0.01 + 0.002 * y,
    },
    load: { px: 1000, py: -500 },
    displacement: { u: 1e-5, v: 2e-5 },
  });
  const millimetre = plate({
    units: { length: "mm", youngsModulus: "MPa", distributedLoad: "N/mm", stress: "kPa" },
    size: [2000, 1000],
    divisions: [4, 2],
    coefficients: { E: (x) => 200e3 + x, nu: (x) => 0.2 + 0.0001 * x, thickness: (x, y) => 10 + 0.002 * y },
    load: { px: 1, py: -0.5 },
    displacement: { u: 0.01, v: 0.02 },
  });
  assert(
    ["u", "v", "displacementMagnitude"].every(
      (name) =>
        relativeDifference(
          si.fields[name].map((value) => value * 1000),
          millimetre.fields[name],
        ) < 1e-12,
    ),
    "structural plate: the same displacements in mm, with E in MPa and the load in N/mm, as in SI",
  );
  assert(
    ["u", "v", "displacementMagnitude"].every((name) => millimetre.fieldInfo[name].unit === "mm") &&
      millimetre.units.youngsModulus === "MPa" &&
      si.units === null,
    "structural plate: the displacements give their unit",
  );
  const stressNames = ["sigmaX", "sigmaY", "sigmaXY"];
  const inKilo = (values) => values.map((value) => value / 1000); // Pa to kPa
  assert(
    stressNames.every(
      (name) =>
        relativeDifference(inKilo(si.fields[name]), millimetre.fields[name]) < 1e-12 &&
        relativeDifference(inKilo(si.elementStresses[name]), millimetre.elementStresses[name]) < 1e-12 &&
        millimetre.fieldInfo[name].unit === "kPa",
    ) && millimetre.units.stress === "kPa",
    "structural plate: the same stresses in kPa as in Pa, at the nodes and at the element centres",
  );
  assert(
    ["x", "y"].every(
      (name) =>
        relativeDifference(
          si.elementStresses[name].map((value) => value * 1000),
          millimetre.elementStresses[name],
        ) < 1e-12,
    ),
    "structural plate: the element centres are in mm",
  );

  // Example 10.1 of Reddy with the numbers of the book: Table 10.1, one rectangle, at the corner (120, 0)
  const book = plate({
    units: { length: "in", youngsModulus: "psi", distributedLoad: "lbf/in" },
    size: [120, 160],
    divisions: [1, 1],
    coefficients: { E: 30e6, nu: 0.25, thickness: 0.036 },
    load: { px: 10, py: 0 },
  });
  const corner = book.mesh.nodes.x.findIndex((x, i) => x === 120 && book.mesh.nodes.y[i] === 0);
  assert(
    Math.abs(book.fields.u[corner] - 10.853e-4) < 0.0005e-4 &&
      Math.abs(book.fields.v[corner] - 2.3256e-4) < 0.00005e-4,
    `structural plate: the displacements of the book in inches (got ${book.fields.u[corner]}, ${book.fields.v[corner]})`,
  );

  const withVelocity = errorOf(() =>
    plate({
      units: { velocity: "mm/s" },
      size: [1, 1],
      divisions: [1, 1],
      coefficients: { E: 1, nu: 0.3, thickness: 1 },
      load: { px: 1, py: 0 },
    }),
  );
  assert(
    withVelocity?.code === "INVALID_INPUT" &&
      withVelocity.message.includes("structuralPlate has no quantity velocity"),
    `structural plate: a velocity unit is refused (got ${withVelocity?.message})`,
  );
}

// Units the model cannot take
{
  const model = new FEAScriptModel({
    model: "heatConduction",
    geometry: { line: 1 },
    meshConfig: { divisions: 2 },
    boundaryConditions: { left: { type: "constantTemperature", temperature: 0 } },
  });
  model.setUnits({ force: "N", length: "mm" });
  const error = errorOf(() => model.solve());
  assert(
    error instanceof FEAScriptError &&
      error.code === "INVALID_INPUT" &&
      error.message.startsWith("heatConduction has no quantity force. Its quantities: length, temperature,"),
    `a quantity the model does not have is refused at the solve (got ${error?.message})`,
  );
  for (const modelName of ["generalFormPDE", "frontPropagation"]) {
    const pde = new FEAScriptModel();
    pde.setModelConfig(modelName);
    pde.setGeometry({ line: 1 });
    pde.setMeshConfig({ divisions: 2 });
    pde.addBoundaryCondition("left", { type: "constantValue", value: 0 });
    pde.setUnits({ length: "mm" });
    assert(
      errorOf(() => pde.solve())?.details?.some((problem) =>
        problem.startsWith(`${modelName} takes no units`),
      ),
      `${modelName} takes no units`,
    );
  }
  assert(
    errorOf(() => model.setUnits({ length: "kg" }))?.message?.includes("has the wrong dimension") &&
      model.units.length === "mm",
    "setUnits checks the units at once and keeps the units set before when they are not valid",
  );
}

// toConfig gives the units back, and a config sent as the worker sends it keeps them
{
  const config = {
    model: "heatConduction",
    geometry: { line: 100 },
    meshConfig: { divisions: 4 },
    boundaryConditions: {
      left: { type: "constantTemperature", temperature: 20 },
      right: { type: "constantTemperature", temperature: 80 },
    },
    units: { length: "mm", temperature: "C" },
  };
  const model = new FEAScriptModel(config);
  const saved = model.toConfig({ json: true });
  assert(
    JSON.stringify(saved.units) === JSON.stringify(config.units),
    "toConfig gives the units back as they were given",
  );
  const copy = new FEAScriptModel(structuredClone(JSON.parse(JSON.stringify(saved))));
  const original = model.solve().fields.temperature;
  assert(
    copy.solve().fields.temperature.every((t, i) => t === original[i]) &&
      copy.solve().units.temperature === "C",
    "a config with units gives the same result after JSON and a structured clone",
  );
}

// A coefficient that is not given is 1 in the user's unit, as written out
{
  const heat = (coefficients) =>
    new FEAScriptModel({
      model: "heatConduction",
      geometry: { line: 10 },
      meshConfig: { divisions: 4 },
      ...(coefficients && { coefficients }),
      boundaryConditions: {
        left: { type: "constantTemperature", temperature: 20 },
        right: { type: "convection", h: 0.1, ambientTemperature: 80 },
      },
      units: { length: "mm", thermalConductivity: "W/(mm*K)", heatTransferCoefficient: "W/(mm^2*K)" },
    }).solve().fields.temperature;
  const given = heat({ thermalConductivity: 1 });
  assert(
    heat(null).every((t, i) => t === given[i]) && heat({ heatSource: 0 }).every((t, i) => t === given[i]),
    "a conductivity that is not given is 1 in its unit",
  );
  const flow = (coefficients) =>
    new FEAScriptModel({
      model: "creepingFlow",
      geometry: { rectangle: [1, 1] },
      meshConfig: { elementOrder: "quadratic", divisions: [2, 2] },
      ...(coefficients && { coefficients }),
      boundaryConditions: {
        top: { type: "constantVelocity", u: 1, v: 0 },
        bottom: { type: "constantVelocity", u: 0, v: 0 },
      },
      units: { viscosity: "cP" },
    }).solve().fields.p;
  const pressure = flow({ viscosity: 1 });
  assert(
    flow(null).every((p, i) => p === pressure[i]),
    "a viscosity that is not given is 1 in its unit",
  );
}

logSystem("basic");
basicLog(`Model units tests: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
