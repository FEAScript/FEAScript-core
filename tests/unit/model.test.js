/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2027 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

/**
 * Unit tests for FEAScriptModel input and output
 *
 * Input checks, which throw a FEAScriptError (INVALID_INPUT unless noted) instead of giving a wrong result:
 *  - Condition objects: an unknown (e.g. misspelled) type, no type, a missing or unknown parameter, and a
 *    parameter that is not a number; the removed "constantTemp" names its replacement
 *  - The array form of 0.3 and plain strings still solve, with a warning that gives the object form, and give
 *    the same solution; a condition that is neither throws when added
 *  - Every problem of the input is reported at once, in one error
 *  - A condition on a boundary, or a beam node, that is not in the mesh
 *  - Euler-Bernoulli beam conditions: one object or a list per node, the array form of 0.3, a missing
 *    parameter, an array that is not an array of conditions, and an unknown type
 *  - The model names of 0.3 ("heatConductionScript") still solve, with a warning
 *  - Solver options: the method, iteration limit and tolerance reach the solver; setSolverMethod() still works
 *    with a warning; an unknown method or option and a negative tolerance throw
 *  - A missing or misspelled model, a missing coefficient function, and a coefficient that the model does not
 *    use (e.g. misspelled)
 *  - A coefficient function that returns NaN, with every solver method (NON_FINITE_VALUES)
 *  - Mesh settings: no elements, a missing length, a 3D dimension, and linear elements for creeping flow
 *    (UNSUPPORTED_MESH)
 *  - A FEAScriptError thrown in the worker keeps its code and details
 *
 * Plot input checks, which throw a FEAScriptError (INVALID_INPUT) instead of plotting something else or nothing:
 *  - An unknown field, and a field requested from a result without named fields
 *  - A plot type that the function cannot draw for the mesh dimension
 *  - A plot container that does not exist
 *
 * Solution vector format, every model and every applicable solver method (lusolve, jacobi, frontal, pcg, pcg
 * with the "ssor", "ic0" and "amg" preconditioners, gmres, and gmres with the "jacobi" preconditioner):
 *  - The solution vector is a Float64Array with one entry per degree of freedom
 *  - Every solver method gives the same values as lusolve
 *  - The interpolated contour plot is the same whichever solver method produced the solution
 *  - The LU solver returns a Float64Array also for a single unknown
 *
 * Result shape, every model and every applicable solver method (#165):
 *  - The model name, the mesh of the model, and the deprecated nodesCoordinates
 *  - The named fields of the model, one Float64Array per field with one value per mesh node
 *  - fieldInfo with the same keys: location "nodes", unit null, a description
 *  - A model with one unknown per node returns a copy of the solution vector as its field
 *  - The result survives structuredClone, as the worker sends it with postMessage
 *
 * Console output:
 *  - With logSystem("none"), a solve prints nothing to the console, also after solves that threw: no timing
 *    lines, and no "Label already exists" warnings from timers left running
 *
 * Run report (result.info), every model and every applicable solver method:
 *  - The method, converged and a non-negative solveTime are reported
 *  - Iterations: counted for "jacobi", "pcg" and "gmres", null for the direct solvers
 *  - Residual: ‖R − J u‖₂ / ‖R‖₂ below the solve tolerance for "lusolve", "jacobi", "pcg" and "gmres", null for
 *    "frontal" and
 *    for the nonlinear models
 *  - Newton-Raphson iterations and increment for the nonlinear models, null for the linear ones
 *  - Preconditioner: the one set, or the default ("ic0" for "pcg", "ilu0" for "gmres"), for "pcg" and "gmres",
 *    null for the other methods
 *
 * Newton-Raphson convergence:
 *  - A small solution is computed, not taken as converged at zero, also of a strongly nonlinear problem; a
 *    solution of zero converges
 *  - The nonlinear general form PDE converges for large values and on fine meshes, with "lusolve" and "frontal"
 *  - Front propagation converges in domains of 20 and 1000 units
 *  - A problem without a solution (Bratu, above its critical value) still throws NOT_CONVERGED
 *
 * Pressure level of creeping flow:
 *  - An outlet without a condition gives the same flow as "stressFree", on quadrilaterals and triangles
 *  - Velocities on the whole boundary still solve
 *
 * Special matrices:
 *  - An evenly spaced beam converges in a few iterations with "pcg" and "ic0"
 *  - The frontal solver matches LU when the diagonal has zeros
 *
 * Worker model options, sent through the same steps as in the worker (serializeFunctions, structured clone,
 * deserializeFunctions):
 *  - Arrow functions, function expressions and methods are rebuilt and can be called
 *  - Numbers, booleans and nested objects are kept
 *  - Every model gives the same solution with the rebuilt options as with the original options
 *  - Native functions are rejected with an error
 *
 * Worker start:
 *  - A call made while the worker starts goes through as soon as the worker is ready
 *  - A worker that fails to start reports the failure to the waiting call, without waiting for the timeout
 *
 * Version: the version export is the version of package.json, and the deprecated printVersion is still exported
 *
 * Solver failures, which throw a FEAScriptError instead of returning an empty or a wrong result:
 *  - A solver method that the model does not support, whichever model and method
 *  - A method that does not converge
 *  - solveAsync with anything but the WebGPU Jacobi solver for heat conduction
 *  - A singular system, with the direct solvers
 *
 * Run: node tests/unit/model.test.js (or npm test)
 */

import { spawnSync } from "node:child_process";
import { FEAScriptModel } from "../../src/FEAScript.js";
import { mathjsLUSolver } from "../../src/solvers/mathjsLUSolver.js";
import { plotSolution, plotInterpolatedSolution } from "../../src/visualization/plotlyPlot.js";
import { serializeFunctions, deserializeFunctions } from "../../src/workers/functionSerialization.js";
import { FEAScriptWorker } from "../../src/workers/worker.js";
import * as Comlink from "../../src/vendor/comlink.mjs";
import { FEAScriptError } from "../../src/utilities/errors.js";
import { basicLog, errorLog, getLogLevel, logSystem, resetWarnOnce } from "../../src/utilities/logging.js";
import { version, printVersion } from "../../src/index.js";
import { readFileSync } from "fs";

// Applies a geometry with its mesh configuration to a model
const applyMesh = (model, { geometry, meshConfig }) => {
  model.setGeometry(geometry);
  model.setMeshConfig(meshConfig);
};

basicLog("");
basicLog("================================");
basicLog("Unit tests: FEAScriptModel input and output");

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

// Version export
{
  const packageVersion = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url))).version;
  assert(
    version === packageVersion,
    `version (${version}) is the version of package.json (${packageVersion})`,
  );
  assert(typeof printVersion === "string", "the deprecated printVersion is still exported");
}

// Input checks
{
  basicLog("");
  basicLog("[Input checks]");

  // Run a function and return what it threw (null if nothing) and the [ERROR] and [WARN] messages it logged,
  // together with its result
  function attempt(run) {
    // Deprecation warnings are printed once per process: forget them, so that each call logs its own
    resetWarnOnce();
    const messages = [];
    const { log, time, timeEnd } = console;
    Object.assign(console, {
      log(message, ...rest) {
        if (typeof message === "string" && /\[(ERROR|WARN)\]/.test(message)) messages.push(message);
        else if (!(typeof message === "string" && message.includes("[INFO]"))) log(message, ...rest);
      },
      time() {},
      timeEnd() {},
    });
    let result = null;
    let failure = null;
    try {
      result = run();
    } catch (error) {
      failure = error;
    } finally {
      Object.assign(console, { log, time, timeEnd });
    }
    return {
      result,
      failure,
      errors: messages.filter((m) => m.includes("[ERROR]")),
      warnings: messages.filter((m) => m.includes("[WARN]")),
    };
  }

  // True when the run threw a FEAScriptError with this code, and with every given text in its message
  const threw = (run, code, ...texts) =>
    run.failure instanceof FEAScriptError &&
    run.failure.code === code &&
    texts.every((text) => run.failure.message.includes(text));

  const mesh1D = { geometry: { line: 1 }, meshConfig: { elementOrder: "linear", divisions: 4 } };

  function solveHeatConduction(boundaryConditions, { meshConfig = mesh1D, coefficientFunctions } = {}) {
    const model = new FEAScriptModel();
    model.setModelConfig("heatConduction", coefficientFunctions ? { coefficientFunctions } : {});
    applyMesh(model, meshConfig);
    Object.entries(boundaryConditions).forEach(([key, condition]) =>
      model.addBoundaryCondition(key, condition),
    );
    return model.solve();
  }

  function solveGeneralForm(
    rightCondition,
    coefficientFunctions = { A: (x) => 1, B: (x) => 0, C: (x) => 0, D: (x) => 1 },
  ) {
    const model = new FEAScriptModel();
    model.setModelConfig("generalFormPDE", { coefficientFunctions });
    applyMesh(model, mesh1D);
    model.addBoundaryCondition("left", { type: "constantValue", value: 1 });
    model.addBoundaryCondition("right", rightCondition);
    return model.solve();
  }

  const solveBeam = (conditions) =>
    attempt(() => {
      const model = new FEAScriptModel();
      model.setModelConfig("eulerBernoulliBeam", { coefficientFunctions: { EI: (x) => 1 } });
      model.setGeometry({ line: 1 });
      model.setMeshConfig({ elementOrder: "linear", divisions: 2 });
      Object.entries(conditions).forEach(([key, condition]) => model.addBoundaryCondition(key, condition));
      return model.solve();
    });

  // Boundary condition objects
  {
    const supported = attempt(() =>
      solveHeatConduction({
        left: { type: "convection", h: 1, ambientTemperature: 25 },
        right: { type: "constantTemperature", temperature: 5 },
      }),
    );
    assert(
      supported.failure === null &&
        supported.errors.length === 0 &&
        !supported.warnings.some((m) => m.includes("deprecated")),
      "heat conduction condition objects solve, without warnings",
    );

    const misspelled = attempt(() =>
      solveHeatConduction({
        0: { type: "convektion", h: 1, ambientTemperature: 25 },
        1: { type: "constantTemperature", temperature: 5 },
      }),
    );
    assert(
      threw(misspelled, "INVALID_INPUT", 'Unknown boundary condition type "convektion"', "boundary 0"),
      "misspelled condition type throws INVALID_INPUT",
    );

    const noType = attempt(() => solveHeatConduction({ 0: { temperature: 1 }, 1: { type: "symmetry" } }));
    assert(
      threw(noType, "INVALID_INPUT", "needs a type"),
      "a condition object without a type throws INVALID_INPUT",
    );

    const missingParameter = attempt(() =>
      solveHeatConduction({ 0: { type: "convection", h: 1 }, 1: { type: "symmetry" } }),
    );
    assert(
      threw(
        missingParameter,
        "INVALID_INPUT",
        '"convection" on boundary 0 needs the parameter ambientTemperature',
      ),
      "a missing parameter throws INVALID_INPUT",
    );

    const unknownParameter = attempt(() =>
      solveHeatConduction({
        0: { type: "constantTemperature", temperature: 1, value: 2 },
        1: { type: "symmetry" },
      }),
    );
    assert(
      threw(unknownParameter, "INVALID_INPUT", "has no parameter value", "Its parameters: temperature"),
      "an unknown (e.g. misspelled) parameter throws INVALID_INPUT",
    );

    const twoParameterProblems = attempt(() =>
      solveHeatConduction({
        0: { type: "convection", hh: 1, ambientTemperature: 20 },
        1: { type: "symmetry" },
      }),
    );
    assert(
      threw(twoParameterProblems, "INVALID_INPUT", "2 problems found"),
      "every problem of a condition object is reported at once",
    );

    const stringValue = attempt(() =>
      solveHeatConduction({
        0: { type: "constantTemperature", temperature: "5" },
        1: { type: "constantTemperature", temperature: 5 },
      }),
    );
    assert(
      threw(
        stringValue,
        "INVALID_INPUT",
        "The parameter temperature of boundary condition",
        'must be a finite number; got "5"',
      ),
      "a parameter given as a string throws INVALID_INPUT, naming the parameter",
    );

    const removed = attempt(() =>
      solveHeatConduction({ 0: { type: "symmetry" }, 1: { type: "constantTemp", temperature: 5 } }),
    );
    assert(
      threw(
        removed,
        "INVALID_INPUT",
        'Unknown boundary condition type "constantTemp"',
        'renamed "constantTemperature"',
      ),
      'the removed "constantTemp" throws INVALID_INPUT, naming "constantTemperature"',
    );

    const numberRun = attempt(() => new FEAScriptModel().addBoundaryCondition("0", 5));
    assert(
      threw(numberRun, "INVALID_INPUT", "must be an object with its type and parameters"),
      "a condition that is not an object throws INVALID_INPUT when added",
    );
  }

  // The array form of FEAScript 0.3 and plain strings, kept with a warning
  {
    const objectRun = attempt(() => solveGeneralForm({ type: "zeroGradient" }));
    const arrayRun = attempt(() => solveGeneralForm(["zeroGradient"]));
    const stringRun = attempt(() => solveGeneralForm("zeroGradient"));
    assert(
      arrayRun.warnings.some((m) => m.includes('use { type: "zeroGradient" } instead of ["zeroGradient"]')),
      "array form condition gives a warning with the object form",
    );
    assert(
      stringRun.warnings.some((m) => m.includes('use { type: "zeroGradient" } instead of "zeroGradient"')),
      "plain string condition gives a warning with the object form",
    );
    const sameSolution = (run) =>
      run.failure === null &&
      Array.from(run.result.solutionVector).every(
        (value, index) => value === objectRun.result.solutionVector[index],
      );
    assert(sameSolution(arrayRun), "array form condition gives the same solution as the object form");
    assert(sameSolution(stringRun), "plain string condition gives the same solution as the object form");

    const convectionArray = attempt(() =>
      solveHeatConduction({ 0: ["convection", 1, 25], 1: ["constantTemperature", 5] }),
    );
    assert(
      convectionArray.failure === null &&
        convectionArray.warnings.some((m) =>
          m.includes(
            'use { type: "convection", h: 1, ambientTemperature: 25 } instead of ["convection",1,25]',
          ),
        ),
      "array form with values gives a warning that names each value",
    );

    const misspelled = attempt(() =>
      solveHeatConduction({ 0: ["convektion", 1, 25], 1: ["constantTemperature", 5] }),
    );
    assert(
      threw(misspelled, "INVALID_INPUT", 'Unknown boundary condition type "convektion"', "boundary 0"),
      "array form: misspelled condition type throws INVALID_INPUT",
    );

    const missingValue = attempt(() =>
      solveHeatConduction({ 0: ["constantTemperature"], 1: ["constantTemperature", 5] }),
    );
    assert(
      threw(missingValue, "INVALID_INPUT", '"constantTemperature" on boundary 0 needs 1 number'),
      "array form: a missing condition value throws INVALID_INPUT",
    );

    const twoProblems = attempt(() =>
      solveHeatConduction({ 0: ["convection", 1], 1: ["constantTemprature", 5] }),
    );
    assert(
      threw(twoProblems, "INVALID_INPUT", "2 problems found") && twoProblems.failure.details.length === 2,
      "every input problem is reported at once, in one error",
    );

    const removed = attempt(() => solveHeatConduction({ 0: ["symmetry"], 1: ["constantTemp", 5] }));
    assert(
      threw(
        removed,
        "INVALID_INPUT",
        'Unknown boundary condition type "constantTemp"',
        'renamed "constantTemperature"',
      ),
      'array form: the removed "constantTemp" throws INVALID_INPUT, naming "constantTemperature"',
    );
  }

  // Boundaries that are not in the mesh
  {
    const missingBoundary = attempt(() =>
      solveHeatConduction({
        left: { type: "constantTemperature", temperature: 1 },
        top: { type: "constantTemperature", temperature: 5 },
      }),
    );
    assert(
      threw(
        missingBoundary,
        "INVALID_INPUT",
        'Boundary "top" does not exist in the mesh',
        'Boundaries of the mesh: "left", "right"',
      ),
      "a condition on a boundary that is not in the mesh throws INVALID_INPUT",
    );
  }

  // Euler-Bernoulli beam conditions
  {
    const single = solveBeam({ 1: { type: "fixed" }, 3: { type: "force", force: -1 } });
    const list = solveBeam({ 1: [{ type: "fixed" }], 3: [{ type: "force", force: -1 }] });
    const arrays = solveBeam({ 1: [["fixed"]], 3: [["force", -1]] });
    assert(
      single.failure === null && !single.warnings.some((m) => m.includes("deprecated")),
      "beam condition objects solve, without warnings",
    );
    assert(
      list.failure === null &&
        Array.from(list.result.solutionVector).every((value, i) => value === single.result.solutionVector[i]),
      "a list of beam condition objects gives the same solution as single objects",
    );
    assert(
      arrays.failure === null &&
        arrays.warnings.some((m) =>
          m.includes('use { type: "force", force: -1 } instead of [["force",-1]]'),
        ) &&
        Array.from(arrays.result.solutionVector).every(
          (value, i) => value === single.result.solutionVector[i],
        ),
      'beam array form [["fixed"]] gives a warning and the same solution',
    );
    const springAndForce = solveBeam({
      1: { type: "fixed" },
      3: [
        { type: "spring", stiffness: 200 },
        { type: "force", force: -1 },
      ],
    });
    assert(
      springAndForce.failure === null,
      "a beam node with a list of conditions (spring and force) solves",
    );
    assert(
      threw(
        solveBeam({ 1: { type: "fixed" }, 3: { type: "spring", referenceDeflection: 0.1 } }),
        "INVALID_INPUT",
        "needs the parameter stiffness",
      ),
      "a beam spring without its stiffness throws INVALID_INPUT",
    );
    assert(
      threw(
        solveBeam({ 1: ["fixed"], 3: [["force", -1]] }),
        "INVALID_INPUT",
        "must be a condition object or a list of them",
      ),
      'beam array form ["fixed"] (not an array of conditions) throws INVALID_INPUT',
    );
    assert(
      threw(
        solveBeam({ 1: { type: "fixed" }, 9: { type: "force", force: -1 } }),
        "INVALID_INPUT",
        "Node 9 does not exist",
        "nodes 1 to 3",
      ),
      "a beam condition on a node that is not in the mesh throws INVALID_INPUT",
    );
    assert(
      threw(
        solveBeam({ 1: [["fixed"]], 3: [["force"]] }),
        "INVALID_INPUT",
        '"force" on node 3 needs 1 number',
      ),
      "beam array form: a force without a value throws INVALID_INPUT",
    );
    assert(
      threw(
        solveBeam({ 1: { type: "clamped" }, 3: { type: "force", force: -1 } }),
        "INVALID_INPUT",
        'Unknown boundary condition type "clamped"',
      ),
      "an unknown beam condition type throws INVALID_INPUT",
    );
  }

  // Model names
  {
    const run = (modelName) =>
      attempt(() => {
        const model = new FEAScriptModel();
        model.setModelConfig(modelName);
        applyMesh(model, mesh1D);
        model.addBoundaryCondition("left", { type: "constantTemperature", temperature: 1 });
        model.addBoundaryCondition("right", { type: "constantTemperature", temperature: 5 });
        return model.solve();
      });
    const newName = run("heatConduction");
    const oldName = run("heatConductionScript");
    assert(
      newName.failure === null && !newName.warnings.some((m) => m.includes("deprecated")),
      'model "heatConduction" solves, without warnings',
    );
    assert(
      oldName.failure === null &&
        oldName.warnings.some(
          (m) => m.includes('"heatConductionScript" is deprecated') && m.includes('Use "heatConduction"'),
        ) &&
        Array.from(oldName.result.solutionVector).every(
          (value, i) => value === newName.result.solutionVector[i],
        ),
      'the model name of 0.3, "heatConductionScript", gives a warning and the same solution',
    );
  }

  // Solver options
  {
    const run = (setUp) =>
      attempt(() => {
        const model = new FEAScriptModel();
        setUp(model);
        applyMesh(model, mesh1D);
        model.addBoundaryCondition("left", { type: "constantTemperature", temperature: 1 });
        model.addBoundaryCondition("right", { type: "constantTemperature", temperature: 5 });
        return model.solve();
      });
    const lusolve = run((model) => model.setModelConfig("heatConduction"));
    const jacobi = run((model) =>
      model.setModelConfig("heatConduction", { solver: { method: "jacobi", tolerance: 1e-12 } }),
    );
    assert(
      jacobi.failure === null &&
        !jacobi.warnings.some((m) => m.includes("deprecated")) &&
        Array.from(jacobi.result.solutionVector).every(
          (value, i) => Math.abs(value - lusolve.result.solutionVector[i]) < 1e-9,
        ),
      'solver: { method: "jacobi", tolerance } solves, without warnings, as lusolve',
    );
    const fewIterations = run((model) =>
      model.setModelConfig("heatConduction", { solver: { method: "jacobi", maxIterations: 1 } }),
    );
    assert(
      threw(fewIterations, "NOT_CONVERGED"),
      "solver maxIterations reaches the Jacobi solver (1 iteration does not converge)",
    );
    const oldMethod = run((model) => {
      model.setModelConfig("heatConduction");
      model.setSolverMethod("jacobi");
    });
    assert(
      oldMethod.failure === null &&
        oldMethod.warnings.some(
          (m) => m.includes("setSolverMethod() is deprecated") && m.includes('solver: { method: "jacobi" }'),
        ),
      "setSolverMethod() still works, with a warning that gives the solver option",
    );
    const problems = attempt(() =>
      new FEAScriptModel().setModelConfig("heatConduction", {
        solver: { method: "gauss", tolerance: -1, preconditoner: "ic0" },
      }),
    );
    assert(
      threw(
        problems,
        "INVALID_INPUT",
        "3 problems found",
        'Unknown solver method "gauss"',
        "tolerance must be a positive number",
        "Unknown solver option preconditoner",
      ),
      "an unknown solver method, a negative tolerance and an unknown solver option throw INVALID_INPUT at once",
    );
    const icPreconditioner = run((model) =>
      model.setModelConfig("heatConduction", {
        solver: { method: "pcg", preconditioner: "ic0", tolerance: 1e-12 },
      }),
    );
    assert(
      icPreconditioner.failure === null &&
        icPreconditioner.result.info.method === "pcg" &&
        Array.from(icPreconditioner.result.solutionVector).every(
          (value, i) => Math.abs(value - lusolve.result.solutionVector[i]) < 1e-9,
        ),
      'solver: { method: "pcg", preconditioner: "ic0" } solves as lusolve',
    );
    const defaultPcg = run((model) => model.setModelConfig("heatConduction", { solver: { method: "pcg" } }));
    const explicitLusolve = run((model) =>
      model.setModelConfig("heatConduction", { solver: { method: "lusolve" } }),
    );
    assert(
      defaultPcg.failure === null &&
        defaultPcg.result.info.preconditioner === "ic0" &&
        explicitLusolve.failure === null &&
        explicitLusolve.result.info.preconditioner === null,
      'run report preconditioner: "ic0" by default for "pcg", null for "lusolve"',
    );
    const preconditionerProblems = [
      [
        { method: "jacobi", preconditioner: "ic0" },
        'applies only to the "pcg" and "gmres" methods; got method "jacobi"',
      ],
      [{ preconditioner: "ilu0" }, 'applies only to the "pcg" and "gmres" methods; got method "lusolve"'],
      [{ method: "pcg", preconditioner: "ilu0" }, 'Unknown preconditioner "ilu0". Preconditioners of "pcg"'],
      [
        { method: "gmres", preconditioner: "ic0" },
        'Unknown preconditioner "ic0". Preconditioners of "gmres"',
      ],
    ];
    for (const [solver, message] of preconditionerProblems) {
      const failure = attempt(() => new FEAScriptModel().setModelConfig("heatConduction", { solver }));
      assert(
        threw(failure, "INVALID_INPUT", message),
        `solver ${JSON.stringify(solver)} throws INVALID_INPUT: ${message}`,
      );
    }
    const kept = new FEAScriptModel();
    kept.setModelConfig("heatConduction", { solver: { method: "pcg", preconditioner: "ssor" } });
    applyMesh(kept, mesh1D);
    assert(
      kept.toConfig().solver?.preconditioner === "ssor",
      "toConfig keeps the preconditioner in the solver options",
    );

    // The default method: "pcg" (with "ic0") for the symmetric models, "lusolve" for the others; a general form
    // PDE with advection is not symmetric and falls back to "lusolve" without a warning
    const methodOf = (modelName, options) => {
      const model = new FEAScriptModel();
      model.setModelConfig(modelName, options);
      return model.resolveSolverMethod();
    };
    assert(
      methodOf("heatConduction") === "pcg" &&
        methodOf("eulerBernoulliBeam") === "pcg" &&
        methodOf("generalFormPDE") === "pcg" &&
        methodOf("generalFormPDE", { nonlinear: true }) === "lusolve" &&
        methodOf("frontPropagation") === "lusolve" &&
        methodOf("creepingFlow") === "lusolve" &&
        methodOf("heatConduction", { solver: { method: "lusolve" } }) === "lusolve",
      "the default solver method: pcg for heat conduction, the beam and the linear PDE; lusolve for the others",
    );
    const pdeWith = (B) =>
      attempt(() => {
        const model = new FEAScriptModel();
        model.setModelConfig("generalFormPDE", { coefficientFunctions: { A: 1, B, C: 0, D: 1 } });
        model.setGeometry({ line: 1 });
        model.setMeshConfig({ divisions: 8 });
        model.addBoundaryCondition("left", { type: "constantValue", value: 0 });
        model.addBoundaryCondition("right", { type: "constantValue", value: 0 });
        return model.solve();
      });
    const advection = pdeWith(5);
    const noAdvection = pdeWith(() => 0);
    const solverWarnings = advection.warnings.filter((m) => !m.includes("without any warranty")); // Not the license
    assert(
      advection.failure === null &&
        advection.result.info.method === "lusolve" &&
        solverWarnings.length === 0 &&
        noAdvection.result.info.method === "pcg",
      `a general form PDE with advection solves with "lusolve" without a warning, one without with "pcg" (got ${advection.result?.info.method}, ${solverWarnings.length} warnings)`,
    );
    const flowPreconditioner = attempt(() => {
      const model = new FEAScriptModel();
      model.setModelConfig("creepingFlow", { solver: { preconditioner: "ssor" } });
      model.validateSolverMethod();
    });
    assert(
      threw(
        flowPreconditioner,
        "INVALID_INPUT",
        'the default method of this creepingFlow model is "lusolve"',
      ),
      "a preconditioner without a method, on a model whose default is lusolve, throws INVALID_INPUT",
    );
    const deprecatedMethod = attempt(() => {
      const model = new FEAScriptModel();
      model.setModelConfig("heatConduction");
      model.setSolverMethod("lusolve");
      applyMesh(model, mesh1D);
      return model.toConfig();
    });
    assert(
      deprecatedMethod.result?.solver?.method === "lusolve",
      "toConfig keeps a method set with the deprecated setSolverMethod (for batch runs)",
    );
  }

  // Model and coefficient functions
  {
    const noModel = attempt(() => {
      const model = new FEAScriptModel();
      applyMesh(model, mesh1D);
      return model.solve();
    });
    assert(
      threw(noModel, "INVALID_INPUT", "No model is set"),
      "a solve without a model throws INVALID_INPUT",
    );

    const unknownModel = attempt(() => {
      const model = new FEAScriptModel();
      model.setModelConfig("heatConductionScrpt");
      applyMesh(model, mesh1D);
      return model.solve();
    });
    assert(
      threw(unknownModel, "INVALID_INPUT", 'Unknown model "heatConductionScrpt"'),
      "a misspelled model throws INVALID_INPUT",
    );

    const missingFunction = attempt(() =>
      solveGeneralForm({ type: "zeroGradient" }, { A: (x) => 1, B: (x) => 0, C: (x) => 0 }),
    );
    assert(
      threw(missingFunction, "INVALID_INPUT", "needs the coefficient D, a number or a function"),
      "a missing coefficient function throws INVALID_INPUT",
    );

    const misspelledCoefficient = attempt(() =>
      solveHeatConduction(
        {
          0: { type: "constantTemperature", temperature: 1 },
          1: { type: "constantTemperature", temperature: 5 },
        },
        { coefficientFunctions: { thermalConductivty: 2 } },
      ),
    );
    assert(
      threw(
        misspelledCoefficient,
        "INVALID_INPUT",
        "Coefficient thermalConductivty is not used by heatConduction",
        "Coefficients of this model: thermalConductivity, heatSource",
      ),
      "a coefficient that the model does not use (misspelled) throws INVALID_INPUT",
    );

    const nonlinearNameWhenLinear = attempt(() =>
      solveGeneralForm(
        { type: "zeroGradient" },
        {
          A: (x) => 1,
          B: (x) => 0,
          C: (x) => 0,
          D: (x) => 1,
          dDdu: (x, u) => 0,
        },
      ),
    );
    assert(
      nonlinearNameWhenLinear.failure === null,
      "dDdu is accepted for a linear general form PDE, where it is not needed",
    );

    const nanSource = attempt(() =>
      solveHeatConduction(
        {
          0: { type: "constantTemperature", temperature: 1 },
          1: { type: "constantTemperature", temperature: 5 },
        },
        { coefficientFunctions: { heatSource: (x) => (x > 0.5 ? NaN : 0) } },
      ),
    );
    assert(
      threw(nanSource, "NON_FINITE_VALUES", "NaN or infinite"),
      "a coefficient function that returns NaN throws NON_FINITE_VALUES, with lusolve",
    );
    for (const solverMethod of ["jacobi", "frontal"]) {
      const run = attempt(() => {
        const model = new FEAScriptModel();
        model.setModelConfig("heatConduction", {
          solver: { method: solverMethod },
          coefficientFunctions: { heatSource: (x) => (x > 0.5 ? NaN : 0) },
        });
        applyMesh(model, mesh1D);
        model.addBoundaryCondition("left", { type: "constantTemperature", temperature: 1 });
        model.addBoundaryCondition("right", { type: "constantTemperature", temperature: 5 });
        return model.solve();
      });
      assert(
        threw(run, "NON_FINITE_VALUES", "NaN or infinite"),
        `a coefficient function that returns NaN throws NON_FINITE_VALUES, with ${solverMethod}`,
      );
    }
  }

  // Mesh settings
  {
    const bcs = {
      left: { type: "constantTemperature", temperature: 1 },
      right: { type: "constantTemperature", temperature: 5 },
    };
    const zeroElements = attempt(() =>
      solveHeatConduction(bcs, {
        meshConfig: { ...mesh1D, meshConfig: { elementOrder: "linear", divisions: 0 } },
      }),
    );
    assert(
      threw(zeroElements, "INVALID_INPUT", "divisions must be a positive integer; got 0"),
      "zero elements throws INVALID_INPUT",
    );

    const noLength = attempt(() =>
      solveHeatConduction(bcs, { meshConfig: { ...mesh1D, geometry: { line: -1 } } }),
    );
    assert(
      threw(noLength, "INVALID_INPUT", "line must be a positive number"),
      "a negative mesh length throws INVALID_INPUT",
    );

    const noSize = attempt(() =>
      solveHeatConduction(bcs, { meshConfig: { ...mesh1D, meshConfig: { elementOrder: "linear" } } }),
    );
    assert(
      threw(noSize, "INVALID_INPUT", "needs a size", "or divisions"),
      "a mesh configuration without size or divisions throws INVALID_INPUT",
    );

    // The mesh settings of FEAScript 0.3 keep working, with a warning
    const oldForm = attempt(() => {
      const model = new FEAScriptModel();
      model.setModelConfig("heatConduction");
      model.setMeshConfig({ meshDimension: "1D", elementOrder: "linear", numElementsX: 4, maxX: 1 });
      model.addBoundaryCondition("0", { type: "constantTemperature", temperature: 1 });
      model.addBoundaryCondition("1", { type: "constantTemperature", temperature: 5 });
      return model.solve();
    });
    const newForm = solveHeatConduction(bcs);
    assert(
      !oldForm.failure &&
        oldForm.warnings.some((warning) => warning.includes("deprecated")) &&
        oldForm.result.solutionVector.every((value, i) => value === newForm.solutionVector[i]),
      "the mesh settings and boundary keys of 0.3 give the same solution as the geometry and the names",
    );

    const dimension3D = attempt(() => {
      const model = new FEAScriptModel();
      model.setModelConfig("heatConduction");
      model.setMeshConfig({ meshDimension: "3D", elementOrder: "linear", numElementsX: 4, maxX: 1 });
      return model.solve();
    });
    assert(
      threw(dimension3D, "INVALID_INPUT", 'Mesh dimension must be either "1D" or "2D"; got "3D"'),
      "a 3D mesh dimension throws INVALID_INPUT",
    );

    const linearFlow = attempt(() => {
      const model = new FEAScriptModel();
      model.setModelConfig("creepingFlow");
      model.setGeometry({ rectangle: [1, 1] });
      model.setMeshConfig({ elements: "quadrilaterals", elementOrder: "linear", divisions: [2, 2] });
      ["bottom", "left", "top", "right"].forEach((key) =>
        model.addBoundaryCondition(key, { type: "constantVelocity", u: 0, v: 0 }),
      );
      return model.solve();
    });
    assert(
      threw(linearFlow, "UNSUPPORTED_MESH", "requires quadratic elements"),
      "creeping flow with linear elements throws UNSUPPORTED_MESH",
    );
  }

  // A FEAScriptError thrown in the worker keeps its code and details on the way back
  {
    const throwHandler = Comlink.transferHandlers.get("throw");
    const sent = new FEAScriptError("INVALID_INPUT", "2 problems found", ["first", "second"]);
    const [serialized] = throwHandler.serialize({ value: sent });
    const received = attempt(() => throwHandler.deserialize(structuredClone(serialized)));
    assert(
      threw(received, "INVALID_INPUT", "2 problems found") &&
        received.failure.details.join() === "first,second",
      "a FEAScriptError keeps its code and details through the worker",
    );
    const [plainSerialized] = throwHandler.serialize({ value: new TypeError("plain") });
    const plain = attempt(() => throwHandler.deserialize(structuredClone(plainSerialized)));
    assert(plain.failure?.message === "plain", "other errors still go through the worker as before");
  }
}

// Solution vector format
{
  basicLog("");
  basicLog("[Solution vector format]");

  const SOLVER_TOLERANCE = 1e-6;

  // Minimal browser stubs: capture the trace passed to Plotly instead of rendering it
  let plottedTrace = null;
  globalThis.window = { innerWidth: 700 };
  globalThis.Plotly = {
    newPlot: (plotDivId, data) => {
      plottedTrace = data[0];
    },
  };

  const mesh2D = {
    geometry: { rectangle: [4, 2] },
    meshConfig: { elements: "quadrilaterals", elementOrder: "linear", divisions: [4, 2] },
  };
  const mesh1D = { geometry: { line: 1 }, meshConfig: { elementOrder: "linear", divisions: 4 } };

  // The Jacobi method is used with linear elements only (it requires diagonally dominant matrices)
  const cases = [
    {
      label: "heat conduction 1D",
      modelConfig: ["heatConduction"],
      meshConfig: mesh1D,
      boundaryConditions: {
        left: { type: "constantTemperature", temperature: 0 },
        right: { type: "constantTemperature", temperature: 1 },
      },
      solverMethods: ["lusolve", "jacobi", "frontal", "pcg", "gmres"],
      degreesOfFreedom: 5,
    },
    {
      label: "heat conduction 2D",
      modelConfig: ["heatConduction"],
      meshConfig: mesh2D,
      boundaryConditions: {
        bottom: { type: "constantTemperature", temperature: 200 },
        left: { type: "symmetry" },
        top: { type: "convection", h: 1, ambientTemperature: 20 },
        right: { type: "constantTemperature", temperature: 200 },
      },
      solverMethods: [
        "lusolve",
        "jacobi",
        "frontal",
        "pcg",
        "pcg/ssor",
        "pcg/ic0",
        "pcg/amg",
        "gmres",
        "gmres/jacobi",
      ],
      degreesOfFreedom: 15,
      plot: true,
    },
    {
      label: "front propagation 2D",
      modelConfig: ["frontPropagation"],
      meshConfig: mesh2D,
      boundaryConditions: {
        bottom: { type: "constantValue", value: 0 },
        left: { type: "constantValue", value: 0 },
        top: { type: "zeroGradient" },
        right: { type: "constantValue", value: 0 },
      },
      solverMethods: ["lusolve", "frontal", "gmres"],
      degreesOfFreedom: 15,
      plot: true,
    },
    {
      label: "general form PDE 1D",
      modelConfig: [
        "generalFormPDE",
        { coefficientFunctions: { A: () => 1, B: () => 0, C: () => 0, D: () => 1 } },
      ],
      meshConfig: mesh1D,
      boundaryConditions: {
        left: { type: "constantValue", value: 0 },
        right: { type: "constantValue", value: 0 },
      },
      solverMethods: ["lusolve", "jacobi", "pcg", "gmres"],
      degreesOfFreedom: 5,
    },
    {
      label: "nonlinear general form PDE 1D",
      modelConfig: [
        "generalFormPDE",
        {
          nonlinear: true,
          coefficientFunctions: {
            A: () => 1,
            B: () => 0,
            C: () => 0,
            D: (x, u) => u * u,
            dDdu: (x, u) => 2 * u,
          },
        },
      ],
      meshConfig: mesh1D,
      boundaryConditions: { left: { type: "constantValue", value: 1 }, right: { type: "zeroGradient" } },
      solverMethods: ["lusolve", "frontal", "pcg", "pcg/ssor", "pcg/ic0", "pcg/amg", "gmres"],
      degreesOfFreedom: 5,
    },
    {
      label: "creeping flow 2D",
      modelConfig: ["creepingFlow"],
      meshConfig: {
        geometry: { rectangle: [1, 1] },
        meshConfig: { elements: "quadrilaterals", elementOrder: "quadratic", divisions: [2, 2] },
      },
      boundaryConditions: {
        bottom: { type: "constantVelocity", u: 0, v: 0 },
        left: { type: "constantVelocity", u: 0, v: 0 },
        top: { type: "constantVelocity", u: 1, v: 0 },
        right: { type: "constantVelocity", u: 0, v: 0 },
      },
      solverMethods: ["lusolve"],
      // 25 velocity nodes (u and v) and 9 pressure nodes
      degreesOfFreedom: 59,
    },
    {
      label: "Euler-Bernoulli beam 1D",
      modelConfig: ["eulerBernoulliBeam", { coefficientFunctions: { EI: () => 1, q: () => -1 } }],
      meshConfig: { ...mesh1D, meshConfig: { elementOrder: "linear", divisions: 2 } },
      boundaryConditions: { 1: [{ type: "fixed" }], 3: [{ type: "force", force: -1 }] },
      solverMethods: ["lusolve", "pcg", "pcg/ssor", "pcg/ic0", "gmres", "gmres/jacobi"],
      // Deflection and rotation at 3 nodes
      degreesOfFreedom: 6,
    },
  ];

  // A solver method may name a preconditioner after a slash, e.g. "pcg/ic0"
  function runSimulation({ modelConfig, meshConfig, boundaryConditions }, solverMethod) {
    const [method, preconditioner] = solverMethod.split("/");
    const model = new FEAScriptModel();
    // The solver goes into the options of the model, beside its coefficient functions
    const [modelName, modelOptions = {}] = modelConfig;
    model.setModelConfig(modelName, {
      ...modelOptions,
      solver: { method, ...(preconditioner && { preconditioner }) },
    });
    applyMesh(model, meshConfig);
    Object.entries(boundaryConditions).forEach(([boundaryKey, condition]) => {
      model.addBoundaryCondition(boundaryKey, condition);
    });
    return { model, result: model.solve({ maxIterations: 200000, tolerance: 1e-10 }) };
  }

  // The fields each model returns, in order
  const expectedFields = {
    heatConduction: ["temperature"],
    generalFormPDE: ["u"],
    frontPropagation: ["u"],
    creepingFlow: ["velocityMagnitude", "u", "v", "p"],
    eulerBernoulliBeam: ["w", "theta"],
  };

  const largestDifference = (a, b) => Math.max(...Array.from(a, (value, i) => Math.abs(value - b[i])));

  for (const testCase of cases) {
    let referenceSolution = null;
    let referencePlot = null;

    for (const solverMethod of testCase.solverMethods) {
      const label = `${testCase.label}, ${solverMethod}`;
      const { model, result } = runSimulation(testCase, solverMethod);
      const { solutionVector } = result;

      assert(solutionVector instanceof Float64Array, `${label}: solution vector is a Float64Array`);
      assert(
        solutionVector.length === testCase.degreesOfFreedom,
        `${label}: ${testCase.degreesOfFreedom} entries (got ${solutionVector.length})`,
      );

      // Result shape
      const modelName = testCase.modelConfig[0];
      const { mesh, fields, fieldInfo } = result;
      const totalNodes = mesh?.nodes?.x?.length;
      assert(result.model === modelName, `${label}: result names the model (got ${result.model})`);
      assert(mesh === model.getMesh() && totalNodes > 0, `${label}: result has the mesh of the model`);
      assert(
        result.nodesCoordinates?.nodesXCoordinates.length === totalNodes,
        `${label}: result keeps the deprecated nodesCoordinates`,
      );
      const fieldNames = Object.keys(fields ?? {});
      assert(
        fieldNames.join() === expectedFields[modelName].join() &&
          Object.keys(fieldInfo ?? {}).join() === fieldNames.join(),
        `${label}: fields and fieldInfo are ${expectedFields[modelName].join(", ")} (got ${fieldNames.join(
          ", ",
        )})`,
      );
      assert(
        fieldNames.every(
          (name) =>
            fields[name] instanceof Float64Array &&
            fields[name].length === totalNodes &&
            fieldInfo[name].location === "nodes" &&
            fieldInfo[name].unit === null &&
            typeof fieldInfo[name].description === "string" &&
            fieldInfo[name].description.length > 0,
        ),
        `${label}: every field has one value per node, and its location, unit and description`,
      );
      // The worker sends the result with postMessage, which copies it as structuredClone does
      let cloned = null;
      try {
        cloned = structuredClone(result);
      } catch (error) {
        cloned = null;
      }
      assert(
        cloned !== null &&
          cloned.model === modelName &&
          cloned.mesh.nodes.x.length === totalNodes &&
          fieldNames.every(
            (name) =>
              cloned.fields[name].every((value, i) => value === fields[name][i]) &&
              cloned.fieldInfo[name].description === fieldInfo[name].description,
          ),
        `${label}: the result survives structuredClone, as sent by the worker`,
      );
      if (fieldNames.length === 1) {
        const field = fields[fieldNames[0]];
        assert(
          field !== solutionVector && field.every((value, i) => value === solutionVector[i]),
          `${label}: the field is a copy of the solution vector`,
        );
      }

      // Run report
      const { info } = result;
      const nonlinear = testCase.modelConfig[0] === "frontPropagation" || testCase.modelConfig[1]?.nonlinear;
      assert(
        info?.method === solverMethod.split("/")[0] && info.converged === true,
        `${label}: run report names the method and convergence (got ${JSON.stringify(info)})`,
      );
      const [reportMethod, reportPreconditioner] = solverMethod.split("/");
      const expectedPreconditioner =
        reportMethod === "pcg" || reportMethod === "gmres"
          ? reportPreconditioner ?? (reportMethod === "pcg" ? "ic0" : "ilu0")
          : null;
      assert(
        info.preconditioner === expectedPreconditioner,
        `${label}: run report preconditioner is ${JSON.stringify(
          expectedPreconditioner,
        )} (got ${JSON.stringify(info.preconditioner)})`,
      );
      assert(
        typeof info.solveTime === "number" && info.solveTime >= 0,
        `${label}: run report has the solve time (${info.solveTime} ms)`,
      );
      const iterative = solverMethod === "jacobi" || /^(pcg|gmres)/.test(solverMethod);
      assert(
        iterative ? info.iterations > 0 : info.iterations === null,
        `${label}: run report iterations ${iterative ? "counted" : "null"} (got ${info.iterations})`,
      );
      assert(
        solverMethod === "frontal" || nonlinear
          ? info.residual === null
          : info.residual >= 0 && info.residual < 1e-10,
        `${label}: run report residual ${
          solverMethod === "frontal" || nonlinear ? "null" : "below 1e-10"
        } (got ${info.residual})`,
      );
      assert(
        nonlinear ? info.newton?.iterations > 0 && info.newton.increment <= 1e-4 : info.newton === null,
        `${label}: run report Newton-Raphson ${
          nonlinear ? "iterations and increment" : "null"
        } (got ${JSON.stringify(info.newton)})`,
      );

      if (testCase.plot) {
        plottedTrace = null;
        plotInterpolatedSolution(model, result, "contour", "plotDiv");
      }

      if (referenceSolution === null) {
        referenceSolution = solutionVector;
        referencePlot = plottedTrace;
        continue;
      }

      const difference = largestDifference(solutionVector, referenceSolution);
      assert(
        difference < SOLVER_TOLERANCE,
        `${label}: matches lusolve, largest difference ${difference.toExponential(
          3,
        )} (tolerance ${SOLVER_TOLERANCE})`,
      );

      if (testCase.plot) {
        const plotDifference = Math.max(
          ...plottedTrace.z.map((value, i) =>
            value === null && referencePlot.z[i] === null ? 0 : Math.abs(value - referencePlot.z[i]),
          ),
        );
        assert(
          plotDifference < SOLVER_TOLERANCE,
          `${label}: interpolated contour plot matches lusolve, largest difference ${plotDifference.toExponential(
            3,
          )} (tolerance ${SOLVER_TOLERANCE})`,
        );
      }
    }
  }

  // Single unknown: the LU solver must still return a Float64Array (not a scalar)
  const { solutionVector: singleUnknown } = mathjsLUSolver([[2]], [4], { matrixType: "sparse" });
  assert(
    singleUnknown instanceof Float64Array && singleUnknown.length === 1 && singleUnknown[0] === 2,
    "LU solver, single unknown: Float64Array [2]",
  );
}

// Worker model options
{
  basicLog("");
  basicLog("[Worker model options]");

  const SOLVER_TOLERANCE = 1e-12;

  // Send the options as FEAScriptWorker does: structuredClone throws on functions, as postMessage does
  function sendToWorker(options) {
    return deserializeFunctions(structuredClone(serializeFunctions(options)));
  }

  // Function forms
  const rebuilt = sendToWorker({
    arrow: (x) => 2 * x,
    expression: function (x) {
      return 3 * x;
    },
    method(x) {
      return 4 * x;
    },
    twoArguments: (x, u) => x + u ** 2,
    number: 5,
    flag: true,
    nested: { inner: (x) => x - 1 },
  });
  assert(rebuilt.arrow(2) === 4, "Arrow function is rebuilt");
  assert(rebuilt.expression(2) === 6, "Function expression is rebuilt");
  assert(rebuilt.method(2) === 8, "Method is rebuilt");
  assert(rebuilt.twoArguments(1, 3) === 10, "Function of two arguments is rebuilt");
  assert(rebuilt.number === 5 && rebuilt.flag === true, "Numbers and booleans are kept");
  assert(rebuilt.nested.inner(3) === 2, "Function in a nested object is rebuilt");

  // Native functions have no source code to send
  let nativeError = null;
  try {
    serializeFunctions({ coefficientFunctions: { D: Math.sin } });
  } catch (error) {
    nativeError = error;
  }
  assert(nativeError !== null, "Native function is rejected with an error");

  // Every model gives the same solution with the options sent to the worker
  const testCases = [
    {
      label: "General form PDE (linear)",
      modelConfig: "generalFormPDE",
      options: {
        coefficientFunctions: {
          A: (x) => 1,
          B: (x) => -10,
          C: (x) => 0,
          D: (x) => 10 * Math.exp(-200 * Math.pow(x - 0.5, 2)),
        },
      },
      meshConfig: { geometry: { line: 1.0 }, meshConfig: { elementOrder: "quadratic", divisions: 20 } },
      boundaryConditions: { left: { type: "constantValue", value: 1 }, right: { type: "zeroGradient" } },
    },
    {
      label: "General form PDE (nonlinear)",
      modelConfig: "generalFormPDE",
      options: {
        nonlinear: true,
        maxIterations: 50,
        tolerance: 1e-8,
        coefficientFunctions: {
          A: (x) => 1,
          B: (x) => 0,
          C: (x) => 0,
          D: (x, u) => 0.5 * u ** 2,
          dDdu: (x, u) => 2 * 0.5 * u,
        },
      },
      meshConfig: { geometry: { line: 10.0 }, meshConfig: { elementOrder: "linear", divisions: 20 } },
      boundaryConditions: { left: { type: "constantValue", value: 1 }, right: { type: "zeroGradient" } },
    },
    {
      label: "Euler-Bernoulli beam",
      modelConfig: "eulerBernoulliBeam",
      options: {
        coefficientFunctions: {
          EI: (x) => 2.0e6,
          q: (x) => (x <= 5 ? -1000 : 0),
        },
      },
      meshConfig: { geometry: { line: 10 }, meshConfig: { elementOrder: "linear", divisions: 2 } },
      boundaryConditions: {
        1: [{ type: "fixed" }],
        2: [{ type: "pinned" }, { type: "moment", moment: 1250 }],
        3: [
          { type: "spring", stiffness: 200 },
          { type: "force", force: -2500 },
        ],
      },
    },
    {
      label: "Heat conduction (varying k and Q)",
      modelConfig: "heatConduction",
      options: {
        coefficientFunctions: {
          thermalConductivity: (x, y) => 1 + x + y,
          heatSource: 2,
        },
      },
      meshConfig: {
        geometry: { rectangle: [4, 2] },
        meshConfig: { elements: "quadrilaterals", elementOrder: "quadratic", divisions: [8, 4] },
      },
      boundaryConditions: {
        bottom: { type: "constantTemperature", temperature: 200 },
        left: { type: "symmetry" },
        top: { type: "convection", h: 1, ambientTemperature: 20 },
        right: { type: "constantTemperature", temperature: 200 },
      },
    },
    {
      label: "Creeping flow (varying viscosity)",
      modelConfig: "creepingFlow",
      options: {
        coefficientFunctions: {
          viscosity: (x, y) => 1 + x * y,
        },
      },
      meshConfig: {
        geometry: { rectangle: [4, 2] },
        meshConfig: { elements: "quadrilaterals", elementOrder: "quadratic", divisions: [4, 2] },
      },
      boundaryConditions: {
        bottom: { type: "constantVelocity", u: 0, v: 0 },
        left: { type: "constantVelocity", u: 0, v: 0 },
        top: { type: "constantVelocity", u: 1, v: 0 },
        right: { type: "constantVelocity", u: 0, v: 0 },
      },
    },
  ];

  for (const testCase of testCases) {
    const solveWith = (options) => {
      const model = new FEAScriptModel();
      model.setModelConfig(testCase.modelConfig, options);
      applyMesh(model, testCase.meshConfig);
      Object.entries(testCase.boundaryConditions).forEach(([boundaryKey, condition]) =>
        model.addBoundaryCondition(boundaryKey, condition),
      );
      return model.solve().solutionVector;
    };

    const reference = solveWith(testCase.options);
    const solution = solveWith(sendToWorker(testCase.options));
    const difference = Math.max(...reference.map((value, i) => Math.abs(value - solution[i])));
    assert(
      reference.length > 0 && solution.length === reference.length && difference < SOLVER_TOLERANCE,
      `${
        testCase.label
      }: same solution with the options sent to the worker, largest difference ${difference.toExponential(
        3,
      )}`,
    );
  }
}

// Plot input checks (Plotly and window are stubbed above)
{
  basicLog("");
  basicLog("[Plot input checks]");

  const plotFailure = (run) => {
    const { log, time, timeEnd } = console;
    Object.assign(console, { log() {}, time() {}, timeEnd() {} });
    try {
      run();
      return null;
    } catch (failure) {
      return failure;
    } finally {
      Object.assign(console, { log, time, timeEnd });
    }
  };
  const isInvalidInput = (failure, text) =>
    failure instanceof FEAScriptError && failure.code === "INVALID_INPUT" && failure.message.includes(text);

  const solveQuietly = (build) => {
    let solved;
    plotFailure(() => {
      solved = build();
    });
    return solved;
  };
  const heatModel = new FEAScriptModel();
  const heatResult = solveQuietly(() => {
    heatModel.setModelConfig("heatConduction");
    heatModel.setGeometry({ line: 1 });
    heatModel.setMeshConfig({ elementOrder: "linear", divisions: 4 });
    heatModel.addBoundaryCondition("left", { type: "constantTemperature", temperature: 1 });
    heatModel.addBoundaryCondition("right", { type: "constantTemperature", temperature: 5 });
    return heatModel.solve();
  });
  const beamModel = new FEAScriptModel();
  const beamResult = solveQuietly(() => {
    beamModel.setModelConfig("eulerBernoulliBeam", { coefficientFunctions: { EI: (x) => 1 } });
    beamModel.setGeometry({ line: 1 });
    beamModel.setMeshConfig({ elementOrder: "linear", divisions: 2 });
    beamModel.addBoundaryCondition("1", { type: "fixed" });
    beamModel.addBoundaryCondition("3", { type: "force", force: -1 });
    return beamModel.solve();
  });

  assert(
    plotFailure(() => plotSolution(heatModel, heatResult, "line", "plotDiv")) === null,
    "a 1D line plot draws",
  );
  assert(
    plotFailure(() => plotSolution(beamModel, beamResult, "line", "plotDiv", { field: "theta" })) === null,
    "a named field of the beam draws",
  );
  assert(
    isInvalidInput(
      plotFailure(() => plotSolution(beamModel, beamResult, "line", "plotDiv", { field: "rotation" })),
      'Unknown field "rotation". Available fields: w, theta',
    ),
    "an unknown field throws INVALID_INPUT",
  );
  assert(
    isInvalidInput(
      plotFailure(() => plotSolution(heatModel, heatResult, "line", "plotDiv", { field: "u" })),
      'Unknown field "u". Available fields: temperature',
    ),
    "a scalar model names its field, and an unknown field throws INVALID_INPUT",
  );
  const handBuiltResult = {
    solutionVector: heatResult.solutionVector,
    nodesCoordinates: heatResult.nodesCoordinates,
  };
  assert(
    isInvalidInput(
      plotFailure(() => plotSolution(heatModel, handBuiltResult, "line", "plotDiv", { field: "u" })),
      "has no named fields",
    ),
    "a field requested from a result without named fields throws INVALID_INPUT",
  );
  assert(
    isInvalidInput(
      plotFailure(() => plotSolution(heatModel, heatResult, "contour", "plotDiv")),
      'cannot draw a "contour" plot of a 1D mesh',
    ),
    "a contour plot of a 1D mesh throws INVALID_INPUT",
  );
  assert(
    isInvalidInput(
      plotFailure(() => plotInterpolatedSolution(heatModel, heatResult, "line", "plotDiv")),
      'cannot draw a "line" plot of a 1D mesh',
    ),
    "an interpolated plot of a 1D mesh throws INVALID_INPUT",
  );

  globalThis.document = { getElementById: (id) => (id === "plotDiv" ? {} : null) };
  try {
    assert(
      isInvalidInput(
        plotFailure(() => plotSolution(heatModel, heatResult, "line", "plotDvi")),
        "Could not find plot container with id: plotDvi",
      ),
      "a plot container that does not exist throws INVALID_INPUT",
    );
  } finally {
    delete globalThis.document;
  }
}

// Solver failures
{
  basicLog("");
  basicLog("[Solver failures]");

  const failureOf = (run) => {
    const { log, error, time, timeEnd } = console;
    Object.assign(console, { log() {}, error() {}, time() {}, timeEnd() {} });
    try {
      run();
      return null;
    } catch (failure) {
      return failure;
    } finally {
      Object.assign(console, { log, error, time, timeEnd });
    }
  };

  const beamModel = (solverMethod) => {
    const model = new FEAScriptModel();
    model.setModelConfig("eulerBernoulliBeam", {
      solver: { method: solverMethod },
      coefficientFunctions: { EI: () => 1e5 },
    });
    model.setGeometry({ line: 4 });
    model.setMeshConfig({ elementOrder: "linear", divisions: 4 });
    model.addBoundaryCondition("1", { type: "fixed" });
    model.addBoundaryCondition("5", { type: "force", force: -1000 });
    return model;
  };

  const flowModel = (solverMethod) => {
    const model = new FEAScriptModel();
    model.setModelConfig("creepingFlow", {
      solver: { method: solverMethod },
      coefficientFunctions: { viscosity: 1 },
    });
    model.setGeometry({ rectangle: [1, 1] });
    model.setMeshConfig({ elements: "quadrilaterals", elementOrder: "quadratic", divisions: [2, 2] });
    model.addBoundaryCondition("bottom", { type: "constantVelocity", u: 0, v: 0 });
    model.addBoundaryCondition("left", { type: "constantVelocity", u: 0, v: 0 });
    model.addBoundaryCondition("top", { type: "constantVelocity", u: 1, v: 0 });
    model.addBoundaryCondition("right", { type: "constantVelocity", u: 0, v: 0 });
    return model;
  };

  const unsupported = [
    ["Beam with frontal", beamModel("frontal")],
    ["Creeping flow with frontal", flowModel("frontal")],
    ["Creeping flow with jacobi", flowModel("jacobi")],
    ["Creeping flow with pcg", flowModel("pcg")],
    ["Creeping flow with gmres", flowModel("gmres")],
    ["Beam with jacobi-gpu in solve()", beamModel("jacobi-gpu")],
  ];
  for (const [name, model] of unsupported) {
    const failure = failureOf(() => model.solve());
    assert(
      failure instanceof FEAScriptError && failure.code === "UNSUPPORTED_SOLVER",
      `${name} throws UNSUPPORTED_SOLVER`,
    );
  }

  // PCG needs a symmetric matrix: an advection term makes the general form PDE non-symmetric
  const advectionModel = new FEAScriptModel();
  advectionModel.setModelConfig("generalFormPDE", {
    solver: { method: "pcg" },
    coefficientFunctions: { A: () => 1, B: () => 5, C: () => 0, D: () => 1 },
  });
  advectionModel.setGeometry({ line: 1 });
  advectionModel.setMeshConfig({ elementOrder: "linear", divisions: 8 });
  advectionModel.addBoundaryCondition("left", { type: "constantValue", value: 0 });
  advectionModel.addBoundaryCondition("right", { type: "constantValue", value: 1 });
  const nonSymmetric = failureOf(() => advectionModel.solve());
  assert(
    nonSymmetric instanceof FEAScriptError &&
      nonSymmetric.code === "UNSUPPORTED_SOLVER" &&
      nonSymmetric.message.includes("symmetric") &&
      nonSymmetric.message.includes('"lusolve"'),
    `PCG on an advection-diffusion general form PDE (non-symmetric) throws UNSUPPORTED_SOLVER (got ${nonSymmetric?.message})`,
  );

  // GMRES solves the same non-symmetric system, to the LU solution
  const advectionSolution = (method) => {
    advectionModel.setModelConfig("generalFormPDE", {
      solver: { method, tolerance: 1e-12 },
      coefficientFunctions: { A: () => 1, B: () => 5, C: () => 0, D: () => 1 },
    });
    return advectionModel.solve().solutionVector;
  };
  const luAdvection = advectionSolution("lusolve");
  const gmresAdvection = advectionSolution("gmres");
  assert(
    gmresAdvection.every((value, i) => Math.abs(value - luAdvection[i]) < 1e-9),
    "GMRES on the advection-diffusion general form PDE gives the LU solution",
  );

  const diverged = failureOf(() => beamModel("jacobi").solve());
  assert(
    diverged instanceof FEAScriptError && diverged.code === "NOT_CONVERGED",
    "Jacobi on a beam, which diverges, throws NOT_CONVERGED",
  );

  // solveAsync solves every model and method that solve() does, on one thread for a direct solver
  const beamOnce = beamModel("lusolve").solve();
  const beamAsync = await beamModel("lusolve").solveAsync();
  assert(
    beamAsync.solutionVector.every((value, i) => Object.is(value, beamOnce.solutionVector[i])) &&
      beamAsync.info.threads === 1,
    "solveAsync solves a beam with lusolve as solve() does, on one thread",
  );

  // A singular system reaches the solver, which finds it: the general-form PDE with no diffusion
  for (const solverMethod of ["frontal", "lusolve"]) {
    const model = new FEAScriptModel();
    model.setModelConfig("generalFormPDE", {
      solver: { method: solverMethod },
      coefficientFunctions: { A: () => 0, B: () => 0, C: () => 0, D: () => 1 },
    });
    model.setGeometry({ line: 1 });
    model.setMeshConfig({ elementOrder: "linear", divisions: 4 });
    model.addBoundaryCondition("left", { type: "constantValue", value: 1 });
    const failure = failureOf(() => model.solve());
    assert(
      failure?.code === "SINGULAR_MATRIX",
      `No diffusion in the general-form PDE with ${solverMethod} throws SINGULAR_MATRIX`,
    );
  }

  // A conductivity that is not positive, or a negative h, is refused before the solve: as a number with the input,
  // and as a function or formula at the first point where it is used, in the user's units
  const heatWall = (changes, solverMethod = "lusolve") =>
    new FEAScriptModel({
      model: "heatConduction",
      coefficients: { thermalConductivity: 1, heatSource: 0 },
      geometry: { line: 1 },
      meshConfig: { divisions: 4 },
      boundaryConditions: {
        left: { type: "constantTemperature", temperature: 1 },
        right: { type: "convection", h: 1, ambientTemperature: 0 },
      },
      solver: { method: solverMethod },
      ...changes,
    });
  for (const [label, changes, text, solverMethod] of [
    [
      "a negative conductivity",
      { coefficients: { thermalConductivity: -1 } },
      "thermalConductivity must be positive; got -1",
    ],
    [
      "a zero conductivity",
      { coefficients: { thermalConductivity: 0 } },
      "thermalConductivity must be positive; got 0",
    ],
    [
      "a conductivity function that gives 0",
      { coefficients: { thermalConductivity: () => 0 } },
      "must be positive everywhere in the domain; at (0.0528312) it is 0",
    ],
    [
      "a conductivity formula that is negative on the right, with the frontal solver",
      { coefficients: { thermalConductivity: "if(x > 0.5, -1, 1)" } },
      "at (0.552831) it is -1",
      "frontal",
    ],
    [
      "a conductivity formula that is negative on the right, in mm",
      {
        units: { length: "mm" },
        geometry: { line: 1000 },
        coefficients: { thermalConductivity: "if(x > 500, -1, 1)" },
      },
      "at (552.831) it is -1",
    ],
    [
      "a negative h",
      {
        boundaryConditions: {
          left: { type: "constantTemperature", temperature: 1 },
          right: { type: "convection", h: -5, ambientTemperature: 0 },
        },
      },
      'h of boundary condition "convection" on boundary right must be 0 or more; got -5',
    ],
  ]) {
    const failure = failureOf(() => heatWall(changes, solverMethod).solve());
    assert(
      failure instanceof FEAScriptError && failure.code === "INVALID_INPUT" && failure.message.includes(text),
      `${label} throws INVALID_INPUT saying "${text}" (got ${failure?.code}: ${failure?.message})`,
    );
  }
  assert(
    !failureOf(() =>
      heatWall({
        coefficients: { thermalConductivity: 1, heatSource: -3 },
        boundaryConditions: {
          left: { type: "constantTemperature", temperature: 1 },
          right: { type: "convection", h: 0, ambientTemperature: 0 },
        },
      }).solve(),
    ),
    "h = 0 and a negative heat source (a sink) still solve",
  );

  // The same for the viscosity of creeping flow and the bending stiffness EI of the beam
  const cavity = (viscosity, units) =>
    new FEAScriptModel({
      model: "creepingFlow",
      coefficients: { viscosity },
      geometry: { rectangle: units ? [1000, 1000] : [1, 1] },
      meshConfig: { elements: "quadrilaterals", elementOrder: "quadratic", divisions: [2, 2] },
      boundaryConditions: {
        bottom: { type: "constantVelocity", u: 0, v: 0 },
        left: { type: "constantVelocity", u: 0, v: 0 },
        top: { type: "constantVelocity", u: 1, v: 0 },
        right: { type: "constantVelocity", u: 0, v: 0 },
      },
      ...(units && { units }),
    });
  const cantilever = (EI) =>
    new FEAScriptModel({
      model: "eulerBernoulliBeam",
      coefficients: { EI },
      geometry: { line: 1 },
      meshConfig: { elementOrder: "linear", divisions: 4 },
      boundaryConditions: { 1: { type: "fixed" }, 5: { type: "force", force: -1 } },
    });
  for (const [label, model, text] of [
    ["a negative viscosity", () => cavity(-1), "viscosity must be positive; got -1"],
    ["a zero viscosity", () => cavity(0), "viscosity must be positive; got 0"],
    [
      "a viscosity function that is negative on the right",
      () => cavity((x) => (x > 0.5 ? -1 : 1)),
      "The coefficient viscosity must be positive everywhere in the domain; at (",
    ],
    [
      "a viscosity formula that is negative on the right, in mm",
      () => cavity("if(x > 500, -1, 1)", { length: "mm" }),
      "viscosity must be positive everywhere in the domain; at (5",
    ],
    [
      "an EI that gives 0",
      () => cantilever(() => 0),
      "The coefficient EI must be positive everywhere in the domain; at (0.",
    ],
    [
      "an EI formula that is negative near the tip",
      () => cantilever("if(x > 0.8, -2, 1)"),
      "EI must be positive everywhere in the domain; at (0.8",
    ],
  ]) {
    const failure = failureOf(() => model().solve());
    assert(
      failure instanceof FEAScriptError && failure.code === "INVALID_INPUT" && failure.message.includes(text),
      `${label} throws INVALID_INPUT saying "${text}" (got ${failure?.code}: ${failure?.message})`,
    );
  }
  assert(
    !failureOf(() => cavity((x) => 1 + x).solve()) && !failureOf(() => cantilever("2 - x").solve()),
    "a positive viscosity function and a positive EI formula still solve",
  );

  // Numbers for the coefficients that a model uses as functions, through setModelConfig: the beam refused them,
  // though setConfig took them. They solve as the constant functions, and toConfig keeps them as numbers
  const beamOf = (
    coefficientFunctions,
    conditions = { 1: { type: "fixed" }, 9: { type: "force", force: -1 } },
  ) => {
    const model = new FEAScriptModel();
    model.setModelConfig("eulerBernoulliBeam", { coefficientFunctions });
    model.setGeometry({ line: 2 });
    model.setMeshConfig({ elementOrder: "linear", divisions: 8 });
    Object.entries(conditions).forEach(([node, condition]) => model.addBoundaryCondition(node, condition));
    return model;
  };
  const deflectionOf = (model) => Array.from(model.solve().fields.w);
  const sameNumbers = (a, b) => a.length === b.length && a.every((value, i) => value === b[i]);
  assert(
    sameNumbers(
      deflectionOf(beamOf({ EI: 2, c0: 0.5, q: -1 })),
      deflectionOf(beamOf({ EI: () => 2, c0: () => 0.5, q: () => -1 })),
    ),
    "a beam with numbers for EI, c0 and q solves as with the constant functions",
  );
  const tip = deflectionOf(beamOf({ EI: 2 })).at(-1);
  assert(Math.abs(tip - -8 / 6) < 1e-9, `a cantilever with EI: 2 bends -PL³/3EI at the tip (got ${tip})`);
  assert(
    JSON.stringify(beamOf({ EI: 2, q: -1 }).toConfig().coefficients) === '{"EI":2,"q":-1}',
    "toConfig keeps the numbers of setModelConfig as numbers",
  );
  assert(
    failureOf(() => beamOf({ EI: 1, c0: 2 }, { 5: { type: "force", force: -1 } }).solve()) === null,
    "a beam on a foundation c0: 2, with no supports, solves",
  );
  for (const [label, coefficients, text] of [
    ["EI: -2", { EI: -2 }, "Coefficient EI must be positive; got -2."],
    ["EI: NaN", { EI: NaN }, "needs the coefficient EI, a number or a function"],
    ['c0: "a"', { EI: 1, c0: "a" }, 'Coefficient c0 must be a finite number or a function; got "a".'],
  ]) {
    const failure = failureOf(() => beamOf(coefficients).solve());
    assert(
      failure?.code === "INVALID_INPUT" && failure.message.includes(text),
      `a beam with ${label} throws INVALID_INPUT saying "${text}" (got ${failure?.code}: ${failure?.message})`,
    );
  }
  const pdeOf = (coefficientFunctions) => {
    const model = new FEAScriptModel();
    model.setModelConfig("generalFormPDE", { coefficientFunctions });
    model.setGeometry({ line: 1 });
    model.setMeshConfig({ divisions: 4 });
    model.addBoundaryCondition("left", { type: "constantValue", value: 0 });
    model.addBoundaryCondition("right", { type: "constantValue", value: 0 });
    return Array.from(model.solve().solutionVector);
  };
  assert(
    sameNumbers(pdeOf({ A: 1, B: 0, C: 0, D: 1 }), pdeOf({ A: () => 1, B: () => 0, C: () => 0, D: () => 1 })),
    "the general-form PDE with numbers solves as with the constant functions",
  );

  // Zero heat flux on every boundary: the temperature is not determined, for every solver method, in 1D and 2D
  const zeroFluxCases = [
    {
      label: "2D symmetry on every side, with a source",
      geometry: { rectangle: [2, 1] },
      conditions: ["bottom", "right", "top", "left"].map((name) => [name, { type: "symmetry" }]),
      heatSource: 1,
    },
    { label: "2D no conditions, no source", geometry: { rectangle: [2, 1] }, conditions: [], heatSource: 0 },
    {
      label: "2D convection with h = 0",
      geometry: { rectangle: [2, 1] },
      conditions: [["top", { type: "convection", h: 0, ambientTemperature: 20 }]],
      heatSource: 1,
    },
    {
      label: "1D symmetry at both ends",
      geometry: { line: 1 },
      conditions: [
        ["left", { type: "symmetry" }],
        ["right", { type: "symmetry" }],
      ],
      heatSource: 1,
    },
  ];
  for (const { label, geometry, conditions, heatSource } of zeroFluxCases) {
    for (const solverMethod of ["lusolve", "jacobi", "frontal"]) {
      const model = new FEAScriptModel();
      model.setModelConfig("heatConduction", {
        solver: { method: solverMethod },
        coefficientFunctions: { heatSource },
      });
      model.setGeometry(geometry);
      model.setMeshConfig(
        geometry.line ? { divisions: 4 } : { elements: "quadrilaterals", divisions: [4, 2] },
      );
      conditions.forEach(([name, condition]) => model.addBoundaryCondition(name, condition));
      const failure = failureOf(() => model.solve());
      assert(
        failure?.code === "SINGULAR_MATRIX" && failure.message.includes("constantTemperature"),
        `Zero flux on every boundary (${label}) with ${solverMethod} throws SINGULAR_MATRIX`,
      );
    }
  }
  {
    const model = new FEAScriptModel();
    model.setModelConfig("heatConduction", { solver: { method: "jacobi-gpu" } });
    model.setGeometry({ rectangle: [2, 1] });
    model.setMeshConfig({ elements: "quadrilaterals", divisions: [4, 2] });
    const asyncFailure = await model.solveAsync().then(
      () => null,
      (failure) => failure,
    );
    assert(
      asyncFailure?.code === "SINGULAR_MATRIX",
      "Zero flux on every boundary with solveAsync throws SINGULAR_MATRIX",
    );
  }
  {
    // One convection boundary is enough to fix the temperature
    const model = new FEAScriptModel();
    model.setModelConfig("heatConduction", { coefficientFunctions: { heatSource: 1 } });
    model.setGeometry({ rectangle: [2, 1] });
    model.setMeshConfig({ elements: "quadrilaterals", divisions: [4, 2] });
    model.addBoundaryCondition("top", { type: "convection", h: 2, ambientTemperature: 20 });
    assert(failureOf(() => model.solve()) === null, "One convection boundary with h > 0 solves");
  }

  // A beam whose supports leave a rigid motion (w = a + b x) free is a mechanism, for every solver method
  const beamWith = (solverMethod, conditions, extraCoefficients = {}) => {
    const model = new FEAScriptModel();
    model.setModelConfig("eulerBernoulliBeam", {
      solver: { method: solverMethod },
      coefficientFunctions: { EI: () => 1e5, ...extraCoefficients },
    });
    model.setGeometry({ line: 4 });
    model.setMeshConfig({ elementOrder: "linear", divisions: 4 });
    conditions.forEach(([node, condition]) => model.addBoundaryCondition(node, condition));
    return model;
  };
  const tipForce = ["5", { type: "force", force: -1000 }];
  const mechanismCases = [
    { label: "no supports", conditions: [tipForce] },
    { label: "a single pin", conditions: [["1", { type: "pinned" }], tipForce] },
    { label: "a single spring", conditions: [["1", { type: "spring", stiffness: 100 }], tipForce] },
    {
      label: "a pin and a spring at the same node",
      conditions: [["1", [{ type: "pinned" }, { type: "spring", stiffness: 100 }]], tipForce],
    },
    {
      label: "only rotations held",
      conditions: [["1", { type: "rotationFixed" }], ["3", { type: "rotation", rotation: 0 }], tipForce],
    },
    {
      label: "a pin and a spring with zero stiffness",
      conditions: [["1", { type: "pinned" }], ["3", { type: "spring", stiffness: 0 }], tipForce],
    },
  ];
  for (const { label, conditions } of mechanismCases) {
    for (const solverMethod of ["lusolve", "jacobi"]) {
      const failure = failureOf(() => beamWith(solverMethod, conditions).solve());
      assert(
        failure?.code === "SINGULAR_MATRIX" && failure.message.includes("support"),
        `A beam with ${label} with ${solverMethod} throws SINGULAR_MATRIX`,
      );
    }
  }
  const supportedCases = [
    { label: "a fixed end", conditions: [["1", { type: "fixed" }], tipForce] },
    { label: "two pins", conditions: [["1", { type: "pinned" }], ["3", { type: "pinned" }], tipForce] },
    {
      label: "a pin and a rotation held at another node",
      conditions: [["1", { type: "pinned" }], ["3", { type: "rotationFixed" }], tipForce],
    },
    {
      label: "a pin and a spring",
      conditions: [
        ["1", { type: "pinned" }],
        ["5", [{ type: "spring", stiffness: 100 }, tipForce[1]]],
      ],
    },
    {
      label: "a prescribed deflection and a pin",
      conditions: [
        ["1", { type: "deflection", deflection: 0.01 }],
        ["5", { type: "pinned" }],
      ],
    },
  ];
  for (const { label, conditions } of supportedCases) {
    assert(failureOf(() => beamWith("lusolve", conditions).solve()) === null, `A beam with ${label} solves`);
  }

  // An elastic foundation c0 can hold a beam with no supports or a single pin; c0 = 0 cannot
  const foundationCases = [
    { label: "no supports and a tip force", conditions: [tipForce], coefficients: {} },
    { label: "no supports and a distributed load", conditions: [], coefficients: { q: () => -100 } },
    { label: "a single pin", conditions: [["1", { type: "pinned" }], tipForce], coefficients: {} },
  ];
  // A foundation that is zero at every node and element midpoint, but not at the Gauss points of the assembly
  const stripFoundation = (x) => ((x > 0.05 && x < 0.45) || (x > 2.05 && x < 2.45) ? 1e4 : 0);
  {
    let result = null;
    const failure = failureOf(() => {
      result = beamWith("lusolve", [tipForce], { c0: stripFoundation }).solve();
    });
    const maxDeflection = result ? Math.max(...Array.from(result.solutionVector, Math.abs)) : NaN;
    assert(
      failure === null && maxDeflection > 0 && maxDeflection < 10,
      "A beam on a foundation that is non-zero only between nodes and midpoints, with no supports, solves",
    );
  }
  for (const { label, conditions, coefficients } of foundationCases) {
    let result = null;
    const failure = failureOf(() => {
      result = beamWith("lusolve", conditions, { c0: () => 1e4, ...coefficients }).solve();
    });
    const maxDeflection = result ? Math.max(...Array.from(result.solutionVector, Math.abs)) : NaN;
    assert(
      failure === null && maxDeflection > 0 && maxDeflection < 1,
      `A beam on an elastic foundation with ${label} solves`,
    );
  }
  {
    const failure = failureOf(() => beamWith("lusolve", [tipForce], { c0: () => 0 }).solve());
    assert(
      failure?.code === "SINGULAR_MATRIX" && failure.message.includes("support"),
      "A beam with c0 = 0 and no supports throws SINGULAR_MATRIX",
    );
  }

  // Creeping flow with no "constantVelocity" condition: the velocity is not determined
  const noVelocityCases = [
    { label: "no conditions", conditions: [] },
    {
      label: '"stressFree" on every side',
      conditions: ["bottom", "right", "top", "left"].map((name) => [name, { type: "stressFree" }]),
    },
  ];
  for (const { label, conditions } of noVelocityCases) {
    const model = new FEAScriptModel();
    model.setModelConfig("creepingFlow", { coefficientFunctions: { viscosity: 1 } });
    model.setGeometry({ rectangle: [1, 1] });
    model.setMeshConfig({ elements: "quadrilaterals", elementOrder: "quadratic", divisions: [2, 2] });
    conditions.forEach(([name, condition]) => model.addBoundaryCondition(name, condition));
    const failure = failureOf(() => model.solve());
    assert(
      failure?.code === "SINGULAR_MATRIX" && failure.message.includes("constantVelocity"),
      `Creeping flow with ${label} throws SINGULAR_MATRIX`,
    );
  }
  {
    // One velocity boundary is enough
    const model = new FEAScriptModel();
    model.setModelConfig("creepingFlow", { coefficientFunctions: { viscosity: 1 } });
    model.setGeometry({ rectangle: [1, 1] });
    model.setMeshConfig({ elements: "quadrilaterals", elementOrder: "quadratic", divisions: [2, 2] });
    model.addBoundaryCondition("left", { type: "constantVelocity", u: 1, v: 0 });
    assert(
      failureOf(() => model.solve()) === null,
      "Creeping flow with one constantVelocity boundary solves",
    );
  }

  // Creeping flow with the velocity set on every boundary: the inflow must equal the outflow
  {
    const velocity = (u, v) => ({ type: "constantVelocity", u, v });
    const wall = velocity(0, 0);
    const closedBox = (elements, conditions) => {
      const model = new FEAScriptModel();
      model.setModelConfig("creepingFlow", { coefficientFunctions: { viscosity: 1 } });
      model.setGeometry({ rectangle: [1, 1] });
      model.setMeshConfig({
        elements,
        elementOrder: "quadratic",
        ...(elements === "triangles" ? { size: 0.5 } : { divisions: [2, 2] }),
      });
      Object.entries(conditions).forEach(([name, condition]) => model.addBoundaryCondition(name, condition));
      return model;
    };
    for (const elements of ["quadrilaterals", "triangles"]) {
      const failure = failureOf(() =>
        closedBox(elements, { left: velocity(1, 0), right: wall, top: wall, bottom: wall }).solve(),
      );
      assert(
        failure?.code === "INVALID_INPUT" &&
          failure.message.includes("inflow (1.000)") &&
          failure.message.includes("outflow (0.000") &&
          failure.message.includes("stressFree"),
        `${elements}: an inflow with walls on the other sides throws INVALID_INPUT with both values`,
      );
      const mismatch = failureOf(() =>
        closedBox(elements, { left: velocity(1, 0), right: velocity(2, 0), top: wall, bottom: wall }).solve(),
      );
      assert(
        mismatch?.code === "INVALID_INPUT",
        `${elements}: an outflow twice the inflow throws INVALID_INPUT`,
      );
      const cases = {
        "a lid-driven cavity": { left: wall, right: wall, top: velocity(1, 0), bottom: wall },
        "the same inflow and outflow on opposite sides": {
          left: velocity(1, 0),
          right: velocity(1, 0),
          top: wall,
          bottom: wall,
        },
        'a "stressFree" outlet': {
          left: velocity(1, 0),
          right: { type: "stressFree" },
          top: wall,
          bottom: wall,
        },
      };
      for (const [label, conditions] of Object.entries(cases)) {
        assert(
          failureOf(() => closedBox(elements, conditions).solve()) === null,
          `${elements}: ${label} solves`,
        );
      }
    }
  }

  // Creeping flow with the velocity set on every boundary, but with no net flow to check
  {
    const velocity = (u, v) => ({ type: "constantVelocity", u, v });
    const solveBlocks = (blocks, conditions) => {
      const model = new FEAScriptModel();
      model.setModelConfig("creepingFlow", { coefficientFunctions: { viscosity: 1 } });
      model.setGeometry({ blocks });
      model.setMeshConfig({ elements: "quadrilaterals", elementOrder: "quadratic", divisions: [2, 2] });
      Object.entries(conditions).forEach(([name, condition]) => model.addBoundaryCondition(name, condition));
      return failureOf(() => model.solve());
    };
    // A lid-driven cavity turned by 30 degrees: the lid flux is round-off, the inflow and outflow are not equal
    const turn = ([x, y]) => [
      x * Math.cos(Math.PI / 6) - y * Math.sin(Math.PI / 6),
      x * Math.sin(Math.PI / 6) + y * Math.cos(Math.PI / 6),
    ];
    const square = {
      start: turn([0, 0]),
      boundaries: [
        { name: "bottom", to: turn([1, 0]) },
        { name: "right", to: turn([1, 1]) },
        { name: "lid", to: turn([0, 1]) },
        { name: "left" },
      ],
    };
    const c = Math.cos(Math.PI / 6);
    const s = Math.sin(Math.PI / 6);
    const wall = velocity(0, 0);
    assert(
      solveBlocks([square], { bottom: wall, right: wall, left: wall, lid: velocity(c, s) }) === null,
      "a lid-driven cavity turned by 30 degrees solves",
    );
    // The outlet is not in a named boundary: the side is stress-free, so the inflow needs no outflow
    const unnamed = {
      start: [0, 0],
      boundaries: [
        { name: "bottom", to: [1, 0] },
        { to: [1, 1] },
        { name: "top", to: [0, 1] },
        { name: "left" },
      ],
    };
    assert(
      solveBlocks([unnamed], { bottom: wall, top: wall, left: velocity(1, 0) }) === null,
      "an outlet in no named boundary is stress-free and solves",
    );

    // Boundaries of imported meshes: a line inside the domain, and a side in two boundaries
    const solveWithSides = (addedSides, conditions) => {
      const box = new FEAScriptModel();
      box.setGeometry({ rectangle: [1, 1] });
      box.setMeshConfig({ elements: "quadrilaterals", elementOrder: "quadratic", divisions: [2, 2] });
      const { version, dimension, nodes, elementBlocks, boundaries } = box.getMesh();
      const model = new FEAScriptModel();
      model.setModelConfig("creepingFlow", { coefficientFunctions: { viscosity: 1 } });
      const added = { sides: addedSides ?? boundaries.left.sides };
      model.setMesh({ version, dimension, nodes, elementBlocks, boundaries: { ...boundaries, added } });
      Object.entries(conditions).forEach(([name, condition]) => model.addBoundaryCondition(name, condition));
      return failureOf(() => model.solve());
    };
    const walls = { left: wall, right: wall, top: wall, bottom: wall };
    const innerSide = [[0, 3]]; // The right side of the first element, in the middle of the domain
    assert(
      solveWithSides(innerSide, { ...walls, added: velocity(1, 0) }) === null,
      "a plate that moves inside a closed domain solves",
    );
    assert(
      solveWithSides(innerSide, { ...walls, left: velocity(1, 0) })?.code === "INVALID_INPUT",
      "an inflow with no way out throws INVALID_INPUT, with an inner line that has no condition",
    );
    const inflow = velocity(1, 0);
    assert(
      solveWithSides(null, { ...walls, left: inflow, added: inflow, right: inflow }) === null,
      "an inflow side in two boundaries counts once",
    );
    assert(
      solveWithSides(null, { ...walls, left: wall, added: inflow }) === null,
      "a wall wins on a side in two boundaries, as in the assembly",
    );
  }

  // General form PDE with no "constantValue" condition and C = 0 everywhere: singular
  for (const divisions of [10, 3000]) {
    const model = new FEAScriptModel({
      model: "generalFormPDE",
      coefficients: { A: 1, B: 0, C: 0, D: 1 },
      geometry: { line: 1 },
      meshConfig: { elementOrder: "linear", divisions },
      boundaryConditions: { left: { type: "zeroGradient" }, right: { type: "zeroGradient" } },
    });
    const failure = failureOf(() => model.solve());
    assert(
      failure?.code === "SINGULAR_MATRIX" && failure.message.includes("constantValue"),
      `General form PDE with zeroGradient at both ends and C = 0 (${divisions} divisions) throws SINGULAR_MATRIX`,
    );
  }
  {
    const model = new FEAScriptModel({
      model: "generalFormPDE",
      coefficients: { A: 1, B: 0, C: () => 0, D: 1 },
      geometry: { line: 1 },
      meshConfig: { elementOrder: "quadratic", divisions: 10 },
      boundaryConditions: {},
    });
    const failure = failureOf(() => model.solve());
    assert(
      failure?.code === "SINGULAR_MATRIX" && failure.message.includes("constantValue"),
      "General form PDE with no boundary conditions and C = () => 0 throws SINGULAR_MATRIX",
    );
  }
  {
    // Non-zero reaction C fixes the solution without a constantValue boundary
    const model = new FEAScriptModel({
      model: "generalFormPDE",
      coefficients: { A: 1, B: 0, C: -1, D: 1 },
      geometry: { line: 1 },
      meshConfig: { elementOrder: "linear", divisions: 10 },
      boundaryConditions: { left: { type: "zeroGradient" }, right: { type: "zeroGradient" } },
    });
    let result = null;
    const failure = failureOf(() => {
      result = model.solve();
    });
    assert(
      failure === null && result.info.converged && result.solutionVector.every((u) => Math.abs(u + 1) < 1e-8),
      "General form PDE with zeroGradient at both ends and C = -1 still solves",
    );
  }
  {
    // Spatially varying C that is non-zero on part of the domain fixes the solution
    const model = new FEAScriptModel({
      model: "generalFormPDE",
      coefficients: { A: 1, B: 0, C: (x) => (x > 0.5 ? -1 : 0), D: 1 },
      geometry: { line: 1 },
      meshConfig: { elementOrder: "linear", divisions: 10 },
      boundaryConditions: { left: { type: "zeroGradient" }, right: { type: "zeroGradient" } },
    });
    let result = null;
    const failure = failureOf(() => {
      result = model.solve();
    });
    assert(
      failure === null && result.info.converged && result.solutionVector.every(Number.isFinite),
      "General form PDE with zeroGradient at both ends and piecewise non-zero C(x) still solves",
    );
  }
  {
    // Nonlinear D(u) can fix the solution even when C = 0 and no boundary has constantValue
    const model = new FEAScriptModel({
      model: "generalFormPDE",
      nonlinear: true,
      coefficients: { A: 1, B: 0, C: 0, D: "1 - u", dDdu: "-1" },
      geometry: { line: 1 },
      meshConfig: { elementOrder: "linear", divisions: 10 },
      boundaryConditions: { left: { type: "zeroGradient" }, right: { type: "zeroGradient" } },
    });
    let result = null;
    const failure = failureOf(() => {
      result = model.solve();
    });
    assert(
      failure === null && result.info.converged && result.solutionVector.every((u) => Math.abs(u - 1) < 1e-8),
      'Nonlinear general form PDE with zeroGradient at both ends, C = 0, and D = "1 - u" still solves',
    );
  }

  assert(failureOf(() => flowModel("lusolve").solve()) === null, "Creeping flow still solves with lusolve");
  assert(failureOf(() => beamModel("lusolve").solve()) === null, "A beam still solves with lusolve");
}

// The license notice: once per process, not once per model. A new process starts from a clean state
{
  basicLog("");
  basicLog("[License notice]");
  const source = new URL("../../src/FEAScript.js", import.meta.url).href;
  const script = `
    const { FEAScriptModel } = await import(${JSON.stringify(source)});
    for (let i = 0; i < 3; i++) {
      new FEAScriptModel({ model: "heatConduction", geometry: { line: 1 }, meshConfig: { divisions: 2 } });
    }`;
  const run = spawnSync(process.execPath, ["--input-type=module", "-e", script], { encoding: "utf8" });
  const notices = `${run.stdout}${run.stderr}`.split("without any warranty").length - 1;
  assert(run.status === 0 && notices === 1, `three models print the license notice once (got ${notices})`);
}

// Worker start. Node has no web workers, so these replace the step that starts one
{
  basicLog("");
  basicLog("[Worker start]");

  const START_TIME = 20; // Milliseconds

  class StartingWorker extends FEAScriptWorker {
    async _initWorker() {
      await new Promise((resolve) => setTimeout(resolve, START_TIME));
      this.feaWorker = { ping: async () => true };
      this.isReady = true;
    }
  }

  class FailingWorker extends FEAScriptWorker {
    async _initWorker() {
      throw new Error("No worker");
    }
  }

  const startTime = performance.now();
  const answer = await new StartingWorker().ping();
  const waited = performance.now() - startTime;
  assert(
    answer === true && waited < 500,
    `A call waits only until the worker is ready (${waited.toFixed(0)} ms)`,
  );

  const failure = await new FailingWorker().ping().catch((error) => error.message);
  assert(failure === "No worker", "A worker that fails to start reports the failure to the waiting call");
}

// ─── Console output ─────────────────────────────────────────────

{
  basicLog("");
  basicLog("[Console output]");

  const level = getLogLevel();
  const printed = [];
  const nodeWarnings = [];
  const original = { log: console.log, info: console.info };
  const onWarning = (warning) => nodeWarnings.push(warning.message);
  // Warnings still print at "none" (errors and warnings only), so only the other lines are kept
  console.log = (...parts) => {
    if (!String(parts[0]).includes("[WARN]")) printed.push(parts.join(" "));
  };
  console.info = console.log;
  process.on("warning", onWarning);
  logSystem("none");

  const advection = (method) =>
    new FEAScriptModel({
      model: "generalFormPDE",
      coefficients: { A: 1, B: 1, C: 0, D: 1 },
      geometry: { line: 1 },
      meshConfig: { divisions: 8 },
      boundaryConditions: {
        left: { type: "constantValue", value: 0 },
        right: { type: "constantValue", value: 1 },
      },
      solver: { method },
    });
  const attempt = (run) => {
    try {
      run();
    } catch {
      // The failures are the point here: they must not leave a timer running
    }
  };
  attempt(() => advection("pcg").solve()); // Throws in the linear solver: the matrix is not symmetric
  attempt(() => {
    const model = advection("lusolve");
    model.setConfig({ ...model.toConfig(), coefficients: { A: 1, B: 0, C: 0, D: "sqrt(x - 2)" } });
    model.solve(); // Throws NON_FINITE_VALUES
  });
  for (const method of ["lusolve", "frontal", "gmres"]) advection(method).solve();
  // Node reports a timer label used twice on a later turn of the event loop
  await new Promise((resolve) => setTimeout(resolve, 20));

  process.off("warning", onWarning);
  Object.assign(console, original);
  logSystem(level);
  assert(
    printed.length === 0,
    `with logSystem("none"), solves print nothing but warnings (got ${printed.length} lines: ${printed
      .slice(0, 2)
      .join(" | ")})`,
  );
  assert(
    !nodeWarnings.some((message) => message.includes("already exists")),
    `solves that throw leave no timer running (got ${nodeWarnings.join(" | ")})`,
  );
}

{
  basicLog("");
  basicLog("Newton-Raphson convergence");
  // u'' = 0 with the same value at both ends, so the solution is that value
  const constantSolution = (value, divisions, method) => {
    const model = new FEAScriptModel();
    model.setModelConfig("generalFormPDE", {
      nonlinear: true,
      coefficientFunctions: { A: 1, B: 0, C: 0, D: 0, dDdu: 0 },
      solver: { method },
    });
    model.setGeometry({ line: 1 });
    model.setMeshConfig({ divisions });
    model.addBoundaryCondition("left", { type: "constantValue", value });
    model.addBoundaryCondition("right", { type: "constantValue", value });
    return model.solve().solutionVector;
  };
  for (const method of ["lusolve", "frontal"]) {
    for (const [value, divisions] of [
      [50, 10],
      [300, 1000],
      [1, 20000],
      [1e-5, 10],
      [1e-9, 10],
    ]) {
      let largestError = Infinity;
      try {
        largestError = constantSolution(value, divisions, method).reduce(
          (largest, u) => Math.max(largest, Math.abs(u - value)),
          0,
        );
      } catch (error) {
        errorLog(error.message);
      }
      assert(
        largestError < 1e-8 * value,
        `nonlinear PDE, u = ${value}, ${divisions} elements, "${method}": largest error ${largestError}`,
      );
    }
  }

  // u = s v(x), with v'' = 20 v³ + d(x) and v = 1 + sin(πx): the relative error must not depend on the scale s
  for (const scale of [1, 1e-5, 1e-8]) {
    const exact = (x) => 1 + Math.sin(Math.PI * x);
    const model = new FEAScriptModel();
    model.setModelConfig("generalFormPDE", {
      nonlinear: true,
      coefficientFunctions: {
        A: 1,
        B: 0,
        C: 0,
        D: (x, u) =>
          scale * (20 * (u / scale) ** 3 - Math.PI ** 2 * Math.sin(Math.PI * x) - 20 * exact(x) ** 3),
        dDdu: (x, u) => 60 * (u / scale) ** 2,
      },
    });
    model.setGeometry({ line: 1 });
    model.setMeshConfig({ elementOrder: "quadratic", divisions: 40 });
    model.addBoundaryCondition("left", { type: "constantValue", value: scale });
    model.addBoundaryCondition("right", { type: "constantValue", value: scale });
    const result = model.solve();
    const relativeError = Math.max(
      ...result.mesh.nodes.x.map((x, i) => Math.abs(result.solutionVector[i] / scale - exact(x))),
    );
    assert(relativeError < 1e-5, `nonlinear PDE of size ${scale}: largest relative error ${relativeError}`);
  }
  assert(
    constantSolution(0, 10, "lusolve").every((u) => u === 0),
    "nonlinear PDE with the solution 0 converges",
  );

  for (const length of [20, 1000]) {
    const model = new FEAScriptModel();
    model.setModelConfig("frontPropagation");
    model.setGeometry({ line: length });
    model.setMeshConfig({ divisions: 400 });
    model.addBoundaryCondition("left", { type: "constantValue", value: 0 });
    let end = NaN;
    try {
      end = model.solve().solutionVector.at(-1);
    } catch (error) {
      errorLog(error.message);
    }
    assert(
      Math.abs(end - length) < 0.01 * length,
      `front propagation over ${length} units: distance ${end} at the end`,
    );
  }

  // Bratu: u'' + λ exp(u) = 0 has no solution for λ above 3.51
  const bratu = new FEAScriptModel();
  bratu.setModelConfig("generalFormPDE", {
    nonlinear: true,
    coefficientFunctions: {
      A: 1,
      B: 0,
      C: 0,
      D: (x, u) => -10 * Math.exp(u),
      dDdu: (x, u) => -10 * Math.exp(u),
    },
  });
  bratu.setGeometry({ line: 1 });
  bratu.setMeshConfig({ divisions: 20 });
  bratu.addBoundaryCondition("left", { type: "constantValue", value: 0 });
  bratu.addBoundaryCondition("right", { type: "constantValue", value: 0 });
  let bratuError = null;
  try {
    bratu.solve();
  } catch (error) {
    bratuError = error;
  }
  assert(
    bratuError?.code === "NOT_CONVERGED",
    `a problem without a solution throws NOT_CONVERGED (got ${bratuError?.code}: ${bratuError?.message})`,
  );
}

{
  basicLog("");
  basicLog("Pressure level of creeping flow");
  const velocity = (u, v) => ({ type: "constantVelocity", u, v });
  // Flow driven in at the left; "right" is the outlet
  const solveFlow = (elements, outlet) => {
    const model = new FEAScriptModel();
    model.setModelConfig("creepingFlow", { coefficientFunctions: { viscosity: 1 } });
    model.setGeometry({
      shape: {
        start: [0, 0],
        boundaries: [
          { name: "bottom", to: [2, 0] },
          { name: "right", to: [2, 1] },
          { name: "top", to: [0, 1] },
          { name: "left" },
        ],
      },
    });
    model.setMeshConfig({
      elements,
      elementOrder: "quadratic",
      ...(elements === "triangles" ? { size: 0.4 } : { divisions: [6, 4] }),
    });
    model.addBoundaryCondition("left", velocity(1, 0));
    model.addBoundaryCondition("top", velocity(0, 0));
    model.addBoundaryCondition("bottom", velocity(0, 0));
    if (outlet) model.addBoundaryCondition("right", outlet);
    return model.solve().solutionVector;
  };
  for (const elements of ["quadrilaterals", "triangles"]) {
    const stressFree = solveFlow(elements, { type: "stressFree" });
    const noCondition = solveFlow(elements, null);
    assert(
      noCondition.every((value, i) => value === stressFree[i]),
      `${elements}: an outlet without a condition gives the same flow as "stressFree"`,
    );
    const closed = solveFlow(elements, velocity(1, 0));
    // The pressure unknowns follow the velocities; the one of the first corner node is fixed at 0
    assert(
      closed.every(Number.isFinite) && closed.includes(0, closed.length / 2) && Math.max(...closed) < 1e4,
      `${elements}: velocities on the whole boundary still solve, with the pressure fixed at a node`,
    );
  }
}

{
  basicLog("");
  basicLog("Evenly spaced beams");
  // The deflection and rotation of each node have an exact zero between them, which the preconditioners must keep
  for (const divisions of [200, 1000]) {
    const model = new FEAScriptModel();
    model.setModelConfig("eulerBernoulliBeam", { coefficientFunctions: { EI: 1e6, q: -100 } });
    model.setGeometry({ line: 5 });
    model.setMeshConfig({ divisions });
    model.addBoundaryCondition("1", { type: "fixed" });
    const { fields, info } = model.solve();
    const tip = fields.w[fields.w.length - 1];
    const exact = (-100 * 5 ** 4) / (8 * 1e6);
    assert(
      info.method === "pcg" && info.iterations <= 5 && Math.abs(tip / exact - 1) < 1e-3,
      `${divisions} elements: "pcg" with "ic0" converges in ${info.iterations} iterations (tip ${tip}, exact ${exact})`,
    );
  }
}

{
  basicLog("");
  basicLog("Frontal solver with zeros on the diagonal");
  // With linear elements and C = 3 / h², the reaction cancels the diffusion on the diagonal of the inner nodes
  for (const [divisions, B] of [
    [5, 0],
    [9, 20],
    [41, 100],
  ]) {
    const solveWith = (method) => {
      const model = new FEAScriptModel();
      model.setModelConfig("generalFormPDE", {
        solver: { method },
        coefficientFunctions: { A: 1, B, C: 3 * divisions ** 2, D: 1 },
      });
      model.setGeometry({ line: 1 });
      model.setMeshConfig({ elementOrder: "linear", divisions });
      model.addBoundaryCondition("left", { type: "constantValue", value: 1 });
      model.addBoundaryCondition("right", { type: "constantValue", value: 3 });
      return model.solve().solutionVector;
    };
    const reference = solveWith("lusolve");
    let largestDifference = NaN;
    try {
      const frontal = solveWith("frontal");
      const largest = (values) => Math.max(...values.map(Math.abs));
      largestDifference = largest(reference.map((value, i) => value - frontal[i])) / largest(reference);
    } catch (error) {
      errorLog(error.message);
    }
    assert(
      largestDifference < 1e-9,
      `${divisions} elements, B = ${B}: matches LU (largest relative difference ${largestDifference})`,
    );
  }
}

basicLog("");
if (failed > 0) {
  errorLog(`${passed} passed, ${failed} failed.`);
} else {
  basicLog(`${passed} passed, ${failed} failed.`);
}
basicLog("================================");
if (failed > 0) process.exit(1);
