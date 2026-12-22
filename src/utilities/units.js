/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2026 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

// Internal imports
import { FEAScriptError } from "./errors.js";

// Units as text, such as "mm", "kN*m" or "W/(m*K)". A unit is reduced to a factor to SI and the exponents of its
// dimension, so it can be checked against the quantity it is given for and converted. The parser is our own, like
// the one of formulas: the core takes only the LU solver from math.js, and the lite build has no math.js at all.
// The grammar:
//
//   unit    = product
//   product = power { ("*" | "·" | " " | "/") power }     (nothing may follow a "/" without parentheses)
//   power   = atom [ "^" integer | superscript ] | symbol digits    (m^2, m², m2)
//   atom    = symbol | "1" | "(" product ")"
//
// After a "/", a further "*", "/" or space at the same level is refused, as the SI Brochure asks (BIPM, 9th ed.,
// 2019, chapter 5): "W/m K" could mean W/(m*K) or (W/m)*K, which differ by a factor of K^2. Write W/(m*K).

// The base dimensions, in the order of the exponents: length, mass, time, temperature and plane angle. SI counts
// the angle as dimensionless; a dimension of its own lets the check refuse a length given for an angle
const baseSymbols = ["m", "kg", "s", "K", "rad"];

// The units: [factor to SI, exponents of the base dimensions, whether SI prefixes apply]. C and F are Celsius and
// Fahrenheit (FEAScript has no electrical quantities, so they are never coulomb and farad)
const L = [1, 0, 0, 0, 0];
const M = [0, 1, 0, 0, 0];
const T = [0, 0, 1, 0, 0];
const TEMPERATURE = [0, 0, 0, 1, 0];
const ANGLE = [0, 0, 0, 0, 1];
const FORCE = [1, 1, -2, 0, 0];
const PRESSURE = [-1, 1, -2, 0, 0];
const unitTable = {
  m: [1, L, true],
  g: [1e-3, M, true],
  s: [1, T, true],
  K: [1, TEMPERATURE, true],
  rad: [1, ANGLE, true],
  N: [1, FORCE, true],
  Pa: [1, PRESSURE, true],
  J: [1, [2, 1, -2, 0, 0], true],
  W: [1, [2, 1, -3, 0, 0], true],
  L: [1e-3, [3, 0, 0, 0, 0], true],
  bar: [1e5, PRESSURE, true],
  P: [0.1, [-1, 1, -1, 0, 0], true], // Poise, a unit of viscosity (cP is the viscosity of water)
  min: [60, T, false],
  h: [3600, T, false],
  t: [1000, M, false],
  deg: [Math.PI / 180, ANGLE, false],
  C: [1, TEMPERATURE, false],
  degC: [1, TEMPERATURE, false],
  "°C": [1, TEMPERATURE, false],
  F: [5 / 9, TEMPERATURE, false],
  degF: [5 / 9, TEMPERATURE, false],
  "°F": [5 / 9, TEMPERATURE, false],
  in: [0.0254, L, false],
  ft: [0.3048, L, false],
  lb: [0.45359237, M, false],
  lbf: [4.4482216152605, FORCE, false],
  kip: [4448.2216152605, FORCE, false],
  psi: [6894.757293168361, PRESSURE, false],
  ksi: [6894757.293168361, PRESSURE, false],
  atm: [101325, PRESSURE, false],
};

// The offset of a temperature given alone, to kelvin: T[K] = factor * T + offset. Inside another unit, such as
// W/(m*C), a temperature is a difference and has no offset
const temperatureOffsets = {
  C: 273.15,
  degC: 273.15,
  "°C": 273.15,
  F: (459.67 * 5) / 9,
  degF: (459.67 * 5) / 9,
  "°F": (459.67 * 5) / 9,
};

// SI prefixes, the two-letter "da" first so that it is not read as d
const prefixes = [
  ["da", 1e1],
  ["Y", 1e24],
  ["Z", 1e21],
  ["E", 1e18],
  ["P", 1e15],
  ["T", 1e12],
  ["G", 1e9],
  ["M", 1e6],
  ["k", 1e3],
  ["h", 1e2],
  ["d", 1e-1],
  ["c", 1e-2],
  ["m", 1e-3],
  ["u", 1e-6],
  ["µ", 1e-6],
  ["μ", 1e-6],
  ["n", 1e-9],
  ["p", 1e-12],
  ["f", 1e-15],
  ["a", 1e-18],
];

/**
 * The physical quantities of a model and their SI units, the default of each quantity in setUnits
 */
export const quantityUnits = Object.freeze({
  length: "m",
  temperature: "K",
  thermalConductivity: "W/(m*K)",
  heatTransferCoefficient: "W/(m^2*K)",
  heatSource: "W/m^3",
  velocity: "m/s",
  viscosity: "Pa*s",
  pressure: "Pa",
  bendingStiffness: "N*m^2",
  distributedLoad: "N/m",
  foundationStiffness: "N/m^2",
  force: "N",
  moment: "N*m",
  springStiffness: "N/m",
  angle: "rad",
});

const superscripts = { "⁰": 0, "¹": 1, "²": 2, "³": 3, "⁴": 4, "⁵": 5, "⁶": 6, "⁷": 7, "⁸": 8, "⁹": 9 };
const tokenPattern = /\s*([A-Za-z°µμ]+)(\d*)|\s*(⁻?[⁰¹²³⁴⁵⁶⁷⁸⁹]+)|\s*(\d+)|\s*([*·⋅./^()+-])/y;

/**
 * Function to write the exponents of a dimension in SI base units, e.g. "kg*m*s^-3*K^-1", for the messages
 * @param {number[]} dimension - The exponents of length, mass, time, temperature and angle
 * @returns {string} The dimension in SI base units, or "1" for a dimensionless unit
 */
export function describeDimension(dimension) {
  const order = [1, 0, 2, 3, 4]; // kg*m*s, the usual order
  const parts = order
    .filter((index) => dimension[index] !== 0)
    .map((index) =>
      dimension[index] === 1 ? baseSymbols[index] : `${baseSymbols[index]}^${dimension[index]}`,
    );
  return parts.length ? parts.join("*") : "1";
}

/**
 * Function to find a unit symbol, with or without an SI prefix
 * @param {string} name - The symbol, e.g. "mm" or "kPa"
 * @returns {{ factor: number, dimension: number[] } | null} The factor to SI and the dimension, or null
 */
function lookUpSymbol(name) {
  if (Object.hasOwn(unitTable, name)) {
    const [factor, dimension] = unitTable[name];
    return { factor, dimension };
  }
  for (const [prefix, scale] of prefixes) {
    const rest = name.slice(prefix.length);
    if (name.startsWith(prefix) && Object.hasOwn(unitTable, rest) && unitTable[rest][2]) {
      return { factor: scale * unitTable[rest][0], dimension: unitTable[rest][1] };
    }
  }
  return null;
}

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
export function parseUnit(text, options = {}) {
  const quantity = options?.quantity;
  if (quantity === undefined) return parseUnitText(text, "unit");
  if (typeof quantity !== "string" || !Object.hasOwn(quantityUnits, quantity)) {
    throw new FEAScriptError(
      "INVALID_INPUT",
      `Unknown quantity ${String(quantity)}. Quantities: ${Object.keys(quantityUnits).join(", ")}.`,
    );
  }
  const parsed = parseUnitText(text, `unit of ${quantity}`);
  const siUnit = quantityUnits[quantity];
  const expected = parseUnitText(siUnit, "unit").dimension;
  if (parsed.dimension.some((exponent, i) => exponent !== expected[i])) {
    // The dimension of the expected unit only when it says more than the unit itself: "expected K", not "K (K)"
    const dimension = describeDimension(expected);
    throw new FEAScriptError(
      "INVALID_INPUT",
      `The unit of ${quantity} "${text}" has the wrong dimension: it is ${describeDimension(
        parsed.dimension,
      )}, expected ${siUnit}${dimension === siUnit ? "" : ` (${dimension})`}.`,
    );
  }
  return parsed;
}

/**
 * Function to read a unit as text, see parseUnit
 * @param {string} text - The unit
 * @param {string} label - What the unit is for, e.g. "unit of thermalConductivity", for the messages
 * @returns {{ factor: number, offset: number, dimension: number[] }} The factor and offset to SI, and the dimension
 * @private
 */
function parseUnitText(text, label) {
  const fail = (message, position, more = "") => {
    const where = position === undefined ? "" : ` at position ${position}`;
    throw new FEAScriptError(
      "INVALID_INPUT",
      `The ${label} "${text}" is not valid: ${message}${where}.${more}`,
    );
  };
  if (typeof text !== "string") fail(`a unit must be text, got ${typeof text}`);

  // Tokens, each with its position (from 1) and whether a space comes before it
  const tokens = [];
  tokenPattern.lastIndex = 0;
  while (tokenPattern.lastIndex < text.length) {
    if (/^\s*$/.test(text.slice(tokenPattern.lastIndex))) break;
    const start = tokenPattern.lastIndex;
    const match = tokenPattern.exec(text);
    if (!match) {
      const offset = start + (text.slice(start).length - text.slice(start).trimStart().length);
      fail(`"${text[offset]}" is not allowed`, offset + 1);
    }
    const value = match[1] ?? match[3] ?? match[4] ?? match[5];
    const position = start + match[0].indexOf(value) + 1;
    const kind = match[1] ? "symbol" : match[3] ? "superscript" : match[4] ? "number" : value;
    tokens.push({ kind, value, position, digits: match[2] || "" });
  }
  if (!tokens.length) fail("it is empty");
  const endPosition = text.trimEnd().length + 1;
  let index = 0;
  const peek = () => tokens[index];
  const next = () => tokens[index++];

  const combine = (a, b, sign) => ({
    factor: sign > 0 ? a.factor * b.factor : a.factor / b.factor,
    dimension: a.dimension.map((exponent, i) => exponent + sign * b.dimension[i]),
    alone: null,
  });
  const raise = (value, exponent) => ({
    factor: value.factor ** exponent,
    dimension: value.dimension.map((e) => e * exponent),
    alone: exponent === 1 ? value.alone : null,
  });

  const startsAtom = (token) =>
    token !== undefined && (token.kind === "symbol" || token.kind === "number" || token.kind === "(");

  const product = () => {
    let value = power();
    let afterDivision = false;
    for (;;) {
      const token = peek();
      let sign;
      // "N.m" and "N⋅m" as often written for N*m; a unit has no decimal numbers, so a "." always multiplies
      if (["*", "·", "⋅", "."].includes(token?.kind)) sign = 1;
      else if (token?.kind === "/") sign = -1;
      else if (startsAtom(token)) sign = 0; // A space between two units multiplies them
      else break;
      if (afterDivision) {
        const operator = sign === 0 ? "a space" : `"${token.value}"`;
        fail(
          `${operator} after "/" is ambiguous; group what follows the "/" in parentheses, e.g. W/(m*K)`,
          token.position,
        );
      }
      if (sign !== 0) next();
      if (sign === -1) afterDivision = true;
      value = combine(value, power(), sign === 0 ? 1 : sign);
    }
    return value;
  };

  const exponentAfter = () => {
    const token = peek();
    if (token?.kind === "^") {
      next();
      let sign = 1;
      if (peek()?.kind === "-" || peek()?.kind === "+") sign = next().kind === "-" ? -1 : 1;
      const digits = next();
      if (digits?.kind !== "number")
        fail('an integer is expected after "^"', digits?.position ?? endPosition);
      return sign * Number(digits.value);
    }
    if (token?.kind === "superscript") {
      next();
      const negative = token.value.startsWith("⁻");
      const exponent = Number([...token.value.replace("⁻", "")].map((c) => superscripts[c]).join(""));
      return negative ? -exponent : exponent;
    }
    return 1;
  };

  const power = () => {
    const token = peek();
    if (token === undefined) fail("it ends too early", endPosition);
    if (token.kind === "symbol" && token.digits) {
      // m2 for m^2, as often written in W/(m2*K)
      next();
      const value = symbol(token);
      if (peek()?.kind === "^" || peek()?.kind === "superscript")
        fail("the unit has two powers", peek().position);
      return raise(value, Number(token.digits));
    }
    const value = atom();
    return raise(value, exponentAfter());
  };

  const symbol = (token) => {
    const found = lookUpSymbol(token.value);
    if (!found) {
      // The same letters in another case, e.g. "mm" for "MM" or "kN" for "KN": every case of a short name
      const name = token.value;
      const cases = (letters) =>
        letters.length === 0
          ? [""]
          : cases(letters.slice(1)).flatMap((rest) => [
              letters[0].toLowerCase() + rest,
              letters[0].toUpperCase() + rest,
            ]);
      // All the units it could be, the fewest letters changed first: "MPa" or "mPa" for "MPA". Only for a name in
      // one case: "Ns" is more likely N*s than ns
      const changes = (candidate) => [...candidate].filter((letter, i) => letter !== name[i]).length;
      const suggestions =
        name.length <= 5 && (name === name.toUpperCase() || name === name.toLowerCase())
          ? cases(name)
              .filter((candidate) => candidate !== name && lookUpSymbol(candidate))
              .sort((a, b) => changes(a) - changes(b))
              .map((candidate) => `"${candidate}"`)
          : [];
      fail(
        `"${name}" is not a known unit`,
        token.position,
        `${suggestions.length ? ` Did you mean ${suggestions.join(" or ")}?` : ""} Units: ${Object.keys(
          unitTable,
        ).join(", ")}, with SI prefixes (k, M, m, u, ...) on ${Object.keys(unitTable)
          .filter((key) => unitTable[key][2])
          .join(", ")}.`,
      );
    }
    const alone = Object.hasOwn(temperatureOffsets, token.value) || token.value === "K" ? token.value : null;
    return { ...found, alone };
  };

  const atom = () => {
    const token = next();
    if (token === undefined) fail("it ends too early", endPosition);
    if (token.kind === "(") {
      const value = product();
      const closing = next();
      if (closing?.kind !== ")") fail('")" is expected', closing?.position ?? endPosition);
      return value;
    }
    if (token.kind === "number") {
      if (token.value !== "1")
        fail(`"${token.value}" is not a unit; the only number in a unit is 1, as in 1/s`, token.position);
      return { factor: 1, dimension: [0, 0, 0, 0, 0], alone: null };
    }
    if (token.kind === "symbol") return symbol(token);
    fail(`"${token.value}" is not expected here`, token.position);
  };

  const value = product();
  if (index < tokens.length) fail(`"${peek().value}" is not expected here`, peek().position);

  const offset = value.alone !== null ? temperatureOffsets[value.alone] ?? 0 : 0;
  return { factor: value.factor, offset, dimension: value.dimension };
}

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
export function readUnits(units) {
  if (units === null || typeof units !== "object" || Array.isArray(units)) {
    throw new FEAScriptError(
      "INVALID_INPUT",
      `Units must be an object of units by quantity, e.g. { length: "mm", temperature: "C" }; got ${
        typeof units === "string" ? `"${units}"` : String(units)
      }.`,
    );
  }
  const problems = [];
  const conversions = {};
  for (const [quantity, unit] of Object.entries(units)) {
    if (!Object.hasOwn(quantityUnits, quantity)) {
      problems.push(`Unknown quantity ${quantity}. Quantities: ${Object.keys(quantityUnits).join(", ")}.`);
      continue;
    }
    const siUnit = quantityUnits[quantity];
    if (typeof unit !== "string") {
      problems.push(
        `The unit of ${quantity} must be text, e.g. "${siUnit}"; got ${
          unit === null || unit === undefined ? String(unit) : `${typeof unit} ${String(unit)}`
        }.`,
      );
      continue;
    }
    let parsed;
    try {
      parsed = parseUnit(unit, { quantity });
    } catch (error) {
      if (!(error instanceof FEAScriptError)) throw error;
      problems.push(error.message);
      continue;
    }
    // Only a temperature alone has an offset, and only the temperature quantity has that dimension
    conversions[quantity] = { unit, factor: parsed.factor, offset: parsed.offset };
  }
  FEAScriptError.throwIfAny("INVALID_INPUT", problems);
  return conversions;
}
