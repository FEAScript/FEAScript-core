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
import { FEAScriptModel } from "../FEAScript.js";
import { debugLog, logSystem } from "../utilities/logging.js";
import { deserializeFunctions } from "./functionSerialization.js";
import "./errorTransfer.js"; // Keeps the code of a FEAScriptError thrown in the worker

/**
 * Class to wrap the FEAScriptModel for use in a web worker context
 */
class workerWrapper {
  /**
   * Constructor to initialize the workerWrapper class.
   * Creates an instance of the FEAScriptModel.
   * @param {string} [level] - The log level of the page that starts the worker, as logSystem takes it
   * @throws Will throw an error if the FEAScriptModel fails to initialize.
   */
  constructor(level = "basic") {
    // Without a word: setting the level and starting the model would log it, and the page shows the license notice
    const log = console.log;
    console.log = () => {};
    try {
      logSystem(level);
      this.model = new FEAScriptModel();
    } finally {
      console.log = log;
    }
  }

  /**
   * Function to set the model configuration in the FEAScriptModel
   * @param {string} modelConfig - The model configuration to set
   * @param {object} [options] - Optional additional configuration, with the functions serialized by serializeFunctions
   * @returns {boolean} Returns true if the configuration is set successfully
   * @throws Will throw an error if the configuration fails to set
   */
  setModelConfig(modelConfig, options = {}) {
    try {
      this.model.setModelConfig(modelConfig, deserializeFunctions(options));
      return true;
    } catch (error) {
      debugLog(`FEA Worker: Error in setModelConfig: ${error?.message ?? error}`);
      throw error;
    }
  }

  /**
   * Function to set the units of the inputs and results
   * @param {object | null} units - The units by quantity, or null to remove them
   * @returns {boolean} Returns true if the units are set successfully
   * @throws Will throw an error if the units are not valid
   */
  setUnits(units) {
    try {
      this.model.setUnits(units);
      return true;
    } catch (error) {
      debugLog(`FEA Worker: Error in setUnits: ${error?.message ?? error}`);
      throw error;
    }
  }

  /**
   * Function to set the whole model from one config object
   * @param {object} config - The config object, with its functions replaced by their source code
   * @returns {boolean} Returns true if the config is set successfully
   * @throws Will throw an error if the config is not valid
   */
  setConfig(config) {
    try {
      this.model.setConfig(deserializeFunctions(config));
      return true;
    } catch (error) {
      debugLog(`FEA Worker: Error in setConfig: ${error?.message ?? error}`);
      throw error;
    }
  }

  /**
   * Function to set the mesh configuration in the FEAScriptModel
   * @param {object} meshConfig - The mesh configuration to set
   * @returns {boolean} Returns true if the configuration is set successfully
   * @throws Will throw an error if the configuration fails to set
   */
  setMeshConfig(meshConfig) {
    try {
      this.model.setMeshConfig(deserializeFunctions(meshConfig));
      return true;
    } catch (error) {
      debugLog(`FEA Worker: Error in setMeshConfig: ${error?.message ?? error}`);
      throw error;
    }
  }

  /**
   * Function to set the geometry of the FEAScriptModel
   * @param {object} geometry - The geometry, as in FEAScriptModel.setGeometry
   * @returns {boolean} Returns true if the geometry is set successfully
   */
  setGeometry(geometry) {
    try {
      this.model.setGeometry(geometry);
      return true;
    } catch (error) {
      debugLog(`FEA Worker: Error in setGeometry: ${error?.message ?? error}`);
      throw error;
    }
  }

  /**
   * Function to set the mesh of the FEAScriptModel directly
   * @param {object} mesh - The mesh object, as in FEAScriptModel.setMesh
   * @returns {boolean} Returns true if the mesh is set successfully
   */
  setMesh(mesh) {
    try {
      this.model.setMesh(mesh);
      return true;
    } catch (error) {
      debugLog(`FEA Worker: Error in setMesh: ${error?.message ?? error}`);
      throw error;
    }
  }

  /**
   * Function to add a boundary condition to the FEAScriptModel
   * @param {string} boundaryKey - The boundary name (for the Euler-Bernoulli beam, the 1-based node number)
   * @param {object|object[]} condition - The condition object, as in FEAScriptModel.addBoundaryCondition
   * @returns {boolean} Returns true if the boundary condition is added successfully
   * @throws Will throw an error if the boundary condition fails to add
   */
  addBoundaryCondition(boundaryKey, condition) {
    try {
      this.model.addBoundaryCondition(boundaryKey, condition);
      return true;
    } catch (error) {
      debugLog(`FEA Worker: Error in addBoundaryCondition: ${error?.message ?? error}`);
      throw error;
    }
  }

  /**
   * Function to set the solver method in the FEAScriptModel
   * @deprecated Use setModelConfig(model, { solver: { method } })
   * @param {string} solverMethod - The solver method to set
   * @returns {boolean} Returns true if the solver method is set successfully
   * @throws Will throw an error if the solver method fails to set
   */
  setSolverMethod(solverMethod) {
    try {
      this.model.setSolverMethod(solverMethod);
      return true;
    } catch (error) {
      debugLog(`FEA Worker: Error in setSolverMethod: ${error?.message ?? error}`);
      throw error;
    }
  }

  /**
   * Function to solve the problem using the FEAScriptModel: with solve(), or with solveAsync() when `threads` is
   * given, so that the iterative solvers run on threads of their own (see FEAScriptModel.solveAsync)
   * @param {object} [options] - Additional parameters for the solver, such as `maxIterations`, `tolerance` and
   *  `threads`
   * @returns {Promise<object>} Returns the result of the solve, with the solver configuration and the mesh dimension
   * @throws Will throw an error if the solve operation fails
   */
  async solve(options = {}) {
    try {
      const result =
        options?.threads !== undefined ? await this.model.solveAsync(options) : this.model.solve(options);

      return {
        ...result,
        solverConfig: this.model.solverConfig,
        meshDimension: this.model.getMeshDimension(),
      };
    } catch (error) {
      debugLog(`FEA Worker: Error in solve: ${error?.message ?? error}`);
      throw error;
    }
  }

  /**
   * Function to retrieve model information from the FEAScriptModel
   * @returns {object} Returns the model information, including solver configuration, mesh configuration, boundary conditions, and solver method
   * @throws Will throw an error if the model information fails to retrieve
   */
  getModelInfo() {
    try {
      return {
        solverConfig: this.model.solverConfig,
        geometry: this.model.geometry,
        // A size function cannot be sent back from the worker; the mesh it gave is sent instead
        meshConfig:
          typeof this.model.meshConfig?.size === "function"
            ? { ...this.model.meshConfig, size: "function" }
            : this.model.meshConfig,
        // The mesh: given with setMesh, or generated at the solve (null before a solve)
        mesh: this.model.mesh,
        meshDimension: this.model.getMeshDimension(),
        boundaryConditions: this.model.boundaryConditions,
        solverMethod: this.model.resolveSolverMethod(), // The method set, or the default of the model
      };
    } catch (error) {
      debugLog(`FEA Worker: Error in getModelInfo: ${error?.message ?? error}`);
      throw error;
    }
  }

  /**
   * Function to perform a simple ping to check if the worker is responsive
   * @returns {boolean} Returns true to indicate the worker is available
   */
  ping() {
    return true;
  }
}

Comlink.expose(workerWrapper);
