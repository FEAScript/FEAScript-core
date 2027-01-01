/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2027 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

/**
 * TypeScript use of the package, type-checked against the generated declarations (dist/types/) by
 * tests/unit/types.test.js. It is never run. Each @ts-expect-error line is a mistake the declarations must catch:
 * if one compiles, tsc reports the unused directive and the test fails
 */

import {
  compileFormula,
  FEAScriptModel,
  FEAScriptWorker,
  FEAScriptError,
  importGmshMesh,
  importMesh,
  resultToCsv,
  downloadResultCsv,
  generateTriangleMesh,
  generateQuadrilateralMesh,
  plotSolution,
  plotInterpolatedSolution,
  evaluateSolution,
  logSystem,
  parseUnit,
  quantityUnits,
  version,
} from "feascript";
import type {
  BatchRun,
  BoundaryCondition,
  FieldInfo,
  Geometry,
  Mesh,
  ModelConfig,
  RunReport,
  SolveResult,
  Units,
} from "feascript";

logSystem("basic");
const versionText: string = version;

// Heat conduction in 2D, with the run report
const model = new FEAScriptModel();
model.setModelConfig("heatConduction", {
  solver: { method: "jacobi", maxIterations: 20000, tolerance: 1e-10 },
  coefficientFunctions: { thermalConductivity: (x: number, y: number) => (x < 2 ? 10 : 1), heatSource: 0 },
});
model.setGeometry({ rectangle: [4, 2] });
model.setMeshConfig({ elements: "quadrilaterals", elementOrder: "linear", divisions: [8, 4] });
model.addBoundaryCondition("bottom", { type: "constantTemperature", temperature: 200 });
model.addBoundaryCondition("top", { type: "convection", h: 1, ambientTemperature: 20 });
model.addBoundaryCondition("left", { type: "symmetry" });

const result: SolveResult = model.solve({ tolerance: 1e-8 });
const solution: Float64Array = result.solutionVector;
const temperature: Float64Array = result.fields.temperature;
const temperatureInfo: FieldInfo = result.fieldInfo.temperature;
const temperatureUnit: string | null = temperatureInfo.unit;
const solvedMesh: Mesh = result.mesh;
const solvedModel:
  | "heatConduction"
  | "generalFormPDE"
  | "frontPropagation"
  | "creepingFlow"
  | "eulerBernoulliBeam"
  | "structuralPlate" = result.model;
const x: ArrayLike<number> = result.nodesCoordinates.nodesXCoordinates; // Deprecated, still typed
const info: RunReport = result.info;
const iterations: number | null = info.iterations;
const residual: number | null = info.residual;
const preconditioner: string | null = info.preconditioner;
const multigridLevels: number[] | undefined = info.multigrid?.unknowns;
const solveTime: number = info.solveTime;
const newtonIncrement: number | undefined = info.newton?.increment;
plotSolution(model, result, "contour", "plot");
plotInterpolatedSolution(model, result, "contour", "plot", { field: "u" });
const probed: Float64Array = evaluateSolution(model, result, [
  [1, 0.5],
  [3, 1.5],
]);
// @ts-expect-error: points are [x, y] pairs, not separate coordinate arrays
evaluateSolution(model, result, { x: [1], y: [0.5] });

const csvText: string = resultToCsv(result);
downloadResultCsv(result, "result.csv");

// A polygon with a hole, meshed with triangles, and a generated mesh
const geometry: Geometry = {
  shape: {
    start: [0, 0],
    boundaries: [
      { name: "bottom", to: [2, 0] },
      { name: "right", to: [2, 1] },
      {
        name: "step",
        to: [
          [1, 1],
          [1, 2],
        ],
      },
      { name: "top", to: [0, 2] },
      { name: "left" },
    ],
  },
  holes: [
    {
      name: "hole",
      points: [
        [0.4, 0.4],
        [0.6, 0.4],
        [0.6, 0.6],
      ],
    },
  ],
};
model.setGeometry(geometry);
model.setMeshConfig({
  elements: "triangles",
  elementOrder: "quadratic",
  size: (x, y) => 0.05 + 0.1 * y,
  minAngle: 25,
});
model.setMesh(generateTriangleMesh(geometry, { size: 0.1, elementOrder: "quadratic" }));
model.setMesh(generateQuadrilateralMesh({ rectangle: [1, 1] }, { divisions: [4, 4] }));

// Quadrilateral blocks that meet edge to edge: an L-shape
const lShape: Geometry = {
  blocks: [
    {
      start: [0, 0],
      boundaries: [
        { name: "bottom", to: [1, 0] },
        { to: [1, 1] },
        { name: "top", to: [0, 1] },
        { name: "left" },
      ],
    },
    {
      start: [1, 0],
      boundaries: [{ name: "bottom", to: [2, 0] }, { name: "right", to: [2, 1] }, { to: [1, 1] }, {}],
    },
    [
      [1, 1],
      [2, 1],
      [2, 2],
      [1, 2],
    ],
  ],
};
model.setGeometry(lShape);
model.setMeshConfig({ elements: "quadrilaterals", divisions: [4, 4] });
model.setMeshConfig({
  elements: "quadrilaterals",
  divisions: [
    [4, 4],
    [2, 4],
    [2, 3],
  ],
});
const dimension: "1D" | "2D" | null = model.getMeshDimension();

// A mesh of another tool, with its import report and fields
async function readAnyMesh(file: File, bytes: Uint8Array) {
  model.setMesh(await importMesh(file));
  const mesh = await importMesh(bytes, { format: "vtu" });
  const skipped: number = mesh.importReport?.skippedElements[0].count ?? 0;
  const values: number[] | undefined = mesh.pointFields?.temperature.values;
  // @ts-expect-error The format is not known
  await importMesh(file, { format: "bdf" });
  return { skipped, values };
}

// A Gmsh mesh, read from a file
async function readGmsh(file: File) {
  model.setMesh(await importGmshMesh(file));
}

// The nonlinear general form PDE and the Euler-Bernoulli beam
const pde = new FEAScriptModel();
pde.setModelConfig("generalFormPDE", {
  nonlinear: true,
  coefficientFunctions: { A: () => 1, B: () => 0, C: () => 0, D: (x, u) => u * u, dDdu: (x, u) => 2 * u },
});
pde.setGeometry({ line: 1 });
pde.setMeshConfig({ elementOrder: "linear", divisions: 10 });
pde.addBoundaryCondition("left", { type: "constantValue", value: 1 });
pde.addBoundaryCondition("right", { type: "zeroGradient" });

const beam = new FEAScriptModel();
beam.setModelConfig("eulerBernoulliBeam", { coefficientFunctions: { EI: (x) => 2.0e6, q: (x) => -1000 } });
const supports: BoundaryCondition[] = [{ type: "pinned" }, { type: "spring", stiffness: 1e5 }];
beam.addBoundaryCondition(1, supports);
beam.addBoundaryCondition("3", { type: "force", force: -1 });

// The structural plate
const plate = new FEAScriptModel();
plate.setModelConfig("structuralPlate", {
  coefficientFunctions: { E: (x, y) => 200e9, nu: (x, y) => 0.3, thickness: (x, y) => 0.01 },
});
plate.addBoundaryCondition("left", { type: "fixed" });
plate.addBoundaryCondition("right", { type: "edgeLoad", px: 1000, py: 0 });
plate.addBoundaryCondition("top", { type: "constantDisplacement", u: 0, v: 0.001 });
// @ts-expect-error: an edge load needs both components
plate.addBoundaryCondition("bottom", { type: "edgeLoad", px: 1000 });
plate.setUnits({ length: "mm", stress: "MPa" });
const plateStress: Float64Array | undefined = plate.solve().elementStresses?.sigmaX;

// The 0.3 forms, deprecated but still accepted
beam.addBoundaryCondition("2", ["force", -1]);
model.setMeshConfig({ meshDimension: "1D", numElementsX: 10, maxX: 1 });
model.setModelConfig("heatConductionScript");

// The worker and the GPU solver
async function solveInWorker() {
  const worker = new FEAScriptWorker();
  await worker.setModelConfig("heatConduction", { solver: { method: "lusolve" } });
  await worker.setGeometry({ line: 1 });
  await worker.setMeshConfig({ divisions: 10 });
  await worker.addBoundaryCondition("left", { type: "constantTemperature", temperature: 25 });
  const workerResult = await worker.solve();
  const workerSolution: Float64Array = workerResult.solutionVector;
  const workerInfo: RunReport = workerResult.info;
  plotSolution(await worker.getModelInfo(), workerResult, "line", "plot");
  worker.terminate();
}
async function solveOnGpu() {
  const gpuResult: SolveResult = await model.solveAsync({ maxIterations: 5000 });
  const deprecatedForm: SolveResult = await model.solveAsync(null, { maxIterations: 5000 });
}
async function solveOnThreads() {
  const threaded: SolveResult = await model.solveAsync({ threads: "auto", tolerance: 1e-10 });
  const threadsUsed: number = threaded.info.threads;
  const four: SolveResult = await model.solveAsync({ threads: 4 });
}

// A whole model as one config object: a geometry with mesh settings, or a mesh
const heatConfig: ModelConfig = {
  formatVersion: 1,
  model: "heatConduction",
  coefficients: { thermalConductivity: "1 + 0.1 * x", heatSource: (x, y) => x * y },
  geometry: { rectangle: [1, 0.5] },
  meshConfig: { elements: "triangles", elementOrder: "quadratic", size: "0.05 + 0.1 * x" },
  boundaryConditions: {
    left: { type: "constantTemperature", temperature: 200 },
    right: { type: "convection", h: 1, ambientTemperature: 20 },
  },
  solver: { method: "lusolve" },
};
const nonlinearConfig: ModelConfig = {
  model: "generalFormPDE",
  nonlinear: true,
  coefficients: { A: 1, B: 0, C: 0, D: "u * u", dDdu: "2 * u" },
  mesh: solvedMesh,
  boundaryConditions: { left: { type: "constantValue", value: 1 }, right: { type: "zeroGradient" } },
  newton: { maxIterations: 50, tolerance: 1e-8 },
};
const beamConfig: ModelConfig = {
  model: "eulerBernoulliBeam",
  coefficients: { EI: 2e6, q: "-1000" },
  geometry: { line: 4 },
  meshConfig: { divisions: 4 },
  boundaryConditions: {
    1: { type: "fixed" },
    5: [
      { type: "force", force: -1000 },
      { type: "moment", moment: 0 },
    ],
  },
};

// Units: one unit for each quantity, the others in SI
const heatUnits: Units = { length: "mm", temperature: "C", thermalConductivity: "W/(m*K)" };
const beamUnits: Units = {
  length: "mm",
  force: "kN",
  moment: "kN*m",
  bendingStiffness: "N*mm^2",
  angle: "deg",
};
const unitsConfig: ModelConfig = { ...heatConfig, units: heatUnits };
const unitsModel = new FEAScriptModel(unitsConfig);
unitsModel.setUnits({ length: "m", temperature: "F" });
unitsModel.setUnits(null);
const resultUnits: Partial<Record<keyof Units, string>> | null = unitsModel.solve().units;
async function unitsInWorker() {
  const worker = new FEAScriptWorker();
  await worker.setUnits(heatUnits);
}
const fahrenheitConfig: ModelConfig = { ...heatConfig, units: { temperature: "F" } };
// The unit parser, for a unit typed by a user, checked against its quantity
const millimeters: { factor: number; offset: number; dimension: number[] } = parseUnit("mm", {
  quantity: "length",
});
const inSI: number = millimeters.factor * 50 + millimeters.offset;
const siOfLength: string = quantityUnits.length;
// @ts-expect-error: not a quantity
parseUnit("m", { quantity: "speed" });

const conductivity: (...values: number[]) => number = compileFormula(
  "1 + 0.1 * x",
  ["x", "y"],
  "conductivity",
);
const conductivityAt: number = conductivity(0.5, 0.2);
const configModel = new FEAScriptModel(heatConfig);
configModel.setConfig(beamConfig);
const savedConfig: ModelConfig = configModel.toConfig({ json: true });

// Batch runs
const batchRuns: BatchRun[] = [10, 20].map((h) => ({
  boundaryConditions: { top: { type: "convection", h, ambientTemperature: 20 } },
}));
async function sweep(): Promise<number[]> {
  const results: (SolveResult | Error)[] = await configModel.solveBatch(batchRuns, {
    threads: "auto",
    signal: new AbortController().signal,
    onResult: (index: number, result: SolveResult | Error) =>
      console.log(index, result instanceof Error ? result.message : result.info.solveTime),
  });
  return results.map((result) => (result instanceof Error ? NaN : result.solutionVector[0]));
}
void sweep();
// @ts-expect-error: threads is "auto" or a number
configModel.solveBatch(batchRuns, { threads: "all" });

// Errors
try {
  model.solve();
} catch (error) {
  if (error instanceof FEAScriptError && error.code === "NOT_CONVERGED") console.log(error.details);
}

// Mistakes the declarations must catch
// @ts-expect-error: unknown model name
model.setModelConfig("heatConductionn");
// @ts-expect-error: unknown solver method
model.setModelConfig("heatConduction", { solver: { method: "cg" } });
model.setModelConfig("heatConduction", { solver: { method: "pcg", preconditioner: "ic0" } });
model.setModelConfig("heatConduction", { solver: { method: "pcg", preconditioner: "amg" } });
model.setModelConfig("generalFormPDE", { solver: { method: "gmres", preconditioner: "ilu0" } });
// @ts-expect-error: unknown preconditioner
model.setModelConfig("heatConduction", { solver: { method: "pcg", preconditioner: "ilut" } });
// @ts-expect-error: a condition parameter with the wrong name
model.addBoundaryCondition("top", { type: "convection", h: 1, ambient: 20 });
// @ts-expect-error: an unknown condition type
model.addBoundaryCondition("top", { type: "constantTemp", temperature: 20 });
// @ts-expect-error: unknown element shape
model.setMeshConfig({ elements: "hexahedra" });
// @ts-expect-error: a rectangle has two sides
model.setGeometry({ rectangle: [1, 2, 3] });
model.setMeshConfig({ divisions: { count: 20, ratio: 10 } });
model.setMeshConfig({ divisions: [{ count: 20, ratio: 0.1, symmetric: true }, 8] });
model.setMeshConfig({
  divisions: [
    [{ count: 4, ratio: 2 }, 8],
    [4, 8],
  ],
});
// @ts-expect-error: graded divisions need a count
model.setMeshConfig({ divisions: { ratio: 10 } });
// @ts-expect-error: the divisions of a block are a pair [nx, ny]
model.setMeshConfig({ elements: "quadrilaterals", divisions: [[4, 4, 4]] });
// @ts-expect-error: the result has no "solution" property
model.solve().solution;
// @ts-expect-error: the model of a result has no Script suffix
const oldModelName: "heatConductionScript" = model.solve().model;
// @ts-expect-error: a field location is "nodes" in this version
const elementField: FieldInfo = { location: "elements", unit: null, description: "" };
// @ts-expect-error: a config uses the model names without Script
const oldNameConfig: ModelConfig = { model: "heatConductionScript", geometry: { line: 1 }, meshConfig: {} };
// @ts-expect-error: units are named by quantity, not by coefficient
const coefficientUnits: Units = { k: "W/(m*K)" };
// @ts-expect-error: a unit is text, not a conversion factor
const factorUnits: Units = { length: 0.001 };
// @ts-expect-error: setUnits takes units by quantity, not one unit system
model.setUnits("mm");
// @ts-expect-error: a config takes condition objects, not the array form of FEAScript 0.3
const arrayConditions: ModelConfig["boundaryConditions"] = { left: ["constantTemperature", 1] };
// @ts-expect-error: a geometry or a mesh, not both
const bothConfig: ModelConfig = { model: "heatConduction", geometry: { line: 1 }, mesh: solvedMesh };
// @ts-expect-error: the deprecated mesh settings of FEAScript 0.3 are not part of a config
const oldMeshSettings: ModelConfig["meshConfig"] = { numElementsX: 10 };
// @ts-expect-error: iterations may be null (direct solvers)
const alwaysNumber: number = model.solve().info.iterations;
// @ts-expect-error: unknown error code
if (new FEAScriptError("INVALID_INPUT", "").code === "NOT_FOUND") console.log();
// @ts-expect-error: unknown log level
logSystem("verbose");
// @ts-expect-error: internal methods are private
model.validateModel();

// The common mesh structure (#149): read a mesh, and set one built by hand
const generatedMesh = generateQuadrilateralMesh({ rectangle: [1, 1] }, { divisions: [2, 2] });
const meshVersion: number = generatedMesh.version;
const meshDimension: 1 | 2 = generatedMesh.dimension;
const firstX: number = generatedMesh.nodes.x[0];
const firstConnectivity: number[] = generatedMesh.elementBlocks[0].connectivity[0];
const leftNodes: number[] = generatedMesh.boundaries.left.nodes;
model.setMesh({
  version: 1,
  dimension: 2,
  nodes: { x: [0, 1, 1, 0], y: [0, 0, 1, 1], z: null },
  elementBlocks: [
    {
      type: "triangle",
      order: "linear",
      dimension: 2,
      connectivity: [
        [0, 2, 1],
        [0, 3, 2],
      ],
    },
  ],
  boundaries: { left: { sides: [[1, 1]] } },
});
