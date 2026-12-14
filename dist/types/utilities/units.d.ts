/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2026 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

/**
 * Function to write the exponents of a dimension in SI base units, e.g. "kg*m*s^-3*K^-1", for the messages
 * @param {number[]} dimension - The exponents of length, mass, time, temperature and angle
 * @returns {string} The dimension in SI base units, or "1" for a dimensionless unit
 */
export function describeDimension(dimension: number[]): string;
/**
 * Function to read a unit as text
 * @param {string} text - The unit, e.g. "mm", "kN*m", "W/(m*K)", "W/(m² K)" or "C"
 * @param {string} [label] - What the unit is for, e.g. "unit of thermalConductivity", for the messages
 * @returns {{ factor: number, offset: number, dimension: number[] }} The value in SI is factor * value + offset.
 *  The offset is not 0 only for a Celsius or Fahrenheit temperature given alone; the dimension holds the exponents
 *  of length, mass, time, temperature and angle
 * @throws {FEAScriptError} INVALID_INPUT for a unit that is not valid, naming the position in the text
 */
export function parseUnit(text: string, label?: string): {
    factor: number;
    offset: number;
    dimension: number[];
};
/**
 * Function to read the units of a model, one unit for each physical quantity, and check each against the
 * dimension of its quantity
 * @param {object} units - The units by quantity, e.g. { length: "mm", temperature: "C" }
 * @returns {Record<string, { unit: string, factor: number, offset: number }>} For each quantity named, its unit
 *  and how to convert it: SI value = factor * value + offset. The offset is not 0 only for a temperature in
 *  Celsius or Fahrenheit
 * @throws {FEAScriptError} INVALID_INPUT, listing each problem (an unknown quantity, a unit that is not valid or
 *  has the wrong dimension)
 */
export function readUnits(units: object): Record<string, {
    unit: string;
    factor: number;
    offset: number;
}>;
export namespace quantityUnits {
    let length: string;
    let temperature: string;
    let thermalConductivity: string;
    let heatTransferCoefficient: string;
    let heatSource: string;
    let velocity: string;
    let viscosity: string;
    let pressure: string;
    let bendingStiffness: string;
    let distributedLoad: string;
    let foundationStiffness: string;
    let force: string;
    let moment: string;
    let springStiffness: string;
    let angle: string;
}
