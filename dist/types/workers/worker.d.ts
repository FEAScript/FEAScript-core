/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2026 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

/**
 * Class to facilitate communication with web workers for FEAScript operations
 */
export class FEAScriptWorker {
    /**
     * Constructor to initialize the FEAScriptWorker class
     * Sets up the worker and initializes the workerWrapper
     * @param {FEAScriptWorkerOptions} [options] - `workerUrl`: the URL of feascript-worker.esm.js, for a page built
     *  with a bundler such as Vite or webpack, which does not keep the worker file beside feascript.esm.js
     */
    constructor(options?: FEAScriptWorkerOptions);
    worker: Worker | null;
    feaWorker: any;
    isReady: boolean;
    workerUrl: string | URL | null;
    started: Promise<void>;
    /**
     * Function to initialize the web worker and wrap it using Comlink
     * @private
     * @throws Will throw an error if the worker fails to initialize
     */
    private _initWorker;
    /**
     * Function to ensure that the worker is ready before performing any operations
     * @private
     * @returns {Promise<void>} Resolves as soon as the worker is ready
     * @throws Will throw an error if the worker fails to start, or is not ready within the timeout period
     */
    private _ensureReady;
    /**
     * Function to set the model configuration in the worker
     * @param {ModelName} modelConfig - The model configuration to set
     * @param {ModelOptions} [options] - Optional additional configuration, as in FEAScriptModel.setModelConfig. The
     *  coefficient functions are sent to the worker as source code, so they must be self-contained (no outer variables)
     * @returns {Promise<boolean>} Resolves when the configuration is set
     */
    setModelConfig(modelConfig: ModelName, options?: ModelOptions): Promise<boolean>;
    /**
     * Function to set the whole model in the worker from one config object, as FEAScriptModel.setConfig takes it.
     * A coefficient given as a function is sent as its source code, so it must be self-contained (no outer
     * variables); formulas as text have no such limit
     * @param {ModelConfig} config - The config object
     * @returns {Promise<boolean>} Resolves when the config is set
     */
    setConfig(config: ModelConfig): Promise<boolean>;
    /**
     * Function to set the units of the inputs and results in the worker, as FEAScriptModel.setUnits takes them
     * @param {Units | null} units - The units by quantity, or null to remove them
     * @returns {Promise<boolean>} Resolves when the units are set
     */
    setUnits(units: Units | null): Promise<boolean>;
    /**
     * Function to set the geometry in the worker
     * @param {Geometry} geometry - The geometry, as in FEAScriptModel.setGeometry
     * @returns {Promise<boolean>} Resolves when the geometry is set
     */
    setGeometry(geometry: Geometry): Promise<boolean>;
    /**
     * Function to set the mesh in the worker directly (a mesh of importGmshMesh, generateTriangleMesh or
     * generateQuadrilateralMesh)
     * @param {MeshInput} mesh - The mesh, as in FEAScriptModel.setMesh
     * @returns {Promise<boolean>} Resolves when the mesh is set
     */
    setMesh(mesh: MeshInput): Promise<boolean>;
    /**
     * Function to set how the geometry is meshed in the worker. A size function is sent as its source code, so
     * it must be self-contained (no outer variables)
     * @param {MeshConfig} meshConfig - The mesh configuration, as in FEAScriptModel.setMeshConfig
     * @returns {Promise<boolean>} Resolves when the configuration is set
     */
    setMeshConfig(meshConfig: MeshConfig): Promise<boolean>;
    /**
     * Function to add a boundary condition to the worker
     * @param {string | number} boundaryKey - The boundary name (for the Euler-Bernoulli beam, the 1-based node
     *  number)
     * @param {BoundaryCondition | BoundaryCondition[] | ArrayBoundaryCondition | ArrayBoundaryCondition[]} condition - The condition object, as in FEAScriptModel.addBoundaryCondition, e.g.
     *  { type: "convection", h: 1, ambientTemperature: 20 }
     * @returns {Promise<boolean>} Resolves when the boundary condition is added
     */
    addBoundaryCondition(boundaryKey: string | number, condition: BoundaryCondition | BoundaryCondition[] | ArrayBoundaryCondition | ArrayBoundaryCondition[]): Promise<boolean>;
    /**
     * Function to set the solver method in the worker
     * @deprecated Use setModelConfig(model, { solver: { method } }); setSolverMethod will be removed in a future
     *  version
     * @param {SolverMethod} solverMethod - The solver method to set
     * @returns {Promise<boolean>} Resolves when the solver method is set
     */
    setSolverMethod(solverMethod: SolverMethod): Promise<boolean>;
    /**
     * Function to request the worker to solve the problem. With `threads`, the worker solves with solveAsync, so the
     *  iterative solvers run on threads of their own, with the same result (see FEAScriptModel.solveAsync)
     * @param {SolveOptions & { threads?: "auto" | number }} [options] - Additional parameters for the solver, such as
     *  `maxIterations`, `tolerance` and `threads`
     * @returns {Promise<WorkerSolveResult>} Resolves with the solution result
     */
    solve(options?: SolveOptions & {
        threads?: "auto" | number;
    }): Promise<WorkerSolveResult>;
    /**
     * Function to retrieve model information from the worker
     * @returns {Promise<ModelInfo>} Resolves with the model information
     */
    getModelInfo(): Promise<ModelInfo>;
    /**
     * Function to send a ping request to the worker to check its availability
     * @returns {Promise<boolean>} Resolves if the worker responds
     */
    ping(): Promise<boolean>;
    /**
     * Function to terminate the worker and clean up resources
     */
    terminate(): void;
}
import type { ModelName } from "../types.js";
import type { ModelOptions } from "../types.js";
import type { ModelConfig } from "../types.js";
import type { Units } from "../types.js";
import type { Geometry } from "../types.js";
import type { MeshInput } from "../types.js";
import type { MeshConfig } from "../types.js";
import type { BoundaryCondition } from "../types.js";
import type { ArrayBoundaryCondition } from "../types.js";
import type { SolverMethod } from "../types.js";
import type { SolveOptions } from "../types.js";
import type { WorkerSolveResult } from "../types.js";
import type { ModelInfo } from "../types.js";
import type { FEAScriptWorkerOptions } from "../types.js";
