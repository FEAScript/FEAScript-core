/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2027 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

// Internal imports
import { FEAScriptError } from "../utilities/errors.js";

// Field plotted when none is requested, for models that return named fields. The deprecated names with the
// Script suffix are kept, for model information built outside FEAScriptModel (e.g. by FEAScript Studio)
const defaultFields = {
  creepingFlow: "velocityMagnitude",
  eulerBernoulliBeam: "w",
  structuralPlate: "displacementMagnitude",
  creepingFlowScript: "velocityMagnitude",
  eulerBernoulliBeamScript: "w",
};

// The fields of each model, in the order they are returned: what each holds and its physical quantity (none for
// the models without units). Every field has one value per mesh node
const modelFields = {
  heatConduction: { temperature: ["temperature", "temperature"] },
  generalFormPDE: { u: ["solution u", null] },
  frontPropagation: { u: ["arrival time of the front", null] },
  creepingFlow: {
    velocityMagnitude: ["velocity magnitude", "velocity"],
    u: ["x-velocity", "velocity"],
    v: ["y-velocity", "velocity"],
    p: ["pressure (solved at the corner nodes, averaged at the other nodes)", "pressure"],
  },
  eulerBernoulliBeam: { w: ["deflection", "length"], theta: ["rotation (dw/dx)", "angle"] },
  structuralPlate: {
    displacementMagnitude: ["displacement magnitude", "length"],
    u: ["x-displacement", "length"],
    v: ["y-displacement", "length"],
    sigmaX: ["normal stress along x (averaged at the nodes)", "stress"],
    sigmaY: ["normal stress along y (averaged at the nodes)", "stress"],
    sigmaXY: ["shear stress (averaged at the nodes)", "stress"],
  },
};

/**
 * Function to build the named fields of a solve result and their descriptions
 * @param {string} modelName - The model name, without the "Script" suffix
 * @param {Float64Array} solutionVector - The solution vector
 * @param {object | null} nodalFields - The nodal fields already split from the solution vector, for models with
 *  more than one unknown per node, or null for models with one unknown per node
 * @param {(quantity: string) => ({ unit: string, factor: number, offset: number } | null)} [unitOf] - The unit of
 *  a quantity and its conversion to SI, or null when the model has no units. The solution is in SI, and each
 *  field is converted to the unit of its quantity
 * @returns {object} An object containing:
 *  - fields: One Float64Array per field, each with one value per mesh node
 *  - fieldInfo: The location, unit and description of each field
 */
export function buildResultFields(modelName, solutionVector, nodalFields, unitOf = () => null) {
  const fields = {};
  const fieldInfo = {};
  for (const [name, [description, quantity]] of Object.entries(modelFields[modelName])) {
    // A model with one unknown per node gets a copy of the solution vector, so that changing one leaves the other
    const values = nodalFields ? nodalFields[name] : Float64Array.from(solutionVector);
    const unit = quantity ? unitOf(quantity) : null;
    fields[name] = convertFromSI(values, unit);
    fieldInfo[name] = { location: "nodes", unit: unit ? unit.unit : null, description };
  }
  return { fields, fieldInfo };
}

/**
 * Function to convert values from SI back to the user's unit: value = (SI value - offset) / factor
 * @param {Float64Array} values - The values in SI
 * @param {{ factor: number, offset: number } | null} unit - The unit and its conversion to SI, or null
 *  without units
 * @returns {Float64Array} The values in the unit, or the same array when there is nothing to convert
 */
export function convertFromSI(values, unit) {
  if (!unit || (unit.factor === 1 && unit.offset === 0)) return values;
  return Float64Array.from(values, (value) => (value - unit.offset) / unit.factor);
}

/**
 * Function to select the nodal values to plot from a solve result
 * @param {object} model - Object containing model properties
 * @param {object} result - Object containing the solution vector, mesh information and, for models with more than
 *  one unknown per node, the named `fields`
 * @param {string} [field] - The name of the field to plot (e.g. "u", "v", "p", "velocityMagnitude", "w", "theta");
 *  when omitted, the default field of the model is used
 * @returns {object} An object containing:
 *  - values: The nodal values to plot (one value per mesh node)
 *  - fieldName: The name of the plotted field, or null when the solution vector itself is plotted
 */
export function selectSolutionField(model, result, field) {
  if (!result.fields) {
    if (field) {
      throw new FEAScriptError(
        "INVALID_INPUT",
        `Field "${field}" was requested, but this ${model.solverConfig} result has no named fields. Leave out the field option to plot the solution.`,
      );
    }
    return { values: result.solutionVector, fieldName: null };
  }

  const defaultField = defaultFields[model.solverConfig] ?? Object.keys(result.fields)[0];
  if (field && !(field in result.fields)) {
    throw new FEAScriptError(
      "INVALID_INPUT",
      `Unknown field "${field}". Available fields: ${Object.keys(result.fields).join(", ")}.`,
    );
  }
  const fieldName = field || defaultField;
  return { values: result.fields[fieldName], fieldName };
}
