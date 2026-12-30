/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2027 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

/**
 * Test of the lite build (dist/feascript-lite.esm.min.js and dist/feascript-lite.umd.min.js, from npm run build or
 * npm run build:lite). Each model that lite supports is solved with the lite bundle and with the source, and the
 * two must agree: heat conduction (default solver, quadrilaterals and triangles), the general-form PDE and front
 * propagation. It also checks that lite stops what it leaves out (creeping flow, the Euler-Bernoulli beam, the
 * structural plate, "lusolve", "jacobi-gpu", FEAScriptWorker, VTK.js plots) with an UNSUPPORTED_SOLVER error, that
 * the UMD file defines the FEAScript global, that the files have the same exports and version as the full build in
 * dist/ (built with them, so a new export in src/ waits for the next build instead of failing the test), and that
 * they have no "http://" or "https://" link, no worker and no "../" path, and stay small. Skips when the lite files
 * are not built.
 *
 * Run: node tests/lite/lite.test.js (or npm test)
 */

// External imports
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { runInNewContext } from "node:vm";

// Internal imports
import * as full from "../../src/index.js";
import { basicLog, errorLog } from "../../src/utilities/logging.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
const esmPath = join(root, "dist/feascript-lite.esm.min.js");
const umdPath = join(root, "dist/feascript-lite.umd.min.js");
const fullBuildPath = join(root, "dist/feascript.esm.js");
const MAX_SIZE = 220 * 1024; // Bytes, as in rollup.lite.config.js
const TOLERANCE = 1e-9; // Lite and the source run the same code, so they agree to rounding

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

// The model setups, each a function of the library (lite or full) and the solver method (undefined: the default)
const heatWall = (lib, method) => {
  const model = new lib.FEAScriptModel();
  model.setModelConfig("heatConduction", method ? { solver: { method } } : {});
  model.setGeometry({ line: 0.15 });
  model.setMeshConfig({ elementOrder: "linear", divisions: 10 });
  model.addBoundaryCondition("left", { type: "convection", h: 1, ambientTemperature: 25 });
  model.addBoundaryCondition("right", { type: "constantTemperature", temperature: 5 });
  return model;
};
const heatPlate = (lib, method, elements) => {
  const model = new lib.FEAScriptModel();
  model.setModelConfig("heatConduction", { solver: { method } });
  model.setGeometry({ rectangle: [2, 1] });
  model.setMeshConfig(
    elements === "triangles"
      ? { elements, elementOrder: "linear", size: 0.25 }
      : { elements, elementOrder: "linear", divisions: [8, 4] },
  );
  model.addBoundaryCondition("left", { type: "constantTemperature", temperature: 100 });
  model.addBoundaryCondition("right", { type: "constantTemperature", temperature: 0 });
  model.addBoundaryCondition("top", { type: "convection", h: 2, ambientTemperature: 20 });
  model.addBoundaryCondition("bottom", { type: "symmetry" });
  return model;
};
const advectionDiffusion = (lib, method) => {
  const model = new lib.FEAScriptModel();
  model.setModelConfig("generalFormPDE", {
    solver: { method },
    coefficientFunctions: {
      A: () => 1,
      B: () => -10,
      C: () => 0,
      D: (x) => 10 * Math.exp(-200 * (x - 0.5) ** 2),
    },
  });
  model.setGeometry({ line: 1 });
  model.setMeshConfig({ elementOrder: "linear", divisions: 20 });
  model.addBoundaryCondition("left", { type: "constantValue", value: 1 });
  model.addBoundaryCondition("right", { type: "zeroGradient" });
  return model;
};
const solidificationFront = (lib, method) => {
  const model = new lib.FEAScriptModel();
  model.setModelConfig("frontPropagation", { solver: { method } });
  model.setGeometry({ rectangle: [4, 2] });
  model.setMeshConfig({ elements: "quadrilaterals", elementOrder: "linear", divisions: [12, 8] });
  model.addBoundaryCondition("bottom", { type: "constantValue", value: 0 });
  model.addBoundaryCondition("left", { type: "constantValue", value: 0 });
  model.addBoundaryCondition("top", { type: "zeroGradient" });
  model.addBoundaryCondition("right", { type: "constantValue", value: 0 });
  return model;
};
const beam = (lib, method) => {
  const model = new lib.FEAScriptModel();
  model.setModelConfig("eulerBernoulliBeam", {
    solver: { method },
    coefficientFunctions: { EI: () => 2.0e6, q: (x) => (x <= 5 ? -1000 : 0) },
  });
  model.setGeometry({ line: 10 });
  model.setMeshConfig({ elementOrder: "linear", divisions: 2 });
  model.addBoundaryCondition("1", { type: "fixed" });
  model.addBoundaryCondition("2", [{ type: "pinned" }, { type: "moment", moment: 1250 }]);
  model.addBoundaryCondition("3", [
    { type: "spring", stiffness: 200 },
    { type: "force", force: -2500 },
  ]);
  return model;
};
const plate = (lib, method) => {
  const model = new lib.FEAScriptModel();
  model.setModelConfig("structuralPlate", {
    ...(method && { solver: { method } }),
    coefficientFunctions: { E: () => 200e9, nu: () => 0.3, thickness: () => 0.01 },
  });
  model.setGeometry({ rectangle: [2, 1] });
  model.setMeshConfig({ elements: "quadrilaterals", elementOrder: "linear", divisions: [2, 1] });
  model.addBoundaryCondition("left", { type: "fixed" });
  model.addBoundaryCondition("right", { type: "edgeLoad", px: 1000, py: 0 });
  return model;
};
// The 1D wall as one config object, given to the constructor or to setConfig, with no solver: setConfig sets the
// default solver again, which in lite must be frontal as for a new model
const wallConfig = (method) => ({
  model: "heatConduction",
  coefficients: { thermalConductivity: 1, heatSource: 0 },
  geometry: { line: 0.15 },
  meshConfig: { elementOrder: "linear", divisions: 10 },
  boundaryConditions: {
    left: { type: "convection", h: 1, ambientTemperature: 25 },
    right: { type: "constantTemperature", temperature: 5 },
  },
  ...(method && { solver: { method } }),
});
// The UMD file runs in its own realm (see below), where setConfig takes only objects of that realm
let umdRealm = null;
const configFor = (lib, config) =>
  umdRealm && lib === umdRealm.FEAScript ? runInNewContext(`(${JSON.stringify(config)})`, umdRealm) : config;
const heatWallFromConfig = (lib, method) => new lib.FEAScriptModel(configFor(lib, wallConfig(method)));
const heatWallFromSetConfig = (lib, method) => {
  const model = new lib.FEAScriptModel();
  model.setModelConfig("heatConduction", { solver: { method: "jacobi" } });
  model.setConfig(configFor(lib, wallConfig(method)));
  return model;
};
const creepingFlow = (lib, method) => {
  const model = new lib.FEAScriptModel();
  model.setModelConfig("creepingFlow", method ? { solver: { method } } : {});
  model.setGeometry({ rectangle: [4, 2] });
  model.setMeshConfig({ elements: "quadrilaterals", elementOrder: "quadratic", divisions: [4, 2] });
  ["bottom", "left", "right"].forEach((name) =>
    model.addBoundaryCondition(name, { type: "constantVelocity", u: 0, v: 0 }),
  );
  model.addBoundaryCondition("top", { type: "constantVelocity", u: 1, v: 0 });
  return model;
};

// Each case: the lite setup and the full-build setup (the same, but for the default solver, which differs)
const SOLVE = { maxIterations: 200000, tolerance: 1e-10 };
const cases = [
  [
    "heat conduction, 1D wall, default solver (frontal)",
    (lib) => heatWall(lib, lib === full ? "frontal" : undefined),
  ],
  [
    "heat conduction, 1D wall from a config, default solver (frontal)",
    (lib) => heatWallFromConfig(lib, lib === full ? "frontal" : undefined),
  ],
  [
    "heat conduction, 1D wall from setConfig, default solver (frontal)",
    (lib) => heatWallFromSetConfig(lib, lib === full ? "frontal" : undefined),
  ],
  ["heat conduction, 1D wall, jacobi", (lib) => heatWall(lib, "jacobi")],
  ["heat conduction, plate of quadrilaterals, frontal", (lib) => heatPlate(lib, "frontal", "quadrilaterals")],
  ["heat conduction, plate of triangles, frontal", (lib) => heatPlate(lib, "frontal", "triangles")],
  ["heat conduction, plate of triangles, pcg", (lib) => heatPlate(lib, "pcg", "triangles")],
  ["general-form PDE, advection-diffusion, frontal", (lib) => advectionDiffusion(lib, "frontal")],
  ["general-form PDE, advection-diffusion, jacobi", (lib) => advectionDiffusion(lib, "jacobi")],
  ["general-form PDE, advection-diffusion, gmres", (lib) => advectionDiffusion(lib, "gmres")],
  ["front propagation, solidification front, frontal", (lib) => solidificationFront(lib, "frontal")],
  ["front propagation, solidification front, gmres", (lib) => solidificationFront(lib, "gmres")],
];

/**
 * Function to run a call and return the FEAScriptError it throws (or rejects with), or null
 * @param {Function} call - The call
 * @returns {Promise<Error|null>} The error
 */
async function errorOf(call) {
  try {
    await call();
    return null;
  } catch (error) {
    return error;
  }
}

basicLog("");
basicLog("================================");
basicLog("Starting test of the lite build...");

if (!existsSync(esmPath) || !existsSync(umdPath)) {
  basicLog("SKIP: the lite files are not built (run npm run build:lite)");
  basicLog("================================");
} else {
  const lite = await import(pathToFileURL(esmPath).href);

  // The UMD file runs as a classic script and defines the FEAScript global
  const umdSource = readFileSync(umdPath, "utf8");
  const sandbox = { console, performance, setTimeout, clearTimeout };
  runInNewContext(umdSource, sandbox);
  const umd = sandbox.FEAScript;
  umdRealm = sandbox;
  // Each bundle keeps its own log level
  const quiet = (level) => [full, lite, umd].forEach((lib) => lib.logSystem(level));
  quiet("none");

  const results = [];
  const skipped = [];
  for (const [label, setup] of cases) {
    const expected = Array.from(setup(full).solve(SOLVE).solutionVector);
    for (const [name, lib] of [
      ["ES module", lite],
      ["UMD", umd],
    ]) {
      // A solver method newer than the built lite files waits for the next build, as a new export does
      let model;
      try {
        model = setup(lib);
      } catch (error) {
        if (!/^Unknown solver method "/.test(error?.message)) throw error;
        skipped.push(`${label} (${name})`);
        continue;
      }
      const actual = Array.from(model.solve(SOLVE).solutionVector);
      const difference = Math.max(...actual.map((value, i) => Math.abs(value - expected[i])));
      results.push([
        `${label} (${name}): matches the full build`,
        actual.length === expected.length && difference < TOLERANCE,
      ]);
    }
  }

  // What lite leaves out stops with a clear error
  const unsupported = async (call) => (await errorOf(call))?.code === "UNSUPPORTED_SOLVER";
  const refusals = [
    ["creeping flow with the default solver", () => creepingFlow(lite).solve()],
    ['creeping flow with "lusolve"', () => creepingFlow(lite, "lusolve").solve()],
    ['heat conduction with "lusolve"', () => heatWall(lite, "lusolve").solve()],
    [
      'the "amg" preconditioner',
      () => {
        const model = heatWall(lite, "pcg");
        model.setSolverOptions({ method: "pcg", preconditioner: "amg" });
        model.solve();
      },
    ],
    ['heat conduction with "jacobi-gpu"', () => heatWall(lite, "jacobi-gpu").solveAsync()],
    ["the Euler-Bernoulli beam with the default solver", () => beam(lite).solve()],
    ['the Euler-Bernoulli beam with "jacobi"', () => beam(lite, "jacobi").solve()],
    ["the structural plate with the default solver", () => plate(lite).solve()],
    ['the structural plate with "pcg"', () => plate(lite, "pcg").solve()],
    ["FEAScriptWorker", () => new lite.FEAScriptWorker()],
    ["plotSolutionVtk", () => lite.plotSolutionVtk()],
  ];
  quiet("basic");
  for (const [label, ok] of results) assert(ok, label);
  for (const label of skipped)
    basicLog(`SKIP: ${label}: not in the built lite files yet (run npm run build:lite)`);
  quiet("none");
  const refused = [];
  for (const [label, call] of refusals) refused.push([label, await unsupported(call)]);
  quiet("basic");
  for (const [label, ok] of refused) assert(ok, `lite stops ${label} with UNSUPPORTED_SOLVER`);
  quiet("none");
  const noPlate = await errorOf(() => plate(lite).solve());
  quiet("basic");
  assert(
    noPlate?.message.startsWith("The lite build of FEAScript has no structural plate model."),
    `lite says that it has no structural plate (got ${noPlate?.message})`,
  );

  // importMesh reads Gmsh files as the full build does, and names what lite leaves out
  if (lite.importMesh) {
    const meshText = (name) => readFileSync(new URL(`../meshes/${name}`, import.meta.url), "utf8");
    const gmshText = meshText("rect_quad_linear.msh");
    const [ofLite, ofFull] = await Promise.all(
      [lite, full].map((lib) => lib.importMesh(gmshText, { format: "msh" })),
    );
    const refusedMeshes = await Promise.all(
      ["inp", "vtu"].map((format) =>
        errorOf(() => lite.importMesh(meshText(`rect_quad_linear.${format}`), { format })),
      ),
    );
    quiet("basic");
    assert(
      JSON.stringify(ofLite) === JSON.stringify(ofFull),
      "importMesh reads a Gmsh mesh as the full build",
    );
    assert(
      refusedMeshes.every((error) => error?.code === "UNSUPPORTED_MESH" && /lite build/.test(error.message)),
      "lite stops .inp and VTU files with UNSUPPORTED_MESH",
    );
  }

  // The same exports and version as the full build. The bundles in dist/ are rebuilt together at a release, so
  // compare with the full bundle rather than src/, where a new export or version comes first
  const fullBuild = existsSync(fullBuildPath) ? await import(pathToFileURL(fullBuildPath).href) : full;
  const names = (lib) => Object.keys(lib).sort().join(", ");
  assert(names(lite) === names(fullBuild), "the ES module has the same exports as the full build");
  assert(names(umd) === names(fullBuild), "the UMD global has the same exports as the full build");
  assert(lite.version === fullBuild.version, `lite reports version ${fullBuild.version}`);

  // No links with a scheme, and a small size
  for (const path of [esmPath, umdPath]) {
    const text = readFileSync(path, "utf8");
    const file = path.slice(root.length + 1);
    assert(!/https?:\/\//.test(text), `${file} has no http:// or https:// link`);
    assert(!/\bnew Worker\b|\.\.\//.test(text), `${file} starts no worker and has no "../" path`);
    const size = Buffer.byteLength(text);
    assert(size < MAX_SIZE, `${file} is ${(size / 1024).toFixed(1)} KB, under ${MAX_SIZE / 1024} KB`);
  }

  basicLog("");
  if (failed > 0) {
    errorLog(`${passed} passed, ${failed} failed.`);
  } else {
    basicLog(`${passed} passed, ${failed} failed.`);
  }
  basicLog("================================");
  if (failed > 0) process.exit(1);
}
