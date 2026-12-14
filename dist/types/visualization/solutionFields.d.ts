/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2026 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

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
export function buildResultFields(modelName: string, solutionVector: Float64Array, nodalFields: object | null, unitOf?: (quantity: string) => ({
    unit: string;
    factor: number;
    offset: number;
} | null)): object;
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
export function selectSolutionField(model: object, result: object, field?: string): object;
