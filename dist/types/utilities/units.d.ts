/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2027 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

/**
 * Function to write the exponents of a dimension in SI base units, e.g. "kg*m*s^-3*K^-1", for the messages
 * @param {number[]} dimension - The exponents of length, mass, time, temperature and angle
 * @returns {string} The dimension in SI base units, or "1" for a dimensionless unit
 */
export function describeDimension(dimension: number[]): string;
/**
 * Function to read a unit as text, and with a quantity to check that the unit is one of that quantity. This is the
 * parser of setUnits, for apps that take a unit from their users (a form field, a value typed with its unit)
 * @param {string} text - The unit, e.g. "mm", "kN*m", "W/(m*K)", "W/(m² K)" or "C"
 * @param {{ quantity?: import("../types.js").Quantity }} [options] - The `quantity` the unit is for, e.g.
 *  "temperature"; a unit of another dimension is then refused
 * @returns {{ factor: number, offset: number, dimension: number[] }} The value in SI is factor * value + offset.
 *  The offset is not 0 only for a Celsius or Fahrenheit temperature given alone; the dimension holds the exponents
 *  of length, mass, time, temperature and angle
 * @throws {FEAScriptError} INVALID_INPUT for a unit that is not valid, naming the position in the text, for an
 *  unknown quantity, and for a unit of another dimension than the quantity
 */
export function parseUnit(text: string, options?: {
    quantity?: import("../types.js").Quantity;
}): {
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
/**
 * The physical quantities of a model and their SI units, the default of each quantity in setUnits
 */
export const quantityUnits: Readonly<{
    length: "m";
    temperature: "K";
    thermalConductivity: "W/(m*K)";
    heatTransferCoefficient: "W/(m^2*K)";
    heatSource: "W/m^3";
    velocity: "m/s";
    viscosity: "Pa*s";
    pressure: "Pa";
    bendingStiffness: "N*m^2";
    distributedLoad: "N/m";
    foundationStiffness: "N/m^2";
    force: "N";
    moment: "N*m";
    springStiffness: "N/m";
    angle: "rad";
}>;
