/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2027 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

// External imports
import * as Comlink from "../vendor/comlink.mjs";

// Internal imports
import { serializeFunctions } from "./functionSerialization.js";
import { getLogLevel, showLicenseNotice } from "../utilities/logging.js";
import { startModuleWorker, untilStarted } from "./workerStart.js";
import "./errorTransfer.js"; // Keeps the code of a FEAScriptError thrown in the worker

/**
 * @import { ModelName, ModelOptions, Geometry, MeshConfig, Mesh, MeshInput, SolverMethod, BoundaryCondition,
 *  ArrayBoundaryCondition, SolveOptions, WorkerSolveResult, ModelInfo, ModelConfig, Units, FEAScriptWorkerOptions }
 *  from "../types.js"
 */

const readyTimeout = 50000; // Milliseconds. A slow connection can take a while to load the worker bundle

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
  constructor(options = {}) {
    this.worker = null;
    this.feaWorker = null;
    this.isReady = false;
    this.workerUrl = options?.workerUrl ?? null;

    this.started = this._initWorker();
    this.started.catch(() => {}); // Each method waits for it and gets its error; the page is not told twice
  }

  /**
   * Function to initialize the web worker and wrap it using Comlink
   * @private
   * @throws Will throw an error if the worker fails to initialize
   */
  async _initWorker() {
    // Determine the worker file based on how this module was loaded:
    //   - Given as workerUrl: a bundler moved this module, so the page says where the worker file is.
    //   - Source mode (URL contains /src/workers/): use the pre-built bundle so that
    //     all bare-specifier deps (mathjs, @stdlib/*) are inlined; Firefox module
    //     workers do not inherit the page's import map so bare specifiers would fail.
    //   - Bundle mode (feascript.esm.js in dist/): the worker bundle is a sibling file.
    const base = import.meta.url;
    const workerFile = base.includes("/src/workers/")
      ? "../../dist/feascript-worker.esm.js"
      : "./feascript-worker.esm.js";
    const wrapperUrl = this.workerUrl
      ? new URL(String(this.workerUrl), globalThis.location?.href).href
      : new URL(workerFile, base).href;
    this.worker = startModuleWorker(wrapperUrl);
    const workerWrapper = Comlink.wrap(this.worker);

    // The worker logs at the level of the page when it starts, and starts its model without a word: the page
    // shows the license notice, once
    showLicenseNotice();
    try {
      this.feaWorker = await untilStarted(
        this.worker,
        new workerWrapper(getLogLevel()),
        wrapperUrl,
        this.workerUrl
          ? "Check that workerUrl is the URL of feascript-worker.esm.js."
          : "With a bundler such as Vite or webpack, give its URL as workerUrl: " +
              "https://docs.feascript.com/api/web-worker#bundlers",
      );
    } catch (error) {
      this.worker.terminate();
      throw error;
    }
    this.worker.addEventListener("error", (event) => {
      console.error("FEAScriptWorker: Worker error:", event);
    });

    this.isReady = true;
  }

  /**
   * Function to ensure that the worker is ready before performing any operations
   * @private
   * @returns {Promise<void>} Resolves as soon as the worker is ready
   * @throws Will throw an error if the worker fails to start, or is not ready within the timeout period
   */
  async _ensureReady() {
    if (this.isReady) return;

    let timer;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error("Timeout waiting for worker to be ready")), readyTimeout);
    });
    try {
      await Promise.race([this.started, timeout]);
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Function to set the model configuration in the worker
   * @param {ModelName} modelConfig - The model configuration to set
   * @param {ModelOptions} [options] - Optional additional configuration, as in FEAScriptModel.setModelConfig. The
   *  coefficient functions are sent to the worker as source code, so they must be self-contained (no outer variables)
   * @returns {Promise<boolean>} Resolves when the configuration is set
   */
  async setModelConfig(modelConfig, options = {}) {
    await this._ensureReady();
    return this.feaWorker.setModelConfig(modelConfig, serializeFunctions(options));
  }

  /**
   * Function to set the whole model in the worker from one config object, as FEAScriptModel.setConfig takes it.
   * A coefficient given as a function is sent as its source code, so it must be self-contained (no outer
   * variables); formulas as text have no such limit
   * @param {ModelConfig} config - The config object
   * @returns {Promise<boolean>} Resolves when the config is set
   */
  async setConfig(config) {
    await this._ensureReady();
    return this.feaWorker.setConfig(serializeFunctions(config));
  }

  /**
   * Function to set the units of the inputs and results in the worker, as FEAScriptModel.setUnits takes them
   * @param {Units | null} units - The units by quantity, or null to remove them
   * @returns {Promise<boolean>} Resolves when the units are set
   */
  async setUnits(units) {
    await this._ensureReady();
    return this.feaWorker.setUnits(units);
  }

  /**
   * Function to set the geometry in the worker
   * @param {Geometry} geometry - The geometry, as in FEAScriptModel.setGeometry
   * @returns {Promise<boolean>} Resolves when the geometry is set
   */
  async setGeometry(geometry) {
    await this._ensureReady();
    return this.feaWorker.setGeometry(geometry);
  }

  /**
   * Function to set the mesh in the worker directly (a mesh of importGmshMesh, generateTriangleMesh or
   * generateQuadrilateralMesh)
   * @param {MeshInput} mesh - The mesh, as in FEAScriptModel.setMesh
   * @returns {Promise<boolean>} Resolves when the mesh is set
   */
  async setMesh(mesh) {
    await this._ensureReady();
    return this.feaWorker.setMesh(mesh);
  }

  /**
   * Function to set how the geometry is meshed in the worker. A size function is sent as its source code, so
   * it must be self-contained (no outer variables)
   * @param {MeshConfig} meshConfig - The mesh configuration, as in FEAScriptModel.setMeshConfig
   * @returns {Promise<boolean>} Resolves when the configuration is set
   */
  async setMeshConfig(meshConfig) {
    await this._ensureReady();
    return this.feaWorker.setMeshConfig(serializeFunctions(meshConfig));
  }

  /**
   * Function to add a boundary condition to the worker
   * @param {string | number} boundaryKey - The boundary name (for the Euler-Bernoulli beam, the 1-based node
   *  number)
   * @param {BoundaryCondition | BoundaryCondition[] | ArrayBoundaryCondition | ArrayBoundaryCondition[]} condition - The condition object, as in FEAScriptModel.addBoundaryCondition, e.g.
   *  { type: "convection", h: 1, ambientTemperature: 20 }
   * @returns {Promise<boolean>} Resolves when the boundary condition is added
   */
  async addBoundaryCondition(boundaryKey, condition) {
    await this._ensureReady();
    return this.feaWorker.addBoundaryCondition(boundaryKey, condition);
  }

  /**
   * Function to set the solver method in the worker
   * @deprecated Use setModelConfig(model, { solver: { method } }); setSolverMethod will be removed in a future
   *  version
   * @param {SolverMethod} solverMethod - The solver method to set
   * @returns {Promise<boolean>} Resolves when the solver method is set
   */
  async setSolverMethod(solverMethod) {
    await this._ensureReady();
    return this.feaWorker.setSolverMethod(solverMethod);
  }

  /**
   * Function to request the worker to solve the problem. With `threads`, the worker solves with solveAsync, so the
   *  iterative solvers run on threads of their own, with the same result (see FEAScriptModel.solveAsync)
   * @param {SolveOptions & { threads?: "auto" | number }} [options] - Additional parameters for the solver, such as
   *  `maxIterations`, `tolerance` and `threads`
   * @returns {Promise<WorkerSolveResult>} Resolves with the solution result
   */
  async solve(options = {}) {
    await this._ensureReady();
    return this.feaWorker.solve(options);
  }

  /**
   * Function to retrieve model information from the worker
   * @returns {Promise<ModelInfo>} Resolves with the model information
   */
  async getModelInfo() {
    await this._ensureReady();
    return this.feaWorker.getModelInfo();
  }

  /**
   * Function to send a ping request to the worker to check its availability
   * @returns {Promise<boolean>} Resolves if the worker responds
   */
  async ping() {
    await this._ensureReady();
    return this.feaWorker.ping();
  }

  /**
   * Function to terminate the worker and clean up resources
   */
  terminate() {
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
      this.feaWorker = null;
      this.isReady = false;
    }
  }
}
