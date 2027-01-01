/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2027 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

/**
 * Unit tests for units as text (parseUnit, readUnits)
 *
 * Covers:
 *  - The factors to SI of metric and US customary units, with and without SI prefixes
 *  - The forms of a unit (m^2, m², m2, *, ·, space, negative powers) give the same unit
 *  - Temperatures: Celsius and Fahrenheit alone convert with their offset, inside another unit as differences
 *  - The SI default of every quantity is SI (factor 1, no offset) and has the dimension of its quantity
 *  - The dimension check accepts the units of each quantity and rejects the others, with the expected unit
 *  - A unit that is not valid, or ambiguous after "/", throws INVALID_INPUT naming the position in the text
 *  - readUnits lists every problem at once, and refuses names of JavaScript objects as quantities and units
 *  - The public parseUnit (#237): exported with quantityUnits, and with a quantity it checks the dimension with the
 *    message of setUnits
 *
 * Run: node tests/unit/units.test.js (or npm test)
 */

import { parseUnit, readUnits, quantityUnits } from "../../src/utilities/units.js";
import { FEAScriptError } from "../../src/utilities/errors.js";
import * as feascript from "../../src/index.js";
import { basicLog, errorLog } from "../../src/utilities/logging.js";

basicLog("");
basicLog("================================");
basicLog("Unit tests: units");

let passed = 0;
let failed = 0;

function assert(condition, message) {
  if (!condition) {
    errorLog(`FAIL: ${message}`);
    failed++;
  } else {
    basicLog(`PASS: ${message}`);
    passed++;
  }
}

const close = (a, b) => Math.abs(a - b) <= 1e-12 * Math.max(1, Math.abs(b));
const sameDimension = (a, b) => a.every((exponent, i) => exponent === b[i]);
const errorOf = (action) => {
  try {
    action();
    return null;
  } catch (error) {
    return error;
  }
};

// Factors to SI, against values from their definitions (NIST SP 811, appendix B)
const factors = [
  ["mm", 1e-3],
  ["km^2", 1e6],
  ["cm^3", 1e-6],
  ["mL", 1e-6],
  ["kg", 1],
  ["t", 1000],
  ["Mg", 1000],
  ["kN*m", 1000],
  ["N*mm^2", 1e-6],
  ["MPa", 1e6],
  ["GPa", 1e9],
  ["bar", 1e5],
  ["mbar", 100],
  ["atm", 101325],
  ["cP", 1e-3],
  ["mPa*s", 1e-3],
  ["h", 3600],
  ["min", 60],
  ["km/h", 1 / 3.6],
  ["deg", Math.PI / 180],
  ["mrad", 1e-3],
  ["in", 0.0254],
  ["ft", 0.3048],
  ["lb", 0.45359237],
  ["lbf", 0.45359237 * 9.80665],
  ["kip", 1000 * 0.45359237 * 9.80665],
  ["psi", (0.45359237 * 9.80665) / 0.0254 ** 2],
  ["ksi", (1000 * 0.45359237 * 9.80665) / 0.0254 ** 2],
  ["lbf/in^2", (0.45359237 * 9.80665) / 0.0254 ** 2],
  ["kW", 1000],
  ["µm", 1e-6],
  ["um", 1e-6],
  ["dam", 10],
  ["hPa", 100],
];
for (const [text, expected] of factors) {
  const { factor, offset } = parseUnit(text);
  assert(close(factor, expected) && offset === 0, `"${text}" is ${expected} in SI (got ${factor})`);
}

// The forms of a unit
const forms = [
  ["m^2", "m²", "m2", "m*m", "m m", "m·m"],
  ["W/(m*K)", "W/(m·K)", "W/(m K)", "W*m^-1*K^-1", "W m⁻¹ K⁻¹", "(W/m)*K^-1"],
  ["W/(m^2*K)", "W/(m² K)", "W/(m2*K)", "W/(m2 K)", "W*m^-2*K^-1"],
  ["1/s", "s^-1", "s⁻¹"],
  ["N*m", "J"],
  ["kg*m/s^2", "N"],
];
for (const group of forms) {
  const [first, ...others] = group.map((text) => parseUnit(text));
  assert(
    others.every(
      (unit) => close(unit.factor, first.factor) && sameDimension(unit.dimension, first.dimension),
    ),
    `${group.join(", ")} are the same unit`,
  );
}

// Temperatures
{
  const toKelvin = (text, value) => {
    const { factor, offset } = parseUnit(text);
    return factor * value + offset;
  };
  assert(close(toKelvin("C", 0), 273.15) && close(toKelvin("C", 100), 373.15), "0 °C and 100 °C in kelvin");
  assert(close(toKelvin("F", 32), 273.15) && close(toKelvin("F", 212), 373.15), "32 °F and 212 °F in kelvin");
  assert(close(toKelvin("F", -40), toKelvin("C", -40)), "-40 °F is -40 °C");
  assert(close(toKelvin("K", 300), 300), "a temperature in kelvin is unchanged");
  assert(
    ["C", "degC", "°C"].every((text) => close(toKelvin(text, 25), 298.15)) &&
      ["F", "degF", "°F"].every((text) => close(toKelvin(text, 77), 298.15)),
    "C, degC and °C, and F, degF and °F, are the same units",
  );
  const perCelsius = parseUnit("W/(m*C)");
  const perFahrenheit = parseUnit("W/(m*F)");
  assert(
    perCelsius.factor === 1 && perCelsius.offset === 0 && close(perFahrenheit.factor, 1.8),
    "inside another unit, C and F are temperature differences (factors 1 and 9/5, no offset)",
  );
  assert(
    parseUnit("C^2").offset === 0 && parseUnit("(C)").offset === 273.15,
    "only a temperature alone has an offset",
  );
  assert(
    sameDimension(parseUnit("C").dimension, parseUnit("K").dimension) &&
      sameDimension(parseUnit("F").dimension, parseUnit("K").dimension),
    "C and F are temperatures, never coulomb or farad",
  );
}

// The SI default of every quantity
assert(
  Object.entries(quantityUnits).every(([, unit]) => {
    const { factor, offset } = parseUnit(unit);
    return factor === 1 && offset === 0;
  }),
  `the SI default of every quantity has factor 1 and no offset (${
    Object.keys(quantityUnits).length
  } quantities)`,
);
assert(
  Object.keys(readUnits(quantityUnits)).length === Object.keys(quantityUnits).length,
  "readUnits accepts the SI default of every quantity",
);

// The dimension check: the units engineers use for each quantity, and units of another quantity
const accepted = {
  length: ["mm", "in", "ft", "km"],
  temperature: ["C", "°F", "K", "mK"],
  thermalConductivity: ["W/(m*C)", "W/(m*F)", "mW/(mm*K)"],
  heatTransferCoefficient: ["W/(m^2*K)", "W/(m² C)", "kW/(m2*K)"],
  heatSource: ["kW/m^3", "W/mm^3", "MW/m3"],
  velocity: ["mm/s", "km/h", "ft/min", "m*s^-1"],
  viscosity: ["mPa*s", "cP", "P", "N*s/m^2"],
  pressure: ["kPa", "MPa", "bar", "psi", "N/mm^2"],
  bendingStiffness: ["kN*m^2", "N*mm^2", "MPa*mm^4", "lbf*in^2"],
  distributedLoad: ["kN/m", "N/mm", "lbf/ft"],
  foundationStiffness: ["kN/m^2", "N/mm^2", "MPa"],
  force: ["kN", "lbf", "kip", "kg*m/s^2"],
  moment: ["kN*m", "N*mm", "lbf*ft", "kip*in"],
  springStiffness: ["kN/m", "N/mm", "lbf/in"],
  angle: ["deg", "mrad"],
  youngsModulus: ["GPa", "N/mm^2", "psi", "ksi"],
  stress: ["MPa", "N/mm^2", "psi", "ksi"],
};
assert(
  Object.entries(accepted).every(([quantity, units]) =>
    units.every((unit) => readUnits({ [quantity]: unit })[quantity].unit === unit),
  ),
  "the check accepts the common units of every quantity",
);
const rejected = [
  ["length", "kg"],
  ["length", "rad"],
  ["temperature", "W"],
  ["thermalConductivity", "W/m2"],
  ["thermalConductivity", "W/(m^2*K)"],
  ["heatTransferCoefficient", "W/(m*K)"],
  ["viscosity", "Pa"],
  ["pressure", "N"],
  ["force", "N*m"],
  ["moment", "N"],
  ["angle", "mm"],
  ["velocity", "m/s^2"],
];
for (const [quantity, unit] of rejected) {
  const error = errorOf(() => readUnits({ [quantity]: unit }));
  assert(
    error instanceof FEAScriptError &&
      error.code === "INVALID_INPUT" &&
      error.message.startsWith(`The unit of ${quantity} "${unit}" has the wrong dimension: it is `) &&
      error.message.includes(`, expected ${quantityUnits[quantity]}`) &&
      error.message.endsWith("."),
    `${quantity} refuses "${unit}" (${error?.message})`,
  );
}
assert(
  errorOf(() => readUnits({ thermalConductivity: "W/m2" }))?.message ===
    'The unit of thermalConductivity "W/m2" has the wrong dimension: it is kg*s^-3, expected W/(m*K) (kg*m*s^-3*K^-1).',
  "a wrong dimension names the unit given, its dimension and the expected unit",
);

// Units that are not valid
const invalid = [
  ["", "it is empty"],
  ["   ", "it is empty"],
  [
    "W/m K",
    'a space after "/" is ambiguous; group what follows the "/" in parentheses, e.g. W/(m*K) at position 5',
  ],
  [
    "W/m/K",
    '"/" after "/" is ambiguous; group what follows the "/" in parentheses, e.g. W/(m*K) at position 4',
  ],
  [
    "W/m*K",
    '"*" after "/" is ambiguous; group what follows the "/" in parentheses, e.g. W/(m*K) at position 4',
  ],
  ["(m", '")" is expected at position 3'],
  ["m)", '")" is not expected here at position 2'],
  ["m^", 'an integer is expected after "^" at position 3'],
  ["m^x", 'an integer is expected after "^" at position 3'],
  ["m2^2", "the unit has two powers at position 3"],
  ["1000 m", '"1000" is not a unit; the only number in a unit is 1, as in 1/s at position 1'],
  ["m $", '"$" is not allowed at position 3'],
  ["*m", '"*" is not expected here at position 1'],
  ["m*", "it ends too early at position 3"],
];
for (const [text, expected] of invalid) {
  const error = errorOf(() => parseUnit(text, { quantity: "length" }));
  assert(
    error instanceof FEAScriptError &&
      error.code === "INVALID_INPUT" &&
      error.message === `The unit of length "${text}" is not valid: ${expected}.`,
    `"${text}" throws INVALID_INPUT: ${expected} (got ${error?.message})`,
  );
}
{
  const error = errorOf(() => parseUnit("Ns"));
  assert(
    error?.code === "INVALID_INPUT" &&
      error.message.includes('"Ns" is not a known unit at position 1. Units: m, g, s, K, rad, N, Pa') &&
      error.message.includes("with SI prefixes"),
    "an unknown unit gives its position, then lists the known units",
  );
  // A unit in the wrong case gets the units it could be, the fewest letters changed first
  for (const [text, expected] of [
    ["MM", 'at position 1. Did you mean "Mm" or "mm"? Units:'],
    ["KN", 'Did you mean "kN"?'],
    ["MPA", 'Did you mean "MPa" or "mPa"?'],
    ["W/(M*k)", '"M" is not a known unit at position 4. Did you mean "m"?'],
  ]) {
    const message = errorOf(() => parseUnit(text))?.message ?? "";
    assert(message.includes(expected), `"${text}" says ${expected} (got ${message.slice(0, 140)})`);
  }
  assert(
    ["xyz", "Ns", "Nm"].every((text) => !errorOf(() => parseUnit(text)).message.includes("Did you mean")),
    'an unknown name, or one in mixed case such as "Ns" (N*s), gets no suggestion',
  );
  // "." and "⋅" multiply, as "N.m" is often written; a unit has no decimal numbers
  for (const text of ["N.m", "N⋅m", "kN.m^2", "W/(m.K)"]) {
    const parsed = errorOf(() => parseUnit(text)) ?? parseUnit(text);
    const same = parseUnit(text.replace(/[.⋅]/g, "*"));
    assert(
      !(parsed instanceof Error) &&
        parsed.factor === same.factor &&
        parsed.dimension.join() === same.dimension.join(),
      `"${text}" is the same unit as with "*"`,
    );
  }
  // A unit that is not text says what it got, once
  const nullUnit = errorOf(() => readUnits({ length: null }))?.details?.[0];
  assert(
    nullUnit === 'The unit of length must be text, e.g. "m"; got null.',
    `a null unit says "got null" (got ${nullUnit})`,
  );
  const numberUnit = errorOf(() => readUnits({ length: 5 }))?.details?.[0];
  assert(numberUnit?.endsWith("got 5."), `a number unit says "got 5" (got ${numberUnit})`);
  const prefixed = ["kmin", "mdeg", "kC", "kF", "kpsi", "mft"].filter(
    (text) => errorOf(() => parseUnit(text)) === null,
  );
  assert(
    prefixed.length === 0,
    `prefixes apply only to SI units and bar, L and P (accepted: ${prefixed.join(", ")})`,
  );
}

// readUnits: every problem at once, and names of JavaScript objects
{
  const error = errorOf(() =>
    readUnits({ length: "mm", k: "W/(m*K)", force: 3, pressure: "N", temperature: "W/m K" }),
  );
  assert(
    error?.code === "INVALID_INPUT" &&
      error.details.length === 4 &&
      error.details[0].startsWith("Unknown quantity k. Quantities: length, temperature,") &&
      error.details[1] === 'The unit of force must be text, e.g. "N"; got 3.' &&
      error.details[2].startsWith('The unit of pressure "N" has the wrong dimension') &&
      error.details[3].startsWith('The unit of temperature "W/m K" is not valid'),
    `readUnits lists every problem at once (got ${error?.details?.join(" | ")})`,
  );
  assert(
    errorOf(() => readUnits("mm"))?.message ===
      'Units must be an object of units by quantity, e.g. { length: "mm", temperature: "C" }; got "mm".',
    "units that are not an object throw INVALID_INPUT",
  );
  const names = ["constructor", "toString", "hasOwnProperty", "valueOf"];
  assert(
    names.every((name) => errorOf(() => readUnits({ [name]: "m" }))?.code === "INVALID_INPUT") &&
      names.every((name) => errorOf(() => parseUnit(name))?.code === "INVALID_INPUT"),
    `names of JavaScript objects are neither quantities nor units (${names.join(", ")})`,
  );
  const { temperature, thermalConductivity } = readUnits({
    temperature: "F",
    thermalConductivity: "W/(m*F)",
  });
  assert(
    close(temperature.offset, (459.67 * 5) / 9) && thermalConductivity.offset === 0,
    "only the temperature quantity keeps an offset",
  );
}

// The public parser (#237)
{
  assert(
    feascript.parseUnit === parseUnit && feascript.quantityUnits === quantityUnits,
    "parseUnit and quantityUnits are exported from the package",
  );
  assert(Object.isFrozen(quantityUnits), "quantityUnits cannot be changed by an app");
  const millimeter = parseUnit("mm", { quantity: "length" });
  assert(
    close(millimeter.factor, 1e-3) && millimeter.offset === 0,
    "a unit of its quantity is read as without one",
  );
  const celsius = parseUnit("degC", { quantity: "temperature" });
  assert(close(celsius.factor * 20 + celsius.offset, 293.15), "20 degC is 293.15 K, with the offset");
  const wrong = errorOf(() => parseUnit("mm", { quantity: "temperature" }));
  assert(
    wrong?.code === "INVALID_INPUT" &&
      wrong.message === 'The unit of temperature "mm" has the wrong dimension: it is m, expected K.',
    `a unit of another dimension is refused as setUnits refuses it (got ${wrong?.message})`,
  );
  const sameMessage = errorOf(() => readUnits({ temperature: "mm" }))?.details?.[0];
  assert(sameMessage === wrong?.message, "parseUnit and setUnits give the same message");
  const unknown = errorOf(() => parseUnit("m", { quantity: "speed" }));
  assert(
    unknown?.code === "INVALID_INPUT" &&
      unknown.message.startsWith("Unknown quantity speed. Quantities: length,"),
    "an unknown quantity is refused, with the list of quantities",
  );
  assert(
    errorOf(() => parseUnit("m", { quantity: "toString" }))?.code === "INVALID_INPUT",
    "the name of a JavaScript object is not a quantity",
  );
  const invalid = errorOf(() => parseUnit("W/m K", { quantity: "thermalConductivity" }));
  assert(
    invalid?.message.startsWith('The unit of thermalConductivity "W/m K" is not valid:'),
    "a unit that is not valid names its quantity",
  );
}

basicLog(`Unit parser tests: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
