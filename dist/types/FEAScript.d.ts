/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2027 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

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
    constructor(config?: ModelConfig);
    solverConfig: ModelName | null;
    geometry: object | null;
    meshConfig: object | null;
    mesh: object | null;
    boundaryConditions: {};
    solverMethod: string;
    solverMethodSet: boolean;
    solverOptions: {
        /**
         * - The linear solver method. Without it, "pcg" for heat conduction, the
         * Euler-Bernoulli beam and the linear general form PDE (falling back to "lusolve" if PCG cannot solve the system,
         * e.g. a PDE with advection), and "lusolve" for the other models
         */
        method?: SolverMethod | undefined;
        /**
         * - Iteration limit of the iterative linear solvers
         */
        maxIterations?: number | undefined;
        /**
         * - Tolerance of the iterative linear solvers, on the residual relative to the
         * right-hand side, and on the same with each equation divided by its diagonal entry, so that small coefficients do
         * not stop them early
         */
        tolerance?: number | undefined;
        /**
         * - The preconditioner of "pcg" (default
         * "ic0"; "jacobi" runs on several threads) or "gmres" (default "ilu0"); only with those methods
         */
        preconditioner?: "jacobi" | "ssor" | "ic0" | "amg" | "ilu0" | undefined;
    } | null;
    coefficientFunctions: import("./types.js").CoefficientFunctions | null;
    coefficientInputs: {
        [x: string]: import("./types.js").ConfigCoefficient;
    } | null;
    geometryInput: Geometry | null;
    meshConfigInput: MeshConfig | import("./types.js").ConfigMeshConfig | null;
    meshFromSetMesh: boolean;
    boundaryConditionInputs: {};
    units: {
        /**
         * - Coordinates, the geometry, the mesh size, the beam deflection and `w` (default "m")
         */
        length?: string | undefined;
        /**
         * - Boundary temperatures and the result `temperature` (default "K"). A temperature
         * in C or F converts with its offset; inside another unit, e.g. "W/(m*C)", C and F are temperature differences
         */
        temperature?: string | undefined;
        /**
         * - Thermal conductivity (default "W/(m*K)")
         */
        thermalConductivity?: string | undefined;
        /**
         * - The `h` of a convection condition (default "W/(m^2*K)")
         */
        heatTransferCoefficient?: string | undefined;
        /**
         * - Volumetric heat source (default "W/m^3")
         */
        heatSource?: string | undefined;
        /**
         * - Boundary velocities and the results `u`, `v` and `velocityMagnitude` of creeping
         * flow (default "m/s")
         */
        velocity?: string | undefined;
        /**
         * - Dynamic viscosity (default "Pa*s")
         */
        viscosity?: string | undefined;
        /**
         * - The creeping flow pressure `p` (default "Pa")
         */
        pressure?: string | undefined;
        /**
         * - The beam's `EI` (default "N*m^2")
         */
        bendingStiffness?: string | undefined;
        /**
         * - The beam's `q` (default "N/m")
         */
        distributedLoad?: string | undefined;
        /**
         * - The beam's `c0` (default "N/m^2")
         */
        foundationStiffness?: string | undefined;
        /**
         * - Nodal forces (default "N")
         */
        force?: string | undefined;
        /**
         * - Nodal moments (default "N*m")
         */
        moment?: string | undefined;
        /**
         * - The `stiffness` of a spring condition (default "N/m")
         */
        springStiffness?: string | undefined;
        /**
         * - The beam's `rotation` condition and the result `theta` (default "rad")
         */
        angle?: string | undefined;
    } | null;
    unitConversions: Record<string, {
        unit: string;
        factor: number;
        offset: number;
    }> | null;
    /**
     * Method to set the model configuration
     * @param {ModelName} modelConfig - The model: "heatConduction", "generalFormPDE", "frontPropagation",
     *  "creepingFlow" or "eulerBernoulliBeam" (the names of FEAScript 0.3, with the "Script" suffix, are deprecated)
     * @param {ModelOptions} [options] - Optional additional configuration: the coefficients of the model
     *  (coefficientFunctions), nonlinear (the general form PDE with the Newton-Raphson method), the linear solver
     *  (solver, see setSolverOptions), and maxIterations and tolerance of the Newton-Raphson method (and of the
     *  iterative linear solvers, unless options.solver gives them)
     */
    setModelConfig(modelConfig: ModelName, options?: ModelOptions): void;
    nonlinear: boolean | undefined;
    maxIterations: number | undefined;
    tolerance: number | undefined;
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
    setUnits(units: Units | null): void;
    /**
     * Method to get the unit of a quantity and its conversion to SI: the unit set, or the SI unit when the
     * quantity is not named
     * @param {Quantity} quantity - The quantity, e.g. "temperature"
     * @returns {{ unit: string, factor: number, offset: number } | null} SI value = factor * value + offset, or
     *  null when no units are set
     * @private
     */
    private unitOf;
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
    private inputsInSI;
    /**
     * Method to make a number a constant function, for each coefficient that the model uses as a function (EI, c0
     * and q of the beam, A, B, C, D and dDdu of the general-form PDE)
     * @param {object | null} coefficients - The coefficients of the solve
     * @returns {object | null} The same coefficients, with those numbers made functions
     * @private
     */
    private asFunctions;
    /**
     * Method to set the geometry of the domain, which setMeshConfig then meshes
     * @param {Geometry} geometry - `{ line: length }` (1D, boundaries "left" and "right"), `{ rectangle: [width,
     *  height] }` (boundaries "bottom", "right", "top", "left") or `{ shape, holes, points }`, a
     *  polygon with holes whose boundaries are named, written as a path `{ start, boundaries: [{ name, to }] }`
     *  (see geometry.js). The boundary conditions are keyed by the boundary names
     */
    setGeometry(geometry: Geometry): void;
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
    setMeshConfig(meshConfig: MeshConfig): void;
    /**
     * Method to set the mesh directly: a mesh imported with importGmshMesh, or generated with
     * generateTriangleMesh or generateQuadrilateralMesh. The geometry and the mesh configuration are not used
     * @param {MeshInput} mesh - The mesh: in the common structure, from a mesher or importGmshMesh, or of 0.4
     */
    setMesh(mesh: MeshInput): void;
    /**
     * Method to get the mesh object of the model, generating it from the geometry and the mesh configuration at
     * the first call
     * @returns {Mesh} The mesh object
     * @throws {FEAScriptError} INVALID_INPUT when no mesh can be made
     */
    getMesh(): Mesh;
    /**
     * Method to get the dimension of the mesh, "1D" or "2D", or null when no mesh is set
     * @returns {"1D" | "2D" | null}
     */
    getMeshDimension(): "1D" | "2D" | null;
    /**
     * Method to get the boundary conditions keyed by the boundary names of the mesh, with the deprecated numeric
     * keys of FEAScript 0.3 (and the Gmsh tags minus one) mapped to the names, with a warning
     * @param {object} meshData - The prepared mesh
     * @returns {object} The boundary conditions by boundary name
     * @private
     */
    private resolveBoundaryConditions;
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
    setSolverOptions(solver: SolverOptions): void;
    /**
     * Method to get the iteration limit and tolerance of the linear solver: those of the solve call, else those of
     * the solver options, else those of setModelConfig; and the preconditioner of the solver options
     * @param {object} [options] - The options of the solve call
     * @returns {object} The maxIterations, tolerance and preconditioner of the linear solver
     * @private
     */
    private getLinearSolverOptions;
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
    addBoundaryCondition(boundaryKey: string | number, condition: BoundaryCondition | BoundaryCondition[] | ArrayBoundaryCondition | ArrayBoundaryCondition[]): void;
    /**
     * Method to set the whole model from one config object, replacing everything set before: the model and its
     * coefficients, the geometry with its mesh settings or a mesh, the boundary conditions and the solver.
     * Coefficients and the triangle mesh size may be numbers, formulas as text (e.g. "1 + 0.1 * x") or functions
     * @param {ModelConfig} config - The config object
     * @throws {FEAScriptError} INVALID_INPUT, listing each problem (unknown keys, a missing model or domain, unknown
     *  coefficients, formulas that are not valid, ...)
     */
    setConfig(config: ModelConfig): void;
    /**
     * Method to get the whole model as one config object, as setConfig takes it. Coefficients come back as they
     * were given: numbers, formulas as text, or functions
     * @param {ToConfigOptions} [options] - `json: true` to throw instead of returning a function, which
     *  JSON.stringify would drop
     * @returns {ModelConfig} The config object
     * @throws {FEAScriptError} INVALID_INPUT when no model is set, or with `json: true` for each coefficient or mesh
     *  size that is a function
     */
    toConfig(options?: ToConfigOptions): ModelConfig;
    /**
     * Method to stop a solve with a solver method that the selected model cannot use
     * @throws {FEAScriptError} If the combination is not supported
     * @private
     */
    private validateSolverMethod;
    /**
     * Method to get the solver method of a solve: the one set, or else the default of the model. The default is
     * "pcg" (with the "ic0" preconditioner) for the models whose linear system is symmetric positive definite, or
     * can be: heat conduction, the Euler-Bernoulli beam and the linear general form PDE; "lusolve" for the others. A
     * solve with the default "pcg" falls back to "lusolve" if PCG cannot solve the system: quietly when the system is
     * not symmetric (a general form PDE with advection), and with a warning otherwise
     * @returns {SolverMethod} The solver method
     */
    resolveSolverMethod(): SolverMethod;
    /**
     * Method to check the model input that does not depend on the mesh, before anything is computed. Every
     * problem found is reported at once, in one error
     * @throws {FEAScriptError} INVALID_INPUT, listing each problem
     * @private
     */
    private validateModel;
    /**
     * Method to find boundary conditions with a type that the selected model does not recognize, or with missing
     * or non-numeric values (an unrecognized condition would otherwise be ignored, and a missing value gives NaN)
     * @returns {string[]} The problems found
     * @private
     */
    private findBoundaryConditionProblems;
    /**
     * Method to find missing coefficient functions, coefficients of the wrong type, and coefficient names that the
     * model does not use (e.g. a misspelled one, which would otherwise leave the default value in place)
     * @returns {string[]} The problems found
     * @private
     */
    private findCoefficientFunctionProblems;
    /**
     * Method to check that every boundary condition refers to a boundary (or, for the Euler-Bernoulli beam, a node)
     * of the mesh, and is not on an imported boundary that is incomplete. A condition on a boundary that does not
     * exist would otherwise stop the solve with a TypeError, and one on an incomplete boundary would apply to only
     * part of it
     * @param {object} meshData - Object containing the prepared mesh data
     * @throws {FEAScriptError} INVALID_INPUT, listing each such condition
     * @private
     */
    private validateBoundaries;
    /**
     * Method to stop a heat conduction solve in which no boundary fixes the temperature. With zero heat flux on every
     * boundary ("symmetry" or no condition, or convection with h = 0) the system matrix is singular: the temperature
     * is determined only up to a constant, and with a heat source there is no steady solution. Rounding hides this
     * from the solvers, which return meaningless values (around 1e14) instead of failing
     * @param {object} boundaryConditions - The boundary conditions by boundary name, in the internal array form
     * @throws {FEAScriptError} SINGULAR_MATRIX
     * @private
     */
    private validateHeatConductionConditions;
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
    private validateBeamConditions;
    /**
     * Method to stop a creeping flow solve in which no boundary sets the velocity. With "stressFree" or no
     * condition on every boundary the velocity is determined only up to a constant, and the solvers
     * return zeros instead of failing
     * @param {object} boundaryConditions - The boundary conditions by boundary name, in the internal array form
     * @throws {FEAScriptError} SINGULAR_MATRIX
     * @private
     */
    private validateCreepingFlowConditions;
    /**
     * Method to stop a solve whose solution contains NaN or infinite values, e.g. from a coefficient function that
     * returns NaN for some x, instead of returning it
     * @param {Float64Array} solutionVector - The solution vector
     * @throws {FEAScriptError} NON_FINITE_VALUES
     * @private
     */
    private validateSolution;
    /**
     * Method to set the solver method
     * @deprecated Use setModelConfig(model, { solver: { method } }); setSolverMethod will be removed in a future
     *  version
     * @param {SolverMethod} solverMethod - The solver method
     */
    setSolverMethod(solverMethod: SolverMethod): void;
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
    solve(options?: SolveOptions): SolveResult;
    /**
     * Method to run a solve as steps that yield each linear system to solve, so that solve() can drive it on this
     * thread and solveAsync() with the threaded solvers, with the same code and the same result
     * @param {SolveOptions} [options] - Additional parameters for the solver, such as `maxIterations` and `tolerance`
     * @yields {object} A linear system { solverMethod, jacobianMatrix, residualVector, options }, to be answered with
     *  what solveLinearSystem returns for it
     * @returns {SolveResult} The result of the solve (see solve)
     * @private
     */
    private solveSteps;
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
    solveBatch(runs: BatchRun[], options?: SolveBatchOptions): Promise<Array<SolveResult | Error>>;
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
    solveAsync(options?: SolveAsyncOptions | object | null, deprecatedOptions?: SolveOptions): Promise<SolveResult>;
    /**
     * Method to solve the finite element problem with "jacobi-gpu", on the GPU
     * @param {object | null} computeEngine - An initialized WebGPU compute engine to reuse across solves; when null,
     *  a temporary one is created for this solve and terminated afterwards. A provided engine is not terminated, so
     *  the caller remains responsible for it
     * @param {SolveOptions} [options] - Additional parameters for the solver, such as `maxIterations` and `tolerance`
     * @returns {Promise<SolveResult>} A promise that resolves to the result, in the same shape as for solve()
     * @private
     */
    private solveOnGpu;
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
    private buildResult;
}
import type { ModelName } from "./types.js";
import type { SolverMethod } from "./types.js";
import type { Geometry } from "./types.js";
import type { MeshConfig } from "./types.js";
import type { ModelOptions } from "./types.js";
import type { Units } from "./types.js";
import type { MeshInput } from "./types.js";
import type { Mesh } from "./types.js";
import type { SolverOptions } from "./types.js";
import type { BoundaryCondition } from "./types.js";
import type { ArrayBoundaryCondition } from "./types.js";
import type { ModelConfig } from "./types.js";
import type { ToConfigOptions } from "./types.js";
import type { SolveOptions } from "./types.js";
import type { SolveResult } from "./types.js";
import type { BatchRun } from "./types.js";
import type { SolveBatchOptions } from "./types.js";
import type { SolveAsyncOptions } from "./types.js";
