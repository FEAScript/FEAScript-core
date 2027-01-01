/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2027 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

// Internal imports
import { newtonRaphsonSteps, runLinearSolves } from "./solvers/newtonRaphson.js";
import { shouldFallBack, solveLinearSystem, solveLinearSystemAsync } from "./solvers/linearSystemSolver.js";
import { gmresPreconditioners, pcgPreconditioners } from "./solvers/preconditioners.js";
import { generateMesh, prepareMesh, readMesh, readMeshConfig } from "./mesh/meshUtils.js";
import { getBoundarySides } from "./elements/basisFunctions.js";
import { readGeometry, translateOldMeshConfig } from "./mesh/geometry.js";
import { assembleFrontPropagationMat, assembleFrontPropagationFront } from "./physics/frontPropagation.js";
import {
  assembleGeneralFormPDEMat,
  assembleGeneralFormPDEFront,
  assembleGeneralFormPDENonlinearMat,
  assembleGeneralFormPDENonlinearFront,
} from "./physics/generalFormPDE.js";
import { assembleHeatConductionMat, assembleHeatConductionFront } from "./physics/heatConduction.js";
import { ThermalBoundaryConditions } from "./physics/thermalBoundaryConditions.js";
import { GenericBoundaryConditions } from "./physics/genericBoundaryConditions.js";
import { assembleCreepingFlowMatrix, extractCreepingFlowFields } from "./physics/creepingFlow.js";
import {
  assembleEulerBernoulliBeamMat,
  extractEulerBernoulliBeamFields,
} from "./physics/eulerBernoulliBeam.js";
import { runFrontalSolver } from "./solvers/frontalSolver.js";
import { BasisFunctions } from "./elements/basisFunctions.js";
import { NumericalIntegration } from "./elements/numericalIntegration.js";
import { functionsInConfig, mergeRunConfig, runError } from "./utilities/batchConfig.js";
import { describeValue, FEAScriptError } from "./utilities/errors.js";
import { compileFormula } from "./utilities/formula.js";
import { quantityUnits, readUnits } from "./utilities/units.js";
import { version } from "./version.js";
import { buildResultFields } from "./visualization/solutionFields.js";
import { logicalCores, runBatchInWorkers, workersAvailable } from "./workers/batchPool.js";
import { basicLog, debugLog, showLicenseNotice, warnLog, warnOnce } from "./utilities/logging.js";

/**
 * @import { ModelName, ModelOptions, ModelConfig, ToConfigOptions, Geometry, MeshConfig, Mesh, MeshInput,
 *  SolverOptions, SolverMethod, BoundaryCondition, ArrayBoundaryCondition, SolveOptions, SolveResult, Units,
 *  Quantity, BatchRun, SolveBatchOptions, SolveAsyncOptions } from "./types.js"
 */

// Model names. The names of FEAScript 0.3, with the "Script" suffix, still work with a warning
const deprecatedModelNames = {
  heatConductionScript: "heatConduction",
  generalFormPDEScript: "generalFormPDE",
  frontPropagationScript: "frontPropagation",
  creepingFlowScript: "creepingFlow",
  eulerBernoulliBeamScript: "eulerBernoulliBeam",
};

// Boundary condition types of each model, with the names of their parameters in the order of the internal array
// form [type, ...values]. An optional parameter may be left out (the Euler-Bernoulli beam conditions are given per
// node, as a list of conditions)
const boundaryConditionParameters = {
  heatConduction: {
    constantTemperature: [{ name: "temperature" }],
    convection: [{ name: "h", nonNegative: true }, { name: "ambientTemperature" }],
    symmetry: [],
  },
  generalFormPDE: { constantValue: [{ name: "value" }], zeroGradient: [] },
  frontPropagation: { constantValue: [{ name: "value" }], zeroGradient: [] },
  creepingFlow: { constantVelocity: [{ name: "u" }, { name: "v" }], stressFree: [] },
  eulerBernoulliBeam: {
    fixed: [],
    pinned: [],
    rotationFixed: [],
    deflection: [{ name: "deflection", optional: true }],
    rotation: [{ name: "rotation", optional: true }],
    force: [{ name: "force" }],
    moment: [{ name: "moment" }],
    spring: [{ name: "stiffness" }, { name: "referenceDeflection", optional: true }],
  },
};

// The parameters of each boundary condition type, whatever the model (a type has the same parameters in every
// model that has it)
const parametersByType = Object.assign({}, ...Object.values(boundaryConditionParameters));

// Boundary condition types that were removed, with what replaces them
const removedBoundaryConditionTypes = {
  constantTemp: 'renamed "constantTemperature" in FEAScript 0.3.0, and the old name was removed in 0.4.0',
};

// Boundary condition types of each model, with the [smallest, largest] count of numbers after the type
const boundaryConditionValueCounts = Object.fromEntries(
  Object.entries(boundaryConditionParameters).map(([modelName, types]) => [
    modelName,
    Object.fromEntries(
      Object.entries(types).map(([type, parameters]) => [
        type,
        [parameters.filter((parameter) => !parameter.optional).length, parameters.length],
      ]),
    ),
  ]),
);

// Coefficients that must be positive: a number is checked with the input, a function or formula where it is used
const positiveCoefficients = {
  heatConduction: ["thermalConductivity"],
  creepingFlow: ["viscosity"],
  eulerBernoulliBeam: ["EI"],
};

/**
 * Function to check a coefficient function where it is used, in the user's units: one that gives zero or a
 * negative value somewhere makes the problem meaningless, and would solve without a word
 * @param {string} name - The name of the coefficient
 * @param {Function} coefficient - The function of the user, of the position in the user's length unit
 * @returns {Function} The same function, which throws INVALID_INPUT, naming the point, for a value that is not positive
 */
function checkedPositive(name, coefficient) {
  const coordinate = (value) => String(Number(value.toPrecision(6)));
  return (...position) => {
    const value = coefficient(...position);
    if (typeof value === "number" && value <= 0) {
      const point = position
        .slice(0, 2)
        .filter((entry) => typeof entry === "number")
        .map(coordinate);
      throw new FEAScriptError(
        "INVALID_INPUT",
        `The coefficient ${name} must be positive everywhere in the domain; at (${point.join(
          ", ",
        )}) it is ${value}.`,
      );
    }
    return value;
  };
}

// Coefficient functions of each model: each is a function or a number. The required, nonlinear and functions ones
// are used as functions by the model, so a number is made a constant function for the solve
const coefficientFunctionNames = {
  heatConduction: { required: [], optional: ["thermalConductivity", "heatSource"] },
  generalFormPDE: { required: ["A", "B", "C", "D"], optional: [], nonlinear: ["dDdu"] },
  frontPropagation: { required: [], optional: [] },
  creepingFlow: { required: [], optional: ["viscosity"] },
  eulerBernoulliBeam: { required: ["EI"], optional: [], functions: ["c0", "q"] },
};

// Milliseconds. About the time workers take to start and load the library, from Node.js on a desktop. A batch on
// "auto" threads stays in the calling thread when its runs would take less than this there
const workerStartupTime = 2000;

// solveAsync with threads: "auto" uses one thread below this number of unknowns, where starting the threads and
// meeting at the barrier cost more than they save, and at most autoThreads above it: the matrix-vector product is
// limited by memory bandwidth, and 8 threads were no faster than 4 (#139). From the threads benchmark
// (FEAScript-benchmark, heatConduction2DFinThreads, Ryzen 5 9600X): PCG with Jacobi on 4 threads was 1.1× faster
// than one thread at 5,151 unknowns (less than the start of the pool on a first solve) and 2.2× at 20,301
const autoThreadsMinimumUnknowns = 10000;
const autoThreads = 4;

// The solver methods that run on several threads (with the "jacobi" preconditioner for "pcg" and "gmres")
const threadedSolverMethods = ["pcg", "gmres", "jacobi"];

// Text of a value in a message: strings in quotes, so that "5" and 5 can be told apart

// Solver methods of solve() for each model. "jacobi-gpu" runs through solveAsync()
const supportedSolverMethods = {
  heatConduction: ["lusolve", "jacobi", "frontal", "pcg", "gmres"],
  generalFormPDE: ["lusolve", "jacobi", "frontal", "pcg", "gmres"],
  frontPropagation: ["lusolve", "jacobi", "frontal", "gmres"],
  creepingFlow: ["lusolve"],
  eulerBernoulliBeam: ["lusolve", "jacobi", "pcg", "gmres"],
};

// Every solver method, for the check of the solver options
const solverMethods = ["lusolve", "jacobi", "frontal", "pcg", "gmres", "jacobi-gpu"];

// The solver method of a model whose method is not set (see resolveSolverMethod): "pcg", with the "ic0"
// preconditioner, for the models whose system is symmetric positive definite, and "lusolve" for the others. The
// lite build, which has no "lusolve", uses "frontal" for both (rollup.lite.config.js)
const defaultSolverMethod = "lusolve";
const symmetricDefaultSolverMethod = "pcg";

// The preconditioners of each iterative method that takes one
const preconditionersOfMethod = { pcg: pcgPreconditioners, gmres: gmresPreconditioners };

// Keys of the solver options
const solverOptionKeys = ["method", "maxIterations", "tolerance", "preconditioner"];

// The physical quantities of each model, for setUnits. The general form PDE and front propagation take no units:
// their coefficients have no fixed physical meaning, so converting the length alone would change what they mean
const modelQuantities = {
  heatConduction: ["length", "temperature", "thermalConductivity", "heatTransferCoefficient", "heatSource"],
  creepingFlow: ["length", "velocity", "viscosity", "pressure"],
  eulerBernoulliBeam: [
    "length",
    "bendingStiffness",
    "distributedLoad",
    "foundationStiffness",
    "force",
    "moment",
    "springStiffness",
    "angle",
  ],
};

// The quantity of each coefficient and boundary condition parameter that has one
const coefficientQuantities = {
  thermalConductivity: "thermalConductivity",
  heatSource: "heatSource",
  viscosity: "viscosity",
  EI: "bendingStiffness",
  q: "distributedLoad",
  c0: "foundationStiffness",
};
const parameterQuantities = {
  temperature: "temperature",
  ambientTemperature: "temperature",
  h: "heatTransferCoefficient",
  u: "velocity",
  v: "velocity",
  deflection: "length",
  referenceDeflection: "length",
  rotation: "angle",
  force: "force",
  moment: "moment",
  stiffness: "springStiffness",
};

/**
 * Function to find the units that a model cannot take: any units for a model without physical units, and
 * quantities that the model does not have
 * @param {string} modelName - The model name
 * @param {object} units - The units by quantity
 * @returns {string[]} The problems found
 */
function findUnitProblems(modelName, units) {
  const quantities = modelQuantities[modelName];
  if (!quantities) {
    return [
      `${modelName} takes no units: its coefficients have no fixed physical meaning. Leave out the units and give the inputs in any consistent units.`,
    ];
  }
  return Object.keys(units)
    .filter((quantity) => Object.hasOwn(quantityUnits, quantity) && !quantities.includes(quantity))
    .map((quantity) => `${modelName} has no quantity ${quantity}. Its quantities: ${quantities.join(", ")}.`);
}

/**
 * Function to record the run report of a linear solve (see solveLinearSystem)
 * @param {object} report - The run report being built, { iterations, residual, newton, multigrid }
 * @param {object} linearSystemResult - The result of solveLinearSystem or solveLinearSystemAsync
 */
function recordLinearSolve(report, linearSystemResult) {
  report.iterations = linearSystemResult.iterations;
  report.residual = linearSystemResult.residual;
  report.multigrid = linearSystemResult.multigrid;
}

/**
 * Function to record the run report of a Newton-Raphson solve. Front propagation runs one per incremental step:
 * the iterations add up, and the increment is that of the last step. The residual is left null: the last linear
 * system has the converged (nearly zero) increment as its solution, so its residual relative to the right-hand
 * side measures rounding, not accuracy. The increment is the convergence measure of a nonlinear model
 * @param {object} report - The run report being built, { iterations, residual, newton, multigrid }
 * @param {object} newtonRaphsonResult - The result of newtonRaphson
 */
function recordNewtonSolve(report, newtonRaphsonResult) {
  if (newtonRaphsonResult.linearIterations !== null) {
    report.iterations = (report.iterations ?? 0) + newtonRaphsonResult.linearIterations;
  }
  report.multigrid = newtonRaphsonResult.multigrid;
  report.newton = {
    iterations: (report.newton?.iterations ?? 0) + newtonRaphsonResult.iterations,
    increment: newtonRaphsonResult.increment,
  };
}

/**
 * Function to give the preconditioner that `"pcg"` or `"gmres"` solves with: the one set, or the default of the
 * method. The other methods have no preconditioner (null).
 * @param {string} method - The linear solver method used
 * @param {object} linearOptions - The linear solver options of the solve, with the preconditioner set
 * @returns {string | null} The preconditioner, or null for the methods without one
 */
function preconditionerOf(method, linearOptions) {
  if (method !== "pcg" && method !== "gmres") {
    return null;
  }
  return linearOptions?.preconditioner ?? (method === "pcg" ? "ic0" : "ilu0");
}

/**
 * Function to write a boundary condition in the array form as a condition object, for messages
 * @param {array} condition - The condition in the array form [type, ...values]
 * @returns {string} The condition as an object literal, e.g. { type: "convection", h: 1, ambientTemperature: 20 }
 */
function describeConditionAsObject(condition) {
  const [type, ...values] = condition;
  const parameters = parametersByType[type] ?? [];
  const entries = values
    .slice(0, parameters.length)
    .map((value, valueIndex) => `${parameters[valueIndex].name}: ${describeValue(value)}`);
  return `{ ${[`type: ${describeValue(type)}`, ...entries].join(", ")} }`;
}

/**
 * Function to convert a condition object { type, ...parameters } to the internal array form [type, ...values]
 * @param {object} condition - The condition object
 * @param {string} place - Where the condition is, for messages (e.g. "boundary left")
 * @returns {array} The condition in the array form
 * @throws {FEAScriptError} INVALID_INPUT, listing each problem (no or unknown type, unknown or missing parameter)
 */
function conditionObjectToArray(condition, place) {
  const { type, ...parameterValues } = condition;
  if (typeof type !== "string") {
    throw new FEAScriptError(
      "INVALID_INPUT",
      `Boundary condition on ${place} needs a type, e.g. { type: "constantValue", value: 0 }; got ${JSON.stringify(
        condition,
      )}.`,
    );
  }
  const parameters = parametersByType[type];
  if (!parameters) {
    const removedNote = removedBoundaryConditionTypes[type]
      ? ` ("${type}" was ${removedBoundaryConditionTypes[type]})`
      : "";
    throw new FEAScriptError(
      "INVALID_INPUT",
      `Unknown boundary condition type ${describeValue(
        type,
      )} on ${place}${removedNote}. Known types: ${Object.keys(parametersByType).join(", ")}.`,
    );
  }
  const problems = [];
  const parameterNames = parameters.map((parameter) => parameter.name);
  Object.keys(parameterValues)
    .filter((name) => !parameterNames.includes(name))
    .forEach((name) => {
      problems.push(
        `Boundary condition "${type}" on ${place} has no parameter ${name}. Its parameters: ${
          parameterNames.length > 0 ? parameterNames.join(", ") : "none"
        }.`,
      );
    });
  const values = [];
  parameters.forEach(({ name, optional }, parameterIndex) => {
    if (parameterValues[name] !== undefined) {
      values.push(parameterValues[name]);
    } else if (!optional) {
      problems.push(`Boundary condition "${type}" on ${place} needs the parameter ${name}.`);
    } else if (
      parameters.slice(parameterIndex + 1).some((later) => parameterValues[later.name] !== undefined)
    ) {
      // An optional parameter can be left out of the array form only at its end
      problems.push(
        `Boundary condition "${type}" on ${place} needs the parameter ${name} when a later one is given.`,
      );
    }
  });
  FEAScriptError.throwIfAny("INVALID_INPUT", problems);
  return [type, ...values];
}

// The keys of a config object (setConfig), and the keys of its Newton-Raphson settings
const configKeys = [
  "formatVersion",
  "coreVersion",
  "model",
  "coefficients",
  "nonlinear",
  "geometry",
  "meshConfig",
  "mesh",
  "boundaryConditions",
  "solver",
  "newton",
  "units",
];
const newtonOptionKeys = ["maxIterations", "tolerance"];

/**
 * Function to convert a boundary condition in the internal array form back to the object form
 * @param {array} condition - The condition in the array form [type, ...values]
 * @returns {object} The condition object { type, ...parameters }
 */
function arrayConditionToObject(condition) {
  const [type, ...values] = condition;
  const conditionObject = { type };
  (parametersByType[type] ?? []).forEach(({ name }, valueIndex) => {
    if (values[valueIndex] !== undefined) conditionObject[name] = values[valueIndex];
  });
  return conditionObject;
}

/**
 * Function to give the boundary condition of a boundary in the object form of a config, from its internal form
 * @param {array} condition - The condition as stored: [type, ...values], or a list of them (beam nodes)
 * @param {string} modelName - The model name
 * @returns {object | object[]} A condition object, or a list of them for a beam node with several conditions
 */
function conditionInputAsObject(condition, modelName) {
  const conditions = Array.isArray(condition[0]) ? condition : [condition];
  const objects = conditions.map(arrayConditionToObject);
  return objects.length === 1 ? objects[0] : objects;
}

/**
 * Function to tell whether a value is a plain object (not an array, null or a class instance)
 * @param {*} value - The value
 * @returns {boolean} Whether it is a plain object
 */
function isPlainObject(value) {
  return value !== null && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype;
}

/**
 * Class to implement finite element analysis in JavaScript
 * @param {string} solverConfig - Parameter specifying the type of solver
 * @param {object} meshConfig - Object containing computational mesh details
 * @param {object} boundaryConditions - Object containing boundary conditions for the finite element analysis
 * @returns {object} An object containifng the solution vector and mesh information
 */
export class FEAScriptModel {
  /**
   * @param {ModelConfig} [config] - Optional: the whole model as one config object, as setConfig takes it
   */
  constructor(config) {
    this.solverConfig = null;
    this.geometry = null; // The normalized geometry of setGeometry
    this.meshConfig = null; // The mesh configuration of setMeshConfig
    this.mesh = null; // The mesh object: set by setMesh, or generated from the geometry at the first solve
    this.boundaryConditions = {};
    this.solverMethod = defaultSolverMethod;
    this.solverMethodSet = false; // Whether the solver method was set; if not, resolveSolverMethod chooses it
    this.solverOptions = null; // The solver options of setModelConfig
    this.coefficientFunctions = null; // Add storage for coefficient functions
    // The inputs as given, for toConfig: the coefficients of setConfig (numbers, formulas or functions), the
    // geometry and mesh settings before they are normalized, and the boundary conditions as objects
    this.coefficientInputs = null;
    this.geometryInput = null;
    this.meshConfigInput = null;
    this.meshFromSetMesh = false;
    this.boundaryConditionInputs = {};
    this.units = null; // The units of setUnits, as given, or null: every number is used as given
    this.unitConversions = null; // The factor and offset to SI of each quantity named in units
    // Shown once, with the first model of the page, process or worker, not with every model
    showLicenseNotice();
    basicLog("FEAScriptModel instance created");
    if (config !== undefined) this.setConfig(config);
  }

  /**
   * Method to set the model configuration
   * @param {ModelName} modelConfig - The model: "heatConduction", "generalFormPDE", "frontPropagation",
   *  "creepingFlow" or "eulerBernoulliBeam" (the names of FEAScript 0.3, with the "Script" suffix, are deprecated)
   * @param {ModelOptions} [options] - Optional additional configuration: the coefficients of the model
   *  (coefficientFunctions), nonlinear (the general form PDE with the Newton-Raphson method), the linear solver
   *  (solver, see setSolverOptions), and maxIterations and tolerance of the Newton-Raphson method (and of the
   *  iterative linear solvers, unless options.solver gives them)
   */
  setModelConfig(modelConfig, options = {}) {
    if (Object.prototype.hasOwnProperty.call(deprecatedModelNames, modelConfig)) {
      const modelName = deprecatedModelNames[modelConfig];
      warnLog(
        `Model name "${modelConfig}" is deprecated and will be removed in a future version. Use "${modelName}".`,
      );
      modelConfig = modelName;
    }
    this.solverConfig = modelConfig;

    // The linear solver: its method, and the iteration limit and tolerance of the iterative methods
    if (options?.solver !== undefined) {
      this.setSolverOptions(options.solver);
    }

    // Store coefficient functions if provided
    if (options?.coefficientFunctions !== undefined) {
      this.coefficientFunctions = options.coefficientFunctions;
      this.coefficientInputs = null;
      debugLog("coefficientFunctions set");
    }
    // Flag to solve the PDE with the Newton-Raphson method instead of a direct linear solve
    if (options?.nonlinear !== undefined) {
      this.nonlinear = options.nonlinear;
      debugLog(`nonlinear set to ${this.nonlinear}`);
    }
    // Only update if a value is provided
    if (options?.maxIterations !== undefined) {
      this.maxIterations = options.maxIterations;
      debugLog(`maxIterations set to ${this.maxIterations}`);
    }
    if (options?.tolerance !== undefined) {
      this.tolerance = options.tolerance;
      debugLog(`tolerance set to ${this.tolerance}`);
    }

    debugLog(`solverConfig set to ${modelConfig}`);
  }

  /**
   * Method to set the units of the inputs and results: one unit for each physical quantity, e.g.
   * { length: "mm", temperature: "C" }. A quantity not named stays in SI. Inputs are read in these units and
   * results are given back in them; the solve itself runs in SI. The general form PDE and front propagation take
   * no units, and a quantity that the model does not have is refused when the model is solved
   * @param {Units | null} units - The units by quantity, or null to remove them (every number is then used as
   *  given, and no unit is reported)
   * @throws {FEAScriptError} INVALID_INPUT, listing each problem (an unknown quantity, a unit that is not valid or
   *  has the wrong dimension)
   */
  setUnits(units) {
    if (units === null) {
      this.units = null;
      this.unitConversions = null;
      debugLog("units removed");
      return;
    }
    this.unitConversions = readUnits(units);
    this.units = { ...units };
    debugLog(`units set: ${JSON.stringify(this.units)}`);
  }

  /**
   * Method to get the unit of a quantity and its conversion to SI: the unit set, or the SI unit when the
   * quantity is not named
   * @param {Quantity} quantity - The quantity, e.g. "temperature"
   * @returns {{ unit: string, factor: number, offset: number } | null} SI value = factor * value + offset, or
   *  null when no units are set
   * @private
   */
  unitOf(quantity) {
    if (!this.unitConversions) return null;
    return this.unitConversions[quantity] ?? { unit: quantityUnits[quantity], factor: 1, offset: 0 };
  }

  /**
   * Method to give the inputs of a solve in SI, when units are set: a copy of the mesh with scaled coordinates,
   * the boundary values converted, and the coefficients converted or wrapped so that a function still gets the
   * position in the user's length unit and returns a value in the unit of its quantity. The model is not changed
   * @param {object} meshData - The prepared mesh, in the user's length unit
   * @param {object} boundaryConditions - The boundary conditions by boundary name, in the internal array form
   * @returns {{ meshData: object, boundaryConditions: object, coefficientFunctions: object | null }} The inputs
   *  of the solve
   * @private
   */
  inputsInSI(meshData, boundaryConditions) {
    const positive = positiveCoefficients[this.solverConfig] ?? [];
    const userCoefficients = this.coefficientFunctions
      ? Object.fromEntries(
          Object.entries(this.coefficientFunctions).map(([name, value]) => [
            name,
            typeof value === "function" && positive.includes(name) ? checkedPositive(name, value) : value,
          ]),
        )
      : this.coefficientFunctions;
    if (!this.unitConversions) {
      return { meshData, boundaryConditions, coefficientFunctions: this.asFunctions(userCoefficients) };
    }
    const lengthFactor = this.unitOf("length").factor;
    const scale = (coordinates) => coordinates && coordinates.map((value) => value * lengthFactor);
    const meshInSI = {
      ...meshData,
      nodesXCoordinates: scale(meshData.nodesXCoordinates),
      nodesYCoordinates: scale(meshData.nodesYCoordinates),
    };

    const conditionInSI = ([type, ...values]) => {
      const parameters = parametersByType[type] ?? [];
      return [
        type,
        ...values.map((value, index) => {
          const quantity = parameterQuantities[parameters[index]?.name];
          if (!quantity || typeof value !== "number") return value;
          const { factor, offset } = this.unitOf(quantity);
          return factor * value + offset;
        }),
      ];
    };
    const conditionsInSI = Object.fromEntries(
      Object.entries(boundaryConditions).map(([key, condition]) => [
        key,
        Array.isArray(condition[0]) ? condition.map(conditionInSI) : conditionInSI(condition),
      ]),
    );

    // A conductivity or viscosity that is not given is 1 in the user's unit, as the default of the model without units
    const defaults = Object.fromEntries(positive.map((name) => [name, 1]));
    const coefficientsInSI = Object.fromEntries(
      Object.entries({ ...defaults, ...userCoefficients }).map(([name, value]) => {
        const quantity = coefficientQuantities[name];
        if (!quantity) return [name, value];
        const { factor } = this.unitOf(quantity);
        if (typeof value === "number") return [name, factor * value];
        if (typeof value !== "function" || (factor === 1 && lengthFactor === 1)) return [name, value];
        // The position, the first one or two arguments, back in the user's length unit
        return [
          name,
          (...position) => {
            for (let index = 0; index < position.length && index < 2; index++) {
              position[index] /= lengthFactor;
            }
            return factor * value(...position);
          },
        ];
      }),
    );

    return {
      meshData: meshInSI,
      boundaryConditions: conditionsInSI,
      coefficientFunctions: this.asFunctions(coefficientsInSI),
    };
  }

  /**
   * Method to make a number a constant function, for each coefficient that the model uses as a function (EI, c0
   * and q of the beam, A, B, C, D and dDdu of the general-form PDE)
   * @param {object | null} coefficients - The coefficients of the solve
   * @returns {object | null} The same coefficients, with those numbers made functions
   * @private
   */
  asFunctions(coefficients) {
    if (!coefficients) return coefficients;
    const { required, nonlinear = [], functions = [] } = coefficientFunctionNames[this.solverConfig] ?? {};
    const needsFunction = [...(required ?? []), ...nonlinear, ...functions];
    return Object.fromEntries(
      Object.entries(coefficients).map(([name, value]) => [
        name,
        typeof value === "number" && needsFunction.includes(name) ? () => value : value,
      ]),
    );
  }

  /**
   * Method to set the geometry of the domain, which setMeshConfig then meshes
   * @param {Geometry} geometry - `{ line: length }` (1D, boundaries "left" and "right"), `{ rectangle: [width,
   *  height] }` (boundaries "bottom", "right", "top", "left") or `{ shape, holes, points }`, a
   *  polygon with holes whose boundaries are named, written as a path `{ start, boundaries: [{ name, to }] }`
   *  (see geometry.js). The boundary conditions are keyed by the boundary names
   */
  setGeometry(geometry) {
    this.geometry = readGeometry(geometry);
    this.geometryInput = geometry;
    this.mesh = null;
    this.meshFromSetMesh = false;
    debugLog(`geometry set: ${this.geometry.kind}, boundaries ${this.geometry.boundaryNames.join(", ")}`);
  }

  /**
   * Method to set how the geometry is meshed
   * @param {MeshConfig} meshConfig - The mesh settings: elements, "quadrilaterals" (default; a rectangle or a
   *  convex four-sided shape, mapped from a grid) or "triangles" (any shape with holes, by Delaunay refinement);
   *  elementOrder, "linear" (default) or "quadratic"; size, the length of an element side (for triangles also a
   *  function (x, y) of position, for a mesh size that varies); divisions, instead of size, the number of
   *  elements of a line or [nx, ny] along the bottom and the left side of a quadrilateral, each also as
   *  { count, ratio, symmetric } for elements that get longer or shorter along the side; minAngle (default 20) and
   *  maxNodes (default 100000) for triangles
   */
  setMeshConfig(meshConfig) {
    if (meshConfig && typeof meshConfig === "object") {
      // The forms of FEAScript 0.3, kept for one minor release with a warning
      if (meshConfig.parsedMesh !== undefined) {
        warnLog(
          "setMeshConfig({ parsedMesh }) is deprecated and will be removed in a future version. Use setMesh(mesh).",
        );
        this.setMesh(meshConfig.parsedMesh);
        return;
      }
      if (meshConfig.meshDimension !== undefined || meshConfig.numElementsX !== undefined) {
        const { geometry, meshConfig: newMeshConfig, aliases } = translateOldMeshConfig(meshConfig);
        warnOnce(
          "setMeshConfig:oldMeshSettings",
          `setMeshConfig with meshDimension, numElementsX and maxX is deprecated and will be removed in a future version. Use setGeometry(${JSON.stringify(
            geometry,
          )}) and setMeshConfig(${JSON.stringify(newMeshConfig)}), with the boundaries keyed by name.`,
        );
        this.setGeometry(geometry);
        if (aliases) this.geometry.aliases = aliases;
        this.setMeshConfig(newMeshConfig);
        return;
      }
    }
    this.meshConfig = readMeshConfig(meshConfig);
    this.meshConfigInput = meshConfig ?? {};
    this.mesh = null;
    this.meshFromSetMesh = false;
    debugLog(`meshConfig set: ${JSON.stringify(this.meshConfig)}`);
  }

  /**
   * Method to set the mesh directly: a mesh imported with importGmshMesh, or generated with
   * generateTriangleMesh or generateQuadrilateralMesh. The geometry and the mesh configuration are not used
   * @param {MeshInput} mesh - The mesh: in the common structure, from a mesher or importGmshMesh, or of 0.4
   */
  setMesh(mesh) {
    this.mesh = readMesh(mesh);
    this.meshFromSetMesh = true;
    basicLog(
      `Mesh set: ${this.mesh.nodesXCoordinates.length} nodes, ${this.mesh.nodalNumbering.length} ${
        this.mesh.elementOrder
      } elements, boundaries ${Object.keys(this.mesh.boundaryElements).join(", ")}`,
    );
  }

  /**
   * Method to get the mesh object of the model, generating it from the geometry and the mesh configuration at
   * the first call
   * @returns {Mesh} The mesh object
   * @throws {FEAScriptError} INVALID_INPUT when no mesh can be made
   */
  getMesh() {
    if (this.mesh) return this.mesh;
    if (!this.geometry || !this.meshConfig) {
      throw new FEAScriptError(
        "INVALID_INPUT",
        "No mesh is set. Call setGeometry() and setMeshConfig(), or setMesh() with an imported or generated mesh.",
      );
    }
    this.mesh = generateMesh(this.geometry, this.meshConfig);
    return this.mesh;
  }

  /**
   * Method to get the dimension of the mesh, "1D" or "2D", or null when no mesh is set
   * @returns {"1D" | "2D" | null}
   */
  getMeshDimension() {
    return this.mesh?.meshDimension ?? this.geometry?.meshDimension ?? null;
  }

  /**
   * Method to get the boundary conditions keyed by the boundary names of the mesh, with the deprecated numeric
   * keys of FEAScript 0.3 (and the Gmsh tags minus one) mapped to the names, with a warning
   * @param {object} meshData - The prepared mesh
   * @returns {object} The boundary conditions by boundary name
   * @private
   */
  resolveBoundaryConditions(meshData) {
    if (this.solverConfig === "eulerBernoulliBeam") return this.boundaryConditions;
    const resolved = {};
    Object.entries(this.boundaryConditions).forEach(([key, condition]) => {
      const name = meshData.boundaryElements[key] !== undefined ? key : meshData.aliases[key];
      if (name !== undefined && name !== key) {
        warnOnce(
          `boundaryKey:${key}->${name}`,
          `Boundary key "${key}" is deprecated and will be removed in a future version; use the boundary name "${name}".`,
        );
      }
      resolved[name ?? key] = condition;
    });
    return resolved;
  }

  /**
   * Method to set the solver options. Called by setModelConfig with its `solver` option
   * @param {SolverOptions} solver - The solver options: method, "lusolve", "jacobi", "frontal", "pcg" (symmetric
   *  positive definite systems), "gmres" (also non-symmetric systems), or "jacobi-gpu" (with solveAsync); without a
   *  method, "pcg" for the symmetric positive definite systems and "lusolve" for the others (see
   *  resolveSolverMethod); maxIterations and tolerance of the iterative linear solvers, the tolerance on the
   *  residual relative to the right-hand side; and the preconditioner of "pcg": "ic0" (default), "jacobi" (the one
   *  that runs on several threads), "ssor" or "amg" (algebraic multigrid, for large meshes; not for the beam), or of
   *  "gmres": "ilu0" (default) or "jacobi"
   * @throws {FEAScriptError} INVALID_INPUT, listing each problem
   */
  setSolverOptions(solver) {
    if (solver === null || typeof solver !== "object" || Array.isArray(solver)) {
      throw new FEAScriptError(
        "INVALID_INPUT",
        `The solver options must be an object, e.g. { method: "jacobi", tolerance: 1e-8 }; got ${describeValue(
          solver,
        )}.`,
      );
    }
    const problems = [];
    Object.keys(solver)
      .filter((key) => !solverOptionKeys.includes(key))
      .forEach((key) =>
        problems.push(`Unknown solver option ${key}. Solver options: ${solverOptionKeys.join(", ")}.`),
      );
    if (solver.method !== undefined && !solverMethods.includes(solver.method)) {
      problems.push(
        `Unknown solver method ${describeValue(solver.method)}. Solver methods: ${solverMethods.join(", ")}.`,
      );
    }
    if (
      solver.maxIterations !== undefined &&
      !(Number.isInteger(solver.maxIterations) && solver.maxIterations > 0)
    ) {
      problems.push(
        `Solver option maxIterations must be a positive integer; got ${describeValue(solver.maxIterations)}.`,
      );
    }
    if (solver.tolerance !== undefined && !(typeof solver.tolerance === "number" && solver.tolerance > 0)) {
      problems.push(
        `Solver option tolerance must be a positive number; got ${describeValue(solver.tolerance)}.`,
      );
    }
    if (solver.preconditioner !== undefined) {
      // Without a method set, a preconditioner of "pcg" is for the default "pcg" of a symmetric model
      const method =
        solver.method ??
        (this.solverMethodSet || !pcgPreconditioners.includes(solver.preconditioner)
          ? this.solverMethod
          : "pcg");
      const preconditioners = preconditionersOfMethod[method];
      if (!preconditioners) {
        problems.push(
          `Solver option preconditioner applies only to the "pcg" and "gmres" methods; got method ${describeValue(
            method,
          )}.`,
        );
      } else if (!preconditioners.includes(solver.preconditioner)) {
        problems.push(
          `Unknown preconditioner ${describeValue(solver.preconditioner)}. Preconditioners of ${describeValue(
            method,
          )}: ${preconditioners.join(", ")}.`,
        );
      }
    }
    FEAScriptError.throwIfAny("INVALID_INPUT", problems);

    if (solver.method !== undefined) {
      this.solverMethod = solver.method;
      this.solverMethodSet = true;
    }
    this.solverOptions = { ...solver };
    debugLog(`solver options set: ${JSON.stringify(this.solverOptions)}`);
  }

  /**
   * Method to get the iteration limit and tolerance of the linear solver: those of the solve call, else those of
   * the solver options, else those of setModelConfig; and the preconditioner of the solver options
   * @param {object} [options] - The options of the solve call
   * @returns {object} The maxIterations, tolerance and preconditioner of the linear solver
   * @private
   */
  getLinearSolverOptions(options = {}) {
    return {
      maxIterations: options.maxIterations ?? this.solverOptions?.maxIterations ?? this.maxIterations,
      tolerance: options.tolerance ?? this.solverOptions?.tolerance ?? this.tolerance,
      preconditioner: this.solverOptions?.preconditioner,
    };
  }

  /**
   * Method to add a boundary condition
   * @param {string | number} boundaryKey - The boundary name (for the Euler-Bernoulli beam, the 1-based node
   *  number)
   * @param {BoundaryCondition | BoundaryCondition[] | ArrayBoundaryCondition | ArrayBoundaryCondition[]} condition -
   *  The condition as an object with its type and named parameters, e.g. { type: "convection", h: 1,
   *  ambientTemperature: 20 }; for the Euler-Bernoulli beam, one such object or a list of them for the node. The array form of FEAScript 0.3, e.g. ["convection", 1, 20], is deprecated
   * @throws {FEAScriptError} INVALID_INPUT for a condition object with no or an unknown type, or with an unknown
   *  or missing parameter
   */
  addBoundaryCondition(boundaryKey, condition) {
    const place = `boundary ${boundaryKey}`;
    const isConditionObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

    // A condition without parameters given as a plain string, e.g. "zeroGradient"
    if (typeof condition === "string") {
      warnLog(
        `Boundary condition for boundary ${boundaryKey} should be an object: use { type: "${condition}" } instead of "${condition}".`,
      );
      condition = { type: condition };
    }

    if (isConditionObject(condition)) {
      condition = conditionObjectToArray(condition, place);
      // Each node of the Euler-Bernoulli beam takes a list of conditions
      if (this.solverConfig === "eulerBernoulliBeam") condition = [condition];
    } else if (Array.isArray(condition) && condition.length > 0 && condition.every(isConditionObject)) {
      // A list of condition objects, for a node of the Euler-Bernoulli beam
      condition = condition.map((nodeCondition) => conditionObjectToArray(nodeCondition, place));
    } else if (Array.isArray(condition)) {
      // The array form of FEAScript 0.3, kept with a warning that gives the object form
      const conditions = condition.length > 0 && condition.every(Array.isArray) ? condition : [condition];
      const objectForms = conditions.map(describeConditionAsObject);
      warnLog(
        `The array form of boundary conditions is deprecated and will be removed in a future version. For boundary ${boundaryKey}, use ${
          objectForms.length > 1 ? `[${objectForms.join(", ")}]` : objectForms[0]
        } instead of ${JSON.stringify(condition)}.`,
      );
    } else {
      throw new FEAScriptError(
        "INVALID_INPUT",
        `Boundary condition for boundary ${boundaryKey} must be an object with its type and parameters, e.g. { type: "constantValue", value: 0 }; got ${describeValue(
          condition,
        )}.`,
      );
    }

    this.boundaryConditions[boundaryKey] = condition;
    this.boundaryConditionInputs[boundaryKey] = conditionInputAsObject(condition, this.solverConfig);
    debugLog(
      `boundaryConditions added for boundary: ${boundaryKey}, condition: ${JSON.stringify(condition)}`,
    );
  }

  /**
   * Method to set the whole model from one config object, replacing everything set before: the model and its
   * coefficients, the geometry with its mesh settings or a mesh, the boundary conditions and the solver.
   * Coefficients and the triangle mesh size may be numbers, formulas as text (e.g. "1 + 0.1 * x") or functions
   * @param {ModelConfig} config - The config object
   * @throws {FEAScriptError} INVALID_INPUT, listing each problem (unknown keys, a missing model or domain, unknown
   *  coefficients, formulas that are not valid, ...)
   */
  setConfig(config) {
    if (!isPlainObject(config)) {
      throw new FEAScriptError(
        "INVALID_INPUT",
        `The config must be an object, e.g. { model: "heatConduction", geometry: { line: 1 } }; got ${describeValue(
          config,
        )}.`,
      );
    }
    const problems = [];
    Object.keys(config)
      .filter((key) => !configKeys.includes(key))
      .forEach((key) => problems.push(`Unknown config key ${key}. Config keys: ${configKeys.join(", ")}.`));
    if (config.formatVersion !== undefined && config.formatVersion !== 1) {
      problems.push(
        `Config formatVersion ${describeValue(config.formatVersion)} is not supported; this version reads 1.`,
      );
    }
    const modelName = config.model;
    if (Object.prototype.hasOwnProperty.call(deprecatedModelNames, modelName)) {
      problems.push(
        `Config model "${modelName}" is a name of FEAScript 0.3; use "${deprecatedModelNames[modelName]}".`,
      );
    } else if (!Object.prototype.hasOwnProperty.call(coefficientFunctionNames, modelName)) {
      problems.push(
        `Config model ${describeValue(modelName)} is not known. Models: ${Object.keys(
          coefficientFunctionNames,
        ).join(", ")}.`,
      );
    }
    if (config.geometry === undefined && config.mesh === undefined) {
      problems.push("The config needs a domain: a geometry (with meshConfig), or a mesh.");
    }
    if (config.mesh !== undefined && (config.geometry !== undefined || config.meshConfig !== undefined)) {
      problems.push(
        "The config has a mesh and a geometry or meshConfig; give one domain: a geometry, or a mesh.",
      );
    }
    if (config.nonlinear !== undefined && typeof config.nonlinear !== "boolean") {
      problems.push(`Config nonlinear must be true or false; got ${describeValue(config.nonlinear)}.`);
    }
    const coefficients = config.coefficients ?? {};
    if (!isPlainObject(coefficients)) {
      problems.push(
        `Config coefficients must be an object of coefficients by name; got ${describeValue(coefficients)}.`,
      );
    } else if (coefficientFunctionNames[modelName]) {
      const { required, optional, nonlinear = [], functions = [] } = coefficientFunctionNames[modelName];
      const names = [...required, ...optional, ...nonlinear, ...functions];
      Object.entries(coefficients).forEach(([name, value]) => {
        if (!names.includes(name)) {
          problems.push(
            `Unknown coefficient ${name} for ${modelName}. ${
              names.length ? `Coefficients: ${names.join(", ")}.` : "This model has no coefficients."
            }`,
          );
        } else if (!["number", "string", "function"].includes(typeof value)) {
          problems.push(
            `Coefficient ${name} must be a number, a formula as text or a function; got ${describeValue(
              value,
            )}.`,
          );
        }
      });
    }
    if (config.newton !== undefined) {
      if (!isPlainObject(config.newton)) {
        problems.push(
          `Config newton must be an object, e.g. { maxIterations: 50 }; got ${describeValue(config.newton)}.`,
        );
      } else {
        Object.keys(config.newton)
          .filter((key) => !newtonOptionKeys.includes(key))
          .forEach((key) =>
            problems.push(`Unknown newton option ${key}. Newton options: ${newtonOptionKeys.join(", ")}.`),
          );
      }
    }
    const boundaryConditions = config.boundaryConditions ?? {};
    if (!isPlainObject(boundaryConditions)) {
      problems.push(
        `Config boundaryConditions must be an object of conditions by boundary name; got ${describeValue(
          boundaryConditions,
        )}.`,
      );
    } else {
      Object.entries(boundaryConditions).forEach(([boundaryKey, condition]) => {
        const conditions = Array.isArray(condition) ? condition : [condition];
        if (conditions.length === 0 || !conditions.every(isPlainObject)) {
          problems.push(
            `Boundary condition for boundary ${boundaryKey} must be an object with its type and parameters (or a list of them for a beam node), e.g. { type: "constantValue", value: 0 }; got ${describeValue(
              condition,
            )}.`,
          );
        }
      });
    }
    // units: null is no units, as with setUnits(null), so that a run of a batch can remove the units of the model
    if (config.units !== undefined && config.units !== null) {
      try {
        readUnits(config.units);
      } catch (error) {
        if (!(error instanceof FEAScriptError)) throw error;
        problems.push(...error.details);
      }
      if (isPlainObject(config.units) && coefficientFunctionNames[modelName]) {
        problems.push(...findUnitProblems(modelName, config.units));
      }
    }
    FEAScriptError.throwIfAny("INVALID_INPUT", problems);

    // Start from an empty model, so that nothing set before remains
    Object.assign(this, {
      solverConfig: null,
      geometry: null,
      meshConfig: null,
      mesh: null,
      boundaryConditions: {},
      solverMethod: defaultSolverMethod,
      solverMethodSet: false,
      solverOptions: null,
      coefficientFunctions: null,
      nonlinear: undefined,
      maxIterations: undefined,
      tolerance: undefined,
      coefficientInputs: null,
      geometryInput: null,
      meshConfigInput: null,
      meshFromSetMesh: false,
      boundaryConditionInputs: {},
      units: null,
      unitConversions: null,
    });
    if (config.units !== undefined && config.units !== null) this.setUnits(config.units);

    // The domain first: the dimension decides the variables of the formulas
    if (config.mesh !== undefined) {
      this.setMesh(config.mesh);
    } else {
      this.setGeometry(config.geometry);
      const meshConfig = config.meshConfig ?? {};
      const size =
        typeof meshConfig.size === "string"
          ? compileFormula(meshConfig.size, ["x", "y"], "mesh size")
          : meshConfig.size;
      this.setMeshConfig(size === meshConfig.size ? meshConfig : { ...meshConfig, size });
      this.meshConfigInput = meshConfig;
    }
    const variables = this.getMeshDimension() === "1D" ? ["x"] : ["x", "y"];

    // Coefficients: formulas compiled, and numbers made functions where the model needs functions
    const { required, nonlinear = [], functions = [] } = coefficientFunctionNames[modelName];
    const needsFunction = [...required, ...nonlinear, ...functions];
    const coefficientFunctions = Object.fromEntries(
      Object.entries(coefficients).map(([name, value]) => {
        if (typeof value === "string") {
          const formulaVariables =
            config.nonlinear && nonlinear.concat("D").includes(name) ? ["x", "u"] : variables;
          return [name, compileFormula(value, formulaVariables, `coefficient ${name}`)];
        }
        if (typeof value === "number" && needsFunction.includes(name)) return [name, () => value];
        return [name, value];
      }),
    );
    this.setModelConfig(modelName, {
      coefficientFunctions,
      ...(config.nonlinear !== undefined && { nonlinear: config.nonlinear }),
      ...(config.solver !== undefined && { solver: config.solver }),
      ...(config.newton?.maxIterations !== undefined && { maxIterations: config.newton.maxIterations }),
      ...(config.newton?.tolerance !== undefined && { tolerance: config.newton.tolerance }),
    });
    this.coefficientInputs = { ...coefficients };

    Object.entries(boundaryConditions).forEach(([boundaryKey, condition]) =>
      this.addBoundaryCondition(boundaryKey, condition),
    );
    debugLog(`config set: ${modelName}`);
  }

  /**
   * Method to get the whole model as one config object, as setConfig takes it. Coefficients come back as they
   * were given: numbers, formulas as text, or functions
   * @param {ToConfigOptions} [options] - `json: true` to throw instead of returning a function, which
   *  JSON.stringify would drop
   * @returns {ModelConfig} The config object
   * @throws {FEAScriptError} INVALID_INPUT when no model is set, or with `json: true` for each coefficient or mesh
   *  size that is a function
   */
  toConfig(options = {}) {
    if (!this.solverConfig) {
      throw new FEAScriptError(
        "INVALID_INPUT",
        "The model has no model name yet; call setModelConfig() or setConfig().",
      );
    }
    const config = { formatVersion: 1, coreVersion: version, model: this.solverConfig };

    const coefficients = this.coefficientInputs ?? this.coefficientFunctions;
    if (coefficients && Object.keys(coefficients).length) config.coefficients = { ...coefficients };
    if (this.nonlinear !== undefined) config.nonlinear = this.nonlinear;

    if (this.meshFromSetMesh || !this.geometryInput) {
      if (this.mesh) config.mesh = this.mesh;
    } else {
      config.geometry = this.geometryInput;
      if (this.meshConfigInput && Object.keys(this.meshConfigInput).length) {
        config.meshConfig = { ...this.meshConfigInput };
      }
    }

    if (Object.keys(this.boundaryConditionInputs).length) {
      config.boundaryConditions = { ...this.boundaryConditionInputs };
    }
    if (this.solverOptions) config.solver = { ...this.solverOptions };
    // A method set with the deprecated setSolverMethod, which keeps no solver options
    if (this.solverMethodSet && config.solver?.method === undefined) {
      config.solver = { ...config.solver, method: this.solverMethod };
    }
    if (this.units) config.units = { ...this.units };
    if (this.maxIterations !== undefined || this.tolerance !== undefined) {
      config.newton = {
        ...(this.maxIterations !== undefined && { maxIterations: this.maxIterations }),
        ...(this.tolerance !== undefined && { tolerance: this.tolerance }),
      };
    }

    if (options.json) {
      const problems = Object.entries(config.coefficients ?? {})
        .filter(([, value]) => typeof value === "function")
        .map(
          ([name]) =>
            `Coefficient ${name} is a function, which JSON cannot hold; give it as a formula, e.g. "1 + 0.1 * x".`,
        );
      if (typeof config.meshConfig?.size === "function") {
        problems.push(
          'The mesh size is a function, which JSON cannot hold; give it as a formula, e.g. "0.05 + 0.1 * x".',
        );
      }
      FEAScriptError.throwIfAny("INVALID_INPUT", problems);
    }
    return config;
  }

  /**
   * Method to stop a solve with a solver method that the selected model cannot use
   * @throws {FEAScriptError} If the combination is not supported
   * @private
   */
  validateSolverMethod() {
    const { solverConfig, nonlinear } = this;
    const solverMethod = this.resolveSolverMethod();
    if (!this.solverMethodSet && this.solverOptions?.preconditioner !== undefined && solverMethod !== "pcg") {
      throw new FEAScriptError(
        "INVALID_INPUT",
        `The preconditioner "${this.solverOptions.preconditioner}" needs a solver method: the default method of this ${solverConfig} model is "${solverMethod}". Set the method too, e.g. solver: { method: "pcg", preconditioner: "${this.solverOptions.preconditioner}" }.`,
      );
    }
    // Multigrid takes one unknown per node, and the beam has two of different kinds, a deflection and a rotation
    if (solverConfig === "eulerBernoulliBeam" && this.solverOptions?.preconditioner === "amg") {
      throw new FEAScriptError(
        "UNSUPPORTED_SOLVER",
        `The preconditioner "amg" is not supported for ${solverConfig}. Use "ic0", its default.`,
      );
    }
    const supported = supportedSolverMethods[solverConfig]?.includes(solverMethod) ?? true;
    if (supported) return;
    const asyncHint = solverMethod === "jacobi-gpu" ? " Use solveAsync() for it" : "";
    throw new FEAScriptError(
      "UNSUPPORTED_SOLVER",
      `Solver method "${solverMethod}" is not supported for ${
        nonlinear ? "nonlinear " : ""
      }${solverConfig}.${asyncHint}`,
    );
  }

  /**
   * Method to get the solver method of a solve: the one set, or else the default of the model. The default is
   * "pcg" (with the "ic0" preconditioner) for the models whose linear system is symmetric positive definite, or
   * can be: heat conduction, the Euler-Bernoulli beam and the linear general form PDE; "lusolve" for the others. A
   * solve with the default "pcg" falls back to "lusolve" if PCG cannot solve the system: quietly when the system is
   * not symmetric (a general form PDE with advection), and with a warning otherwise
   * @returns {SolverMethod} The solver method
   */
  resolveSolverMethod() {
    if (this.solverMethodSet) return this.solverMethod;
    const symmetricModel =
      this.solverConfig === "heatConduction" ||
      this.solverConfig === "eulerBernoulliBeam" ||
      (this.solverConfig === "generalFormPDE" && !this.nonlinear);
    return symmetricModel ? symmetricDefaultSolverMethod : defaultSolverMethod;
  }

  /**
   * Method to check the model input that does not depend on the mesh, before anything is computed. Every
   * problem found is reported at once, in one error
   * @throws {FEAScriptError} INVALID_INPUT, listing each problem
   * @private
   */
  validateModel() {
    const problems = [];
    const supportedModels = Object.keys(boundaryConditionValueCounts);
    if (!this.solverConfig) {
      problems.push(
        `No model is set. Call setModelConfig() first, with one of: ${supportedModels.join(", ")}.`,
      );
    } else if (!supportedModels.includes(this.solverConfig)) {
      problems.push(`Unknown model "${this.solverConfig}". Supported models: ${supportedModels.join(", ")}.`);
    }
    if (!this.mesh && !(this.geometry && this.meshConfig)) {
      problems.push(
        "No mesh is set. Call setGeometry() and setMeshConfig(), or setMesh() with an imported or generated mesh.",
      );
    }
    if (supportedModels.includes(this.solverConfig)) {
      problems.push(...this.findBoundaryConditionProblems(), ...this.findCoefficientFunctionProblems());
      if (this.units) problems.push(...findUnitProblems(this.solverConfig, this.units));
    }
    FEAScriptError.throwIfAny("INVALID_INPUT", problems);
  }

  /**
   * Method to find boundary conditions with a type that the selected model does not recognize, or with missing
   * or non-numeric values (an unrecognized condition would otherwise be ignored, and a missing value gives NaN)
   * @returns {string[]} The problems found
   * @private
   */
  findBoundaryConditionProblems() {
    const problems = [];
    const valueCounts = boundaryConditionValueCounts[this.solverConfig];
    const supportedTypes = Object.keys(valueCounts).join(", ");

    const checkCondition = (condition, place) => {
      const [type, ...values] = condition;
      if (!Object.prototype.hasOwnProperty.call(valueCounts, type)) {
        const removedNote = removedBoundaryConditionTypes[type]
          ? ` ("${type}" was ${removedBoundaryConditionTypes[type]})`
          : "";
        problems.push(
          `Unknown boundary condition type ${describeValue(type)} on ${place} for ${
            this.solverConfig
          }${removedNote}. Supported types: ${supportedTypes}.`,
        );
        return;
      }
      const [smallestCount, largestCount] = valueCounts[type];
      if (values.length < smallestCount) {
        problems.push(
          `Boundary condition "${type}" on ${place} needs ${smallestCount} number${
            smallestCount > 1 ? "s" : ""
          } after the type; got ${values.length}.`,
        );
      }
      values.slice(0, largestCount).forEach((value, valueIndex) => {
        const parameter = parametersByType[type][valueIndex];
        if (typeof value !== "number" || !Number.isFinite(value)) {
          problems.push(
            `The parameter ${
              parameter.name
            } of boundary condition "${type}" on ${place} must be a finite number; got ${describeValue(
              value,
            )}.`,
          );
        } else if (parameter.nonNegative && value < 0) {
          problems.push(
            `The parameter ${parameter.name} of boundary condition "${type}" on ${place} must be 0 or more; got ${value}.`,
          );
        }
      });
    };

    Object.entries(this.boundaryConditions).forEach(([key, condition]) => {
      if (this.solverConfig === "eulerBernoulliBeam") {
        if (!condition.every(Array.isArray)) {
          problems.push(
            `Boundary conditions of node ${key} must be a condition object or a list of them, e.g. { type: "fixed" } or [{ type: "pinned" }, { type: "moment", moment: 1250 }]; in the array form of 0.3, an array of conditions, e.g. [["fixed"]]. Set the model with setModelConfig() before adding the conditions.`,
          );
          return;
        }
        condition.forEach((nodeCondition) => checkCondition(nodeCondition, `node ${key}`));
      } else {
        checkCondition(condition, `boundary ${key}`);
      }
    });
    return problems;
  }

  /**
   * Method to find missing coefficient functions, coefficients of the wrong type, and coefficient names that the
   * model does not use (e.g. a misspelled one, which would otherwise leave the default value in place)
   * @returns {string[]} The problems found
   * @private
   */
  findCoefficientFunctionProblems() {
    const problems = [];
    const {
      required,
      optional,
      nonlinear = [],
      functions = [],
    } = coefficientFunctionNames[this.solverConfig];
    const requiredFunctions = this.nonlinear ? [...required, ...nonlinear] : required;
    const coefficientFunctions = this.coefficientFunctions ?? {};

    const isNumber = (value) => typeof value === "number" && Number.isFinite(value);
    requiredFunctions.forEach((name) => {
      const value = coefficientFunctions[name];
      if (!isNumber(value) && typeof value !== "function") {
        problems.push(
          `${
            this.solverConfig
          } needs the coefficient ${name}, a number or a function, e.g. coefficientFunctions: { ${name}: 1 } or { ${name}: (x) => 1 }; got ${describeValue(
            value,
          )}.`,
        );
      }
    });
    [...optional, ...functions].forEach((name) => {
      const value = coefficientFunctions[name];
      if (value !== undefined && !isNumber(value) && typeof value !== "function") {
        problems.push(
          `Coefficient ${name} must be a finite number or a function; got ${describeValue(value)}.`,
        );
      }
    });
    (positiveCoefficients[this.solverConfig] ?? []).forEach((name) => {
      const value = coefficientFunctions[name];
      if (isNumber(value) && value <= 0) problems.push(`Coefficient ${name} must be positive; got ${value}.`);
    });

    const knownNames = [...required, ...optional, ...nonlinear, ...functions];
    const unknownNames = Object.keys(coefficientFunctions).filter((name) => !knownNames.includes(name));
    const modelCoefficients =
      knownNames.length > 0
        ? `Coefficients of this model: ${knownNames.join(", ")}.`
        : "This model has no coefficients.";
    unknownNames.forEach((name) => {
      problems.push(`Coefficient ${name} is not used by ${this.solverConfig}. ${modelCoefficients}`);
    });
    return problems;
  }

  /**
   * Method to check that every boundary condition refers to a boundary (or, for the Euler-Bernoulli beam, a node)
   * of the mesh, and is not on an imported boundary that is incomplete. A condition on a boundary that does not
   * exist would otherwise stop the solve with a TypeError, and one on an incomplete boundary would apply to only
   * part of it
   * @param {object} meshData - Object containing the prepared mesh data
   * @throws {FEAScriptError} INVALID_INPUT, listing each such condition
   * @private
   */
  validateBoundaries(meshData, boundaryConditions = this.boundaryConditions) {
    const problems = [];
    if (this.solverConfig === "eulerBernoulliBeam") {
      const totalNodes = meshData.totalNodesX;
      Object.keys(boundaryConditions).forEach((nodeKey) => {
        const nodeNumber = Number(nodeKey);
        if (!Number.isInteger(nodeNumber) || nodeNumber < 1 || nodeNumber > totalNodes) {
          problems.push(`Node ${nodeKey} does not exist; the beam mesh has nodes 1 to ${totalNodes}.`);
        }
      });
    } else {
      const boundaryElements = meshData.boundaryElements ?? {};
      const meshBoundaries = Object.keys(boundaryElements).map((name) => `"${name}"`);
      const incompleteBoundaries = meshData.incompleteBoundaries ?? {};
      Object.keys(boundaryConditions).forEach((boundaryKey) => {
        const incomplete = incompleteBoundaries[boundaryKey];
        if (incomplete) {
          const { missingPairs, tag } = incomplete;
          const what = tag === undefined ? "line elements or nodes" : "node pairs";
          const check =
            tag === undefined
              ? "Check this boundary in the mesh file."
              : `Check the physical group of tag ${tag} in the Gmsh file.`;
          problems.push(
            `Boundary "${boundaryKey}" of the imported mesh is incomplete: ${missingPairs} of its ${
              missingPairs > 1 ? `${what} are` : `${what} is`
            } not on an element side, so its condition would apply to only part of it. ${check}`,
          );
        }
        if (!Array.isArray(boundaryElements[boundaryKey])) {
          problems.push(
            `Boundary "${boundaryKey}" does not exist in the mesh. Boundaries of the mesh: ${meshBoundaries.join(
              ", ",
            )}.`,
          );
        } else if (boundaryElements[boundaryKey].length === 0 && !incomplete) {
          problems.push(`Boundary "${boundaryKey}" has no element sides, so its condition would do nothing.`);
        }
      });
    }
    FEAScriptError.throwIfAny("INVALID_INPUT", problems);
  }

  /**
   * Method to stop a heat conduction solve in which no boundary fixes the temperature. With zero heat flux on every
   * boundary ("symmetry" or no condition, or convection with h = 0) the system matrix is singular: the temperature
   * is determined only up to a constant, and with a heat source there is no steady solution. Rounding hides this
   * from the solvers, which return meaningless values (around 1e14) instead of failing
   * @param {object} boundaryConditions - The boundary conditions by boundary name, in the internal array form
   * @throws {FEAScriptError} SINGULAR_MATRIX
   * @private
   */
  validateHeatConductionConditions(boundaryConditions) {
    const fixesTemperature = Object.values(boundaryConditions).some(
      ([type, h]) => type === "constantTemperature" || (type === "convection" && h !== 0),
    );
    if (fixesTemperature) return;
    throw new FEAScriptError(
      "SINGULAR_MATRIX",
      'No boundary fixes the temperature: every boundary has zero heat flux ("symmetry", no condition, or convection with h = 0), so the temperature is determined only up to a constant, and with a heat source there is no steady solution. Give at least one boundary a "constantTemperature" or "convection" condition.',
    );
  }

  /**
   * Method to stop a linear general form PDE solve in which no boundary fixes the solution and the reaction
   * coefficient C is zero everywhere. With "zeroGradient" or no condition on every boundary and C = 0 the
   * system matrix is singular: the solution is determined only up to a constant. Rounding can hide this from
   * the solvers, which return meaningless values instead of failing. Skipped when `nonlinear` is true, since
   * D(u) can fix the solution on its own
   * @param {object} boundaryConditions - The boundary conditions by boundary name, in the internal array form
   * @param {object} meshData - The prepared mesh (nodesXCoordinates, nop, totalElements, meshDimension,
   *  elementOrder and elementShape)
   * @throws {FEAScriptError} SINGULAR_MATRIX
   * @private
   */
  validateGeneralFormPDEConditions(boundaryConditions, meshData) {
    if (this.nonlinear || meshData.meshDimension !== "1D") return;
    if (Object.values(boundaryConditions).some(([type]) => type === "constantValue")) return;

    const cInput = this.coefficientFunctions?.C;
    const cFn = typeof cInput === "number" ? () => cInput : cInput;
    if (typeof cFn === "function") {
      // Evaluate C at the same Gauss points as assembleGeneralFormPDEMat, so the check is skipped
      // whenever the matrix receives a reaction term
      const basis = new BasisFunctions(meshData);
      const refBasis = new NumericalIntegration(meshData)
        .getGaussPointsAndWeights()
        .gaussPoints.map((pt) => basis.getBasisFunctions(pt).basisFunction);
      const { nodesXCoordinates, nop } = meshData;
      if (
        nop.some((nodes) =>
          refBasis.some((bf) => {
            const x = bf.reduce((sum, w, k) => sum + nodesXCoordinates[Math.abs(nodes[k]) - 1] * w, 0);
            try {
              return cFn(x) !== 0;
            } catch {
              return true; // Leave a C that cannot be evaluated here to the solve
            }
          }),
        )
      ) {
        return;
      }
    }

    throw new FEAScriptError(
      "SINGULAR_MATRIX",
      'No boundary fixes the solution and C is zero everywhere, so the solution is determined only up to a constant. Add a "constantValue" boundary condition or a non-zero C.',
    );
  }

  /**
   * Method to stop an Euler-Bernoulli beam solve whose supports leave a rigid-body motion free. The rigid
   * motions of a beam are w = a + b x, and the supports fix them only if they hold the deflection at two
   * nodes, or the deflection at one node and the rotation at one node (a "fixed" support does both).
   * Otherwise the stiffness matrix is singular; with a single pin the solvers return meaningless values
   * (around 1e13) instead of failing. An elastic foundation c0(x) can hold the beam on its own, so the check
   * is skipped when c0 is non-zero at a Gauss point of the assembly
   * @param {object} boundaryConditions - The boundary conditions by node number, in the internal array form
   * @param {object} meshData - The prepared mesh (nodesXCoordinates, nop, totalElements and elementOrder)
   * @throws {FEAScriptError} SINGULAR_MATRIX
   * @private
   */
  validateBeamConditions(boundaryConditions, meshData) {
    // Leave a mesh that the beam assembly does not accept to the assembly, which reports it
    if (meshData.elementOrder !== "linear") return;

    const c0Input = this.coefficientFunctions?.c0;
    const c0 = typeof c0Input === "number" ? () => c0Input : c0Input;
    if (typeof c0 === "function") {
      // Evaluate c0 at the same points as assembleEulerBernoulliBeamMat, so the check is skipped exactly when
      // the stiffness matrix receives a foundation term
      const { nodesXCoordinates, nop, totalElements } = meshData;
      const { gaussPoints } = new NumericalIntegration({
        meshDimension: "1D",
        elementOrder: "hermiteCubic",
      }).getGaussPointsAndWeights();
      let hasFoundation = false;
      for (let elementIndex = 0; elementIndex < totalElements && !hasFoundation; elementIndex++) {
        const x1 = nodesXCoordinates[nop[elementIndex][0] - 1];
        const x2 = nodesXCoordinates[nop[elementIndex][1] - 1];
        hasFoundation = gaussPoints.some((ksi) => {
          try {
            return c0(x1 + (x2 - x1) * ksi) !== 0;
          } catch {
            return true; // Leave a c0 that cannot be evaluated here to the solve
          }
        });
      }
      if (hasFoundation) return;
    }

    const deflectionNodes = new Set(); // Nodes where a support holds the deflection
    const rotationNodes = new Set(); // Nodes where a support holds the rotation
    Object.entries(boundaryConditions).forEach(([nodeKey, conditions]) => {
      const nodeNumber = Number(nodeKey);
      conditions.forEach(([type, stiffness]) => {
        const holdsDeflection = ["fixed", "pinned", "deflection"].includes(type);
        const holdsRotation = ["fixed", "rotationFixed", "rotation"].includes(type);
        if (holdsDeflection || (type === "spring" && stiffness !== 0)) deflectionNodes.add(nodeNumber);
        if (holdsRotation) rotationNodes.add(nodeNumber);
      });
    });
    if (deflectionNodes.size >= 2 || (deflectionNodes.size === 1 && rotationNodes.size >= 1)) return;

    let message;
    if (deflectionNodes.size === 1) {
      const [node] = deflectionNodes;
      message = `Only node ${node} has a support that holds the deflection and no support holds the rotation, so the beam can rotate about that node as a rigid body. Add a "pinned", "deflection" or "spring" support at a second node, a "rotationFixed" condition, or make the support "fixed".`;
    } else if (rotationNodes.size > 0) {
      const nodes = `node${rotationNodes.size > 1 ? "s" : ""} ${[...rotationNodes].join(", ")}`;
      message = `Only the rotation of the beam is held (at ${nodes}) and no support holds the deflection, so the beam can move up and down as a rigid body. Add a "pinned", "deflection" or "spring" support at a node.`;
    } else {
      message =
        'The beam has no supports, so it can move as a rigid body. Add a "fixed" support, or "pinned", "deflection" or "spring" supports at two nodes.';
    }
    throw new FEAScriptError("SINGULAR_MATRIX", message);
  }

  /**
   * Method to stop a creeping flow solve that has no solution. With "stressFree" or no condition on every
   * boundary the velocity is determined only up to a constant, and the solvers return zeros instead of failing.
   * When every boundary sets the velocity, the inflow must equal the outflow (incompressible fluid), or the
   * solvers return a velocity field that depends on the mesh
   * @param {object} boundaryConditions - The boundary conditions by boundary name, in the internal array form
   * @param {object} meshData - The mesh data, with the boundary elements and the nodal numbering
   * @throws {FEAScriptError} SINGULAR_MATRIX, INVALID_INPUT
   * @private
   */
  validateCreepingFlowConditions(boundaryConditions, meshData) {
    const setsVelocity = Object.values(boundaryConditions).some(([type]) => type === "constantVelocity");
    if (!setsVelocity) {
      throw new FEAScriptError(
        "SINGULAR_MATRIX",
        'No boundary sets the velocity: every boundary is "stressFree" or has no condition, so the velocity is determined only up to a constant. Give at least one boundary a "constantVelocity" condition.',
      );
    }

    if (meshData.meshDimension !== "2D") return;

    const { nop, boundaryElements, nodesXCoordinates: xs, nodesYCoordinates: ys } = meshData;
    const sideNodes = getBoundarySides("2D", meshData.elementOrder, meshData.elementShape);
    const readSide = (elementIndex, side) => {
      const nodes = sideNodes[side].map((node) => nop[elementIndex][node]);
      return { nodes, key: [...nodes].sort().join() };
    };

    // The outer sides of the mesh belong to one element. A boundary can also be a line inside the domain
    const outerSides = new Map();
    nop.forEach((element, elementIndex) =>
      Object.keys(sideNodes).forEach((side) => {
        const { nodes, key } = readSide(elementIndex, side);
        if (!outerSides.delete(key)) outerSides.set(key, { element, nodes });
      }),
    );

    // The velocity of each side. On a side in two boundaries the last one counts, and walls come last, as in
    // the assembly (see flowBoundaryConditions.js)
    const isWall = ([, [, u, v]]) => u === 0 && v === 0;
    const velocities = new Map();
    Object.entries(boundaryConditions)
      .filter(([, [type]]) => type === "constantVelocity")
      .sort((a, b) => isWall(a) - isWall(b))
      .forEach(([name, [, u, v]]) =>
        boundaryElements[name].forEach(([elementIndex, side]) =>
          velocities.set(readSide(elementIndex, side).key, [u, v]),
        ),
      );

    // Add up the velocity times the outward normal times the length over the outer sides
    let inflow = 0;
    let outflow = 0;
    let total = 0; // Speed times length
    for (const [key, { element, nodes }] of outerSides) {
      if (!velocities.has(key)) return; // A stress-free side, so the domain is open
      const [u, v] = velocities.get(key);
      const start = nodes[0] - 1;
      const end = nodes[nodes.length - 1] - 1;
      const dx = xs[end] - xs[start];
      const dy = ys[end] - ys[start];
      // The normal (dy, -dx) has the length of the side. It points out when it points away from the element center
      const fromCenter = (c) =>
        (c[start] + c[end]) / 2 - element.reduce((sum, node) => sum + c[node - 1], 0) / element.length;
      const flux = (dy * u - dx * v) * Math.sign(dy * fromCenter(xs) - dx * fromCenter(ys));
      total += Math.hypot(u, v) * Math.hypot(dx, dy);
      if (flux > 0) outflow += flux;
      else inflow -= flux;
    }

    // Fluxes of round-off size (a lid-driven cavity turned by an angle) are no flow at all
    const larger = Math.max(inflow, outflow);
    if (larger < 0.001 * total || Math.abs(inflow - outflow) <= 0.01 * larger) return;
    throw new FEAScriptError(
      "INVALID_INPUT",
      `Every boundary sets the velocity, but inflow (${inflow.toPrecision(
        4,
      )}) and outflow (${outflow.toPrecision(4)}) differ. Set an outlet to "stressFree".`,
    );
  }

  /**
   * Method to stop a solve whose solution contains NaN or infinite values, e.g. from a coefficient function that
   * returns NaN for some x, instead of returning it
   * @param {Float64Array} solutionVector - The solution vector
   * @throws {FEAScriptError} NON_FINITE_VALUES
   * @private
   */
  validateSolution(solutionVector) {
    const entryIndex = solutionVector.findIndex((value) => !Number.isFinite(value));
    if (entryIndex === -1) return;
    throw new FEAScriptError(
      "NON_FINITE_VALUES",
      `The solution contains NaN or infinite values (first at entry ${entryIndex} of ${solutionVector.length}). Check that the coefficient functions return finite numbers over the whole domain.`,
    );
  }

  /**
   * Method to set the solver method
   * @deprecated Use setModelConfig(model, { solver: { method } }); setSolverMethod will be removed in a future
   *  version
   * @param {SolverMethod} solverMethod - The solver method
   */
  setSolverMethod(solverMethod) {
    warnLog(
      `setSolverMethod() is deprecated and will be removed in a future version. Use setModelConfig(model, { solver: { method: "${solverMethod}" } }).`,
    );
    this.solverMethod = solverMethod;
    this.solverMethodSet = true;
    debugLog(`solverMethod set to: ${solverMethod}`);
  }

  /**
   * Method to solve the finite element problem synchronously
   * @param {SolveOptions} [options] - Additional parameters for the solver, such as `maxIterations` and `tolerance`
   * @returns {SolveResult} The result, the same shape for every model and solver method: the `model` name, the
   *  `mesh`, the named `fields` (one Float64Array per field, one value per mesh node, e.g. `fields.temperature`) with
   *  their `fieldInfo`, the run report `info`, and `solutionVector`, the raw unknowns in solver order.
   *  `nodesCoordinates` is deprecated (use `mesh.nodes`). The run report is
   *  `{ method, converged, iterations, residual, newton, multigrid, preconditioner, threads, solveTime }`, where
   *  `iterations` are those of the linear solver (null for the direct solvers), `residual` is ‖R − J u‖₂ / ‖R‖₂ of
   *  the linear system (null for the frontal solver and for nonlinear models), `newton` is `{ iterations, increment }` for nonlinear
   *  models (null otherwise), `multigrid` is `{ unknowns }`, the unknowns on each level of the `"amg"` preconditioner
   *  (null without it), `preconditioner` is the preconditioner of `"pcg"` or `"gmres"` (the one set, or the
   *  default `"ic0"` or `"ilu0"`; null for the other methods), and `solveTime` is the time of the whole solve in
   *  milliseconds
   */
  solve(options = {}) {
    if (options?.threads !== undefined) {
      throw new FEAScriptError(
        "INVALID_INPUT",
        "solve() runs on one thread; for threads use await solveAsync({ threads }).",
      );
    }
    return runLinearSolves(this.solveSteps(options));
  }

  /**
   * Method to run a solve as steps that yield each linear system to solve, so that solve() can drive it on this
   * thread and solveAsync() with the threaded solvers, with the same code and the same result
   * @param {SolveOptions} [options] - Additional parameters for the solver, such as `maxIterations` and `tolerance`
   * @yields {object} A linear system { solverMethod, jacobianMatrix, residualVector, options }, to be answered with
   *  what solveLinearSystem returns for it
   * @returns {SolveResult} The result of the solve (see solve)
   * @private
   */
  *solveSteps(options = {}) {
    const startTime = performance.now();
    this.validateModel();
    this.validateSolverMethod();
    // The method of this solve. A default "pcg" falls back to "lusolve" if PCG cannot solve the system (the
    // drivers, runLinearSolves and solveAsync, do it), so a model never fails because of the default method
    const solverMethod = this.resolveSolverMethod();
    const fallback = !this.solverMethodSet && solverMethod === "pcg" ? defaultSolverMethod : undefined;
    let usedMethod = solverMethod;
    /**
     * For consistency across both linear and nonlinear formulations,
     * we always refer to the assembled right-hand side vector as
     * `residualVector` and the assembled system matrix as `jacobianMatrix`.
     *
     * In linear problems `jacobianMatrix` is equivalent to the
     * classic stiffness/conductivity matrix and `residualVector`
     * corresponds to the traditional load (RHS) vector.
     */

    let jacobianMatrix = [];
    let residualVector = [];
    let solutionVector = new Float64Array(0);
    let initialSolution = [];
    let fields = null; // Named nodal fields, for models with more than one unknown per node
    const report = { iterations: null, residual: null, newton: null, multigrid: null }; // The run report of the linear solver

    // Prepare the mesh
    basicLog("Preparing mesh...");
    let meshData = prepareMesh(this);
    let boundaryConditions = this.resolveBoundaryConditions(meshData);
    this.validateBoundaries(meshData, boundaryConditions);
    if (this.solverConfig === "heatConduction") this.validateHeatConductionConditions(boundaryConditions);
    if (this.solverConfig === "generalFormPDE") {
      this.validateGeneralFormPDEConditions(boundaryConditions, meshData);
    }
    if (this.solverConfig === "eulerBernoulliBeam") this.validateBeamConditions(boundaryConditions, meshData);
    if (this.solverConfig === "creepingFlow") {
      this.validateCreepingFlowConditions(boundaryConditions, meshData);
    }
    basicLog("Mesh preparation completed");

    // Extract node coordinates and nodal numbering from meshData
    const nodesCoordinates = {
      nodesXCoordinates: meshData.nodesXCoordinates,
      nodesYCoordinates: meshData.nodesYCoordinates,
    };

    // With units set, the solve runs in SI on converted copies; the model and the result keep the user's units
    let coefficientFunctions;
    ({ meshData, boundaryConditions, coefficientFunctions } = this.inputsInSI(meshData, boundaryConditions));

    // Select and execute the appropriate solver based on solverConfig
    basicLog("Beginning solving process...");
    basicLog(`Using solver ${this.solverConfig}`);
    if (this.solverConfig === "heatConduction") {
      // Check if using frontal solver
      if (solverMethod === "frontal") {
        const thermalBoundaryConditions = new ThermalBoundaryConditions(
          boundaryConditions,
          meshData.boundaryElements,
          meshData.nop,
          meshData.meshDimension,
          meshData.elementOrder,
          meshData.elementShape,
        );
        const frontalResult = runFrontalSolver(
          (elementArgs) =>
            assembleHeatConductionFront({
              ...elementArgs,
              coefficientFunctions: coefficientFunctions,
            }),
          meshData,
          thermalBoundaryConditions,
        );
        solutionVector = frontalResult.solutionVector;
      } else {
        // Use regular linear solver methods
        ({ jacobianMatrix, residualVector } = assembleHeatConductionMat(
          meshData,
          boundaryConditions,
          coefficientFunctions,
        ));
        const linearSystemResult = yield {
          solverMethod,
          fallback,
          jacobianMatrix,
          residualVector,
          options: this.getLinearSolverOptions(options),
        };
        solutionVector = linearSystemResult.solutionVector;
        usedMethod = linearSystemResult.method ?? solverMethod;
        recordLinearSolve(report, linearSystemResult);
      }
    } else if (this.solverConfig === "frontPropagation") {
      // Initialize eikonalActivationFlag
      let eikonalActivationFlag = 0; // TODO: make activationFlag a generic variable (not only for eikonal)
      const eikonalExteralIterations = 5; // Number of incremental steps for the eikonal equation

      // Create context object with all necessary properties
      const context = {
        meshData: meshData,
        boundaryConditions: boundaryConditions,
        eikonalActivationFlag: eikonalActivationFlag,
        solverMethod,
        initialSolution,
        // TODO: Consider using different maxIterations/tolerance for Newton-Raphson and linear solver
        maxIterations: options.maxIterations ?? this.maxIterations,
        tolerance: options.tolerance ?? this.tolerance,
        // The iterative linear solver of each Newton-Raphson iteration takes the solver options
        linearSolverOptions: { ...this.solverOptions, method: undefined },
        // Used only by the frontal solver
        assembleFront: (elementArgs) =>
          assembleFrontPropagationFront({
            ...elementArgs,
            eikonalActivationFlag: context.eikonalActivationFlag,
          }),
        boundaryConditionsHandler: new GenericBoundaryConditions(
          boundaryConditions,
          meshData.boundaryElements,
          meshData.nop,
          meshData.meshDimension,
          meshData.elementOrder,
          meshData.elementShape,
        ),
      };

      // Count the incremental steps with an integer, so that the last step activates the eikonal equation
      // exactly (accumulating 1 / eikonalExteralIterations can overshoot 1 and skip it)
      for (let stepIndex = 0; stepIndex <= eikonalExteralIterations; stepIndex++) {
        eikonalActivationFlag = stepIndex / eikonalExteralIterations;

        // Update the context object with current eikonalActivationFlag
        context.eikonalActivationFlag = eikonalActivationFlag;

        // Pass the previous solution as initial guess
        if (solutionVector.length > 0) {
          context.initialSolution = [...solutionVector];
        }

        // Solve the assembled non-linear system
        const newtonRaphsonResult = yield* newtonRaphsonSteps(assembleFrontPropagationMat, context);

        // Extract results
        jacobianMatrix = newtonRaphsonResult.jacobianMatrix;
        residualVector = newtonRaphsonResult.residualVector;
        solutionVector = newtonRaphsonResult.solutionVector;
        recordNewtonSolve(report, newtonRaphsonResult);

        // Stop at the first step that does not converge, instead of continuing from a wrong solution
        if (!newtonRaphsonResult.converged) {
          throw new FEAScriptError(
            "NOT_CONVERGED",
            `Front propagation did not converge at eikonal activation ${eikonalActivationFlag} (step ${stepIndex} of ${eikonalExteralIterations}). The solution is not valid; a finer mesh may be required.`,
          );
        }
      }
    } else if (this.solverConfig === "generalFormPDE") {
      // Check if using frontal solver for the linear PDE (the nonlinear PDE uses it inside Newton-Raphson)
      if (solverMethod === "frontal" && !this.nonlinear) {
        const genericBoundaryConditions = new GenericBoundaryConditions(
          boundaryConditions,
          meshData.boundaryElements,
          meshData.nop,
          meshData.meshDimension,
          meshData.elementOrder,
          meshData.elementShape,
        );
        const frontalResult = runFrontalSolver(
          (elementArgs) =>
            assembleGeneralFormPDEFront({
              ...elementArgs,
              coefficientFunctions: coefficientFunctions,
            }),
          meshData,
          genericBoundaryConditions,
        );
        solutionVector = frontalResult.solutionVector;
      } else if (this.nonlinear) {
        // Solve the nonlinear PDE with the Newton-Raphson method
        const context = {
          meshData,
          boundaryConditions: boundaryConditions,
          solverMethod,
          maxIterations: options.maxIterations ?? this.maxIterations,
          tolerance: options.tolerance ?? this.tolerance,
          // The iterative linear solver of each Newton-Raphson iteration takes the solver options
          linearSolverOptions: { ...this.solverOptions, method: undefined },
          // Used only by the frontal solver
          assembleFront: (elementArgs) =>
            assembleGeneralFormPDENonlinearFront({
              ...elementArgs,
              coefficientFunctions: coefficientFunctions,
            }),
          boundaryConditionsHandler: new GenericBoundaryConditions(
            boundaryConditions,
            meshData.boundaryElements,
            meshData.nop,
            meshData.meshDimension,
            meshData.elementOrder,
            meshData.elementShape,
          ),
        };

        const newtonRaphsonResult = yield* newtonRaphsonSteps(
          (meshDataArg, boundaryConditionsArg, solutionVectorArg) =>
            assembleGeneralFormPDENonlinearMat(
              meshDataArg,
              boundaryConditionsArg,
              coefficientFunctions,
              solutionVectorArg,
            ),
          context,
        );

        if (!newtonRaphsonResult.converged) {
          throw new FEAScriptError(
            "NOT_CONVERGED",
            `Nonlinear general form PDE did not converge after ${
              newtonRaphsonResult.iterations
            } Newton-Raphson iteration${newtonRaphsonResult.iterations === 1 ? "" : "s"}`,
          );
        }

        jacobianMatrix = newtonRaphsonResult.jacobianMatrix;
        residualVector = newtonRaphsonResult.residualVector;
        solutionVector = newtonRaphsonResult.solutionVector;
        recordNewtonSolve(report, newtonRaphsonResult);
      } else {
        // Use regular linear solver methods
        ({ jacobianMatrix, residualVector } = assembleGeneralFormPDEMat(
          meshData,
          boundaryConditions,
          coefficientFunctions,
        ));

        const linearSystemResult = yield {
          solverMethod,
          fallback,
          jacobianMatrix,
          residualVector,
          options: this.getLinearSolverOptions(options),
        };
        solutionVector = linearSystemResult.solutionVector;
        usedMethod = linearSystemResult.method ?? solverMethod;
        recordLinearSolve(report, linearSystemResult);
      }
    } else if (this.solverConfig === "creepingFlow") {
      // Use regular linear solver methods for steady creeping flow
      const creepingFlowResult = assembleCreepingFlowMatrix(
        meshData,
        boundaryConditions,
        coefficientFunctions,
      );
      jacobianMatrix = creepingFlowResult.jacobianMatrix;
      residualVector = creepingFlowResult.residualVector;

      // The pressure rows of the saddle-point matrix have zeros on the diagonal. The LU decomposition fills in
      // much less with a column ordering of AᵀA and a small pivoting threshold (3 to 4 times faster)
      const linearSystemResult = yield {
        solverMethod,
        jacobianMatrix,
        residualVector,
        options: { ...this.getLinearSolverOptions(options), ordering: 3, pivotThreshold: 0.001 },
      };
      solutionVector = linearSystemResult.solutionVector;
      recordLinearSolve(report, linearSystemResult);

      // Split the solution vector into velocity and pressure fields
      fields = extractCreepingFlowFields(solutionVector, meshData, creepingFlowResult.pressureNodeIndices);
    } else if (this.solverConfig === "eulerBernoulliBeam") {
      // Use regular linear solver methods for the 1D Euler-Bernoulli beam model
      const beamResult = assembleEulerBernoulliBeamMat(meshData, boundaryConditions, coefficientFunctions);
      jacobianMatrix = beamResult.jacobianMatrix;
      residualVector = beamResult.residualVector;

      const linearSystemResult = yield {
        solverMethod,
        fallback,
        jacobianMatrix,
        residualVector,
        options: this.getLinearSolverOptions(options),
      };
      solutionVector = linearSystemResult.solutionVector;
      usedMethod = linearSystemResult.method ?? solverMethod;
      recordLinearSolve(report, linearSystemResult);

      // Split the solution vector into deflection and rotation fields (2 DOFs per node)
      fields = extractEulerBernoulliBeamFields(solutionVector, beamResult.dofsPerNode);
    }

    this.validateSolution(solutionVector);
    const solveTime = performance.now() - startTime;
    basicLog(`Solving process completed in ${solveTime.toFixed(1)} ms`);

    // A solve that does not converge throws NOT_CONVERGED, so a returned result has converged
    const info = {
      method: usedMethod,
      converged: true,
      ...report,
      preconditioner: preconditionerOf(usedMethod, this.getLinearSolverOptions(options)),
      threads: 1,
      solveTime,
    };
    return this.buildResult(solutionVector, nodesCoordinates, fields, info);
  }

  /**
   * Method to solve the model for a list of runs, each a change to it, spread over workers: a parameter sweep,
   * for example one solve for each value of a coefficient or a boundary condition. The runs are independent, so
   * they need no shared memory and work on any page; each gives the result that solve() gives for the model with
   * its changes, bit for bit. The model itself is not changed
   * @param {BatchRun[]} runs - The changes of each run, in the form of a config object (see setConfig), e.g.
   *  `{ coefficients: { k: 50 } }` or `{ boundaryConditions: { top: { type: "convection", h: 10,
   *  ambientTemperature: 20 } } }`
   * @param {SolveBatchOptions} [options] - threads ("auto" or a number), signal, onResult and, in the browser,
   *  workerUrl
   * @returns {Promise<Array<SolveResult | Error>>} The results, in the order of the runs. A run that fails while
   *  solving (e.g. NOT_CONVERGED) does not stop the others: its error, with "Run i: " before its message and its
   *  code kept, is in its place among the results, so check each with `result instanceof Error`
   * @throws {FEAScriptError} INVALID_INPUT before any solve, naming each run that is not valid (and, with more
   *  than one thread, each coefficient given as a function, which a worker cannot receive); INTERNAL_ERROR when a
   *  worker itself fails; the reason of the signal when it aborts
   */
  async solveBatch(runs, options = {}) {
    const problems = [];
    if (!Array.isArray(runs) || runs.length === 0) {
      problems.push(
        `The runs must be a non-empty list of config changes, e.g. [{ coefficients: { k: 50 } }].`,
      );
    } else {
      runs.forEach((run, index) => {
        if (!isPlainObject(run)) problems.push(`Run ${index} must be an object; got ${describeValue(run)}.`);
      });
    }
    if (!isPlainObject(options)) {
      problems.push(`The options must be an object, e.g. { threads: 4 }; got ${describeValue(options)}.`);
    } else {
      const optionKeys = ["threads", "signal", "onResult", "workerUrl"];
      Object.keys(options)
        .filter((key) => !optionKeys.includes(key))
        .forEach((key) =>
          problems.push(`Unknown option ${key}. Options of solveBatch: ${optionKeys.join(", ")}.`),
        );
      const { threads, signal, onResult, workerUrl } = options;
      if (threads !== undefined && threads !== "auto" && !(Number.isInteger(threads) && threads > 0)) {
        problems.push(`Option threads must be "auto" or a positive integer; got ${describeValue(threads)}.`);
      }
      if (signal !== undefined && typeof signal?.addEventListener !== "function") {
        problems.push("Option signal must be an AbortSignal.");
      }
      if (onResult !== undefined && typeof onResult !== "function") {
        problems.push("Option onResult must be a function.");
      }
      if (workerUrl !== undefined && typeof workerUrl !== "string" && !(workerUrl instanceof URL)) {
        problems.push(
          `Option workerUrl must be a URL, as text or a URL object; got ${describeValue(workerUrl)}.`,
        );
      }
    }
    FEAScriptError.throwIfAny("INVALID_INPUT", problems);

    const { threads = "auto", signal, onResult, workerUrl } = options;
    signal?.throwIfAborted?.();

    // Every run is checked here, so that a misspelled key or a formula that is not valid stops the batch before
    // anything is solved
    const base = this.toConfig();
    const configs = runs.map((run) => mergeRunConfig(base, run));
    configs.forEach((config, index) => {
      try {
        new FEAScriptModel().setConfig(config);
      } catch (error) {
        const details = error?.details ?? [String(error?.message ?? error)];
        problems.push(...details.map((detail) => `Run ${index}: ${detail}`));
      }
    });
    FEAScriptError.throwIfAny("INVALID_INPUT", problems);

    // A function reaches a worker only as its source, without the variables around it. With a number of threads
    // it is refused here, rather than failing in the worker or giving a different result; "auto" then stays in the
    // calling thread
    const functionProblems = configs.flatMap((config, index) =>
      functionsInConfig(config).map(
        (name) =>
          `Run ${index}: the ${name} is a function, which a worker cannot receive; give it as a formula, e.g. ` +
          `"1 + 0.1 * x", or use { threads: 1 }.`,
      ),
    );
    let workerCount = threads === "auto" ? await logicalCores() : threads;
    workerCount = workersAvailable ? Math.min(workerCount, configs.length) : 1;
    if (workerCount > 1 && functionProblems.length > 0) {
      if (threads !== "auto") FEAScriptError.throwIfAny("INVALID_INPUT", functionProblems);
      workerCount = 1;
    }

    // The runs solved one after another in the calling thread, from run `first` on. Between runs the event loop
    // runs, so that an abort takes effect before the next run and a page can show the progress of onResult
    const results = new Array(configs.length);
    const solveHere = async (first, last) => {
      for (let index = first; index < last; index++) {
        if (index > first) await new Promise((resolve) => setTimeout(resolve, 0));
        signal?.throwIfAborted?.();
        const model = new FEAScriptModel();
        model.setConfig(configs[index]);
        try {
          results[index] = model.solve();
        } catch (error) {
          results[index] = runError(error, index);
        }
        onResult?.(index, results[index]);
      }
    };

    if (workerCount <= 1) {
      await solveHere(0, configs.length);
      return results;
    }

    // "auto" solves the first run here and measures it: starting workers takes about a second or two (they load
    // the library), so they are used only when the other runs would take longer than that in this thread
    let first = 0;
    if (threads === "auto") {
      const start = performance.now();
      await solveHere(0, 1);
      first = 1;
      const remaining = configs.length - 1;
      if ((performance.now() - start) * remaining < workerStartupTime) {
        await solveHere(1, configs.length);
        return results;
      }
      workerCount = Math.min(workerCount, remaining);
    }
    const rest = await runBatchInWorkers(configs.slice(first), {
      threads: workerCount,
      signal,
      firstIndex: first,
      onResult,
      workerUrl,
    });
    rest.forEach((result, offset) => (results[first + offset] = result));
    return results;
  }

  /**
   * Method to solve the finite element problem asynchronously: with the iterative solvers on several threads, or
   * with "jacobi-gpu" on the GPU. It gives the result of solve() bit for bit, whatever the number of threads
   * @param {SolveAsyncOptions | object | null} [options] - threads ("auto" or a number; see SolveAsyncOptions),
   *  computeEngine (for "jacobi-gpu"), maxIterations and tolerance; in the deprecated form of 0.4,
   *  solveAsync(computeEngine, options), the compute engine or null
   * @param {SolveOptions} [deprecatedOptions] - The options of the deprecated form solveAsync(computeEngine, options)
   * @returns {Promise<SolveResult>} A promise that resolves to the result, in the same shape as for solve();
   *  `info.threads` gives the threads used
   * @throws {FEAScriptError} INVALID_INPUT for unknown or wrong options, and what solve() throws
   */
  async solveAsync(options = {}, deprecatedOptions) {
    // The form of 0.4, solveAsync(computeEngine, options): its first argument is an engine, or null
    if (deprecatedOptions !== undefined || !isPlainObject(options)) {
      warnOnce(
        "solveAsync-engine",
        "solveAsync(computeEngine, options) is deprecated and will be removed in a future version. Use " +
          "solveAsync({ computeEngine, ...options }).",
      );
      return this.solveOnGpu(options ?? null, deprecatedOptions ?? {});
    }

    const optionKeys = ["threads", "computeEngine", "maxIterations", "tolerance"];
    const problems = Object.keys(options)
      .filter((key) => !optionKeys.includes(key))
      .map((key) => `Unknown option ${key}. Options of solveAsync: ${optionKeys.join(", ")}.`);
    const { threads = "auto", computeEngine, ...solveOptions } = options;
    if (threads !== "auto" && !(Number.isInteger(threads) && threads > 0)) {
      problems.push(`Option threads must be "auto" or a positive integer; got ${describeValue(threads)}.`);
    }
    if (computeEngine != null && this.solverMethod !== "jacobi-gpu") {
      problems.push(`Option computeEngine is for the "jacobi-gpu" solver, not "${this.solverMethod}".`);
    }
    FEAScriptError.throwIfAny("INVALID_INPUT", problems);

    if (this.solverMethod === "jacobi-gpu") return this.solveOnGpu(computeEngine ?? null, solveOptions);

    // The steps of solve(), with each linear system of a threaded method solved on the threads
    const steps = this.solveSteps(solveOptions);
    let threadsUsed = 1;
    let step = steps.next();
    while (!step.done) {
      const { solverMethod, jacobianMatrix, residualVector, options: linearOptions } = step.value;
      const n = residualVector.length;
      let count = threads;
      if (threads === "auto")
        count = n < autoThreadsMinimumUnknowns ? 1 : Math.min(autoThreads, await logicalCores());
      // PCG and GMRES run on several threads with the Jacobi preconditioner only (PCG's default is IC(0))
      const preconditioner = linearOptions.preconditioner ?? { pcg: "ic0", gmres: "ilu0" }[solverMethod];
      const threaded =
        threadedSolverMethods.includes(solverMethod) &&
        (solverMethod === "jacobi" || preconditioner === "jacobi");
      if (count > 1 && threads !== "auto" && !threaded && threadedSolverMethods.includes(solverMethod)) {
        warnOnce(
          `threadsPreconditioner:${solverMethod}:${preconditioner}`,
          `The preconditioner "${preconditioner}" of "${solverMethod}" runs on one thread, so this solve uses one thread. For several threads, set solver: { method: "${solverMethod}", preconditioner: "jacobi" }.`,
        );
      }
      let linearSystemResult;
      try {
        if (count > 1 && threaded) {
          linearSystemResult = await solveLinearSystemAsync(solverMethod, jacobianMatrix, residualVector, {
            ...linearOptions,
            threads: count,
          });
          threadsUsed = Math.max(threadsUsed, linearSystemResult.threads);
        } else {
          linearSystemResult = solveLinearSystem(solverMethod, jacobianMatrix, residualVector, linearOptions);
        }
        linearSystemResult = { ...linearSystemResult, method: solverMethod };
      } catch (error) {
        // A default "pcg" falls back to "lusolve", as in solve() (see solveLinearStep)
        if (!shouldFallBack(step.value, error)) throw error;
        const { fallback } = step.value;
        linearSystemResult = {
          ...solveLinearSystem(fallback, jacobianMatrix, residualVector, linearOptions),
          method: fallback,
        };
      }
      step = steps.next(linearSystemResult);
    }
    const result = step.value;
    result.info.threads = threadsUsed;
    return result;
  }

  /**
   * Method to solve the finite element problem with "jacobi-gpu", on the GPU
   * @param {object | null} computeEngine - An initialized WebGPU compute engine to reuse across solves; when null,
   *  a temporary one is created for this solve and terminated afterwards. A provided engine is not terminated, so
   *  the caller remains responsible for it
   * @param {SolveOptions} [options] - Additional parameters for the solver, such as `maxIterations` and `tolerance`
   * @returns {Promise<SolveResult>} A promise that resolves to the result, in the same shape as for solve()
   * @private
   */
  async solveOnGpu(computeEngine, options = {}) {
    const startTime = performance.now();
    this.validateModel();
    const refuse = () =>
      new FEAScriptError(
        "UNSUPPORTED_SOLVER",
        `solveAsync() supports heatConduction with "jacobi-gpu", not ${this.solverConfig} with "${this.solverMethod}"`,
      );
    if (this.solverConfig !== "heatConduction") throw refuse();

    let jacobianMatrix = [];
    let residualVector = [];
    let solutionVector = new Float64Array(0);
    const report = { iterations: null, residual: null, newton: null, multigrid: null }; // The run report of the linear solver

    basicLog("Preparing mesh...");
    let meshData = prepareMesh(this);
    let boundaryConditions = this.resolveBoundaryConditions(meshData);
    this.validateBoundaries(meshData, boundaryConditions);
    if (this.solverConfig === "heatConduction") this.validateHeatConductionConditions(boundaryConditions);
    basicLog("Mesh preparation completed");
    const nodesCoordinates = {
      nodesXCoordinates: meshData.nodesXCoordinates,
      nodesYCoordinates: meshData.nodesYCoordinates,
    };

    // With units set, the solve runs in SI on converted copies; the model and the result keep the user's units
    let coefficientFunctions;
    ({ meshData, boundaryConditions, coefficientFunctions } = this.inputsInSI(meshData, boundaryConditions));

    basicLog("Beginning solving process...");

    basicLog(`Using solver: ${this.solverConfig}`);
    if (this.solverConfig === "heatConduction") {
      ({ jacobianMatrix, residualVector } = assembleHeatConductionMat(
        meshData,
        boundaryConditions,
        coefficientFunctions,
      ));

      if (this.solverMethod !== "jacobi-gpu") {
        throw refuse();
      }

      const linearSystemResult = await solveLinearSystemAsync("jacobi-gpu", jacobianMatrix, residualVector, {
        computeEngine,
        ...this.getLinearSolverOptions(options),
      });
      solutionVector = linearSystemResult.solutionVector;
      recordLinearSolve(report, linearSystemResult);
    }
    this.validateSolution(solutionVector);
    const solveTime = performance.now() - startTime;
    basicLog(`Solving process completed in ${solveTime.toFixed(1)} ms`);

    const info = {
      method: this.solverMethod,
      converged: true,
      ...report,
      preconditioner: null,
      threads: 1,
      solveTime,
    };
    return this.buildResult(solutionVector, nodesCoordinates, null, info);
  }

  /**
   * Method to build the result of a solve, the same shape for every model and solver method
   * @param {Float64Array} solutionVector - The solution vector
   * @param {object} nodesCoordinates - The coordinates of the mesh nodes (deprecated in the result)
   * @param {object | null} nodalFields - The nodal fields split from the solution vector, for models with more
   *  than one unknown per node, or null
   * @param {RunReport} info - The run report
   * @returns {SolveResult} The result
   * @private
   */
  buildResult(solutionVector, nodesCoordinates, nodalFields, info) {
    const { fields, fieldInfo } = buildResultFields(
      this.solverConfig,
      solutionVector,
      nodalFields,
      (quantity) => this.unitOf(quantity),
    );
    const units = this.units
      ? Object.fromEntries(
          modelQuantities[this.solverConfig].map((quantity) => [quantity, this.unitOf(quantity).unit]),
        )
      : null;
    return {
      model: this.solverConfig,
      mesh: this.getMesh(),
      fields,
      fieldInfo,
      units,
      info,
      solutionVector,
      nodesCoordinates,
    };
  }
}
