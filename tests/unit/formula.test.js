/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2027 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

/**
 * Unit tests for formulas as text (compileFormula)
 *
 * Covers:
 *  - Every formula gives the same values as the JavaScript it stands for, at random points
 *  - Operator precedence and associativity, comparisons (1 or 0) and if
 *  - Every function and constant of the grammar, and the forms of numbers
 *  - The order of the variables follows the list given
 *  - A formula that is not valid throws INVALID_INPUT naming the position in the text
 *  - Names of JavaScript objects (constructor, __proto__, process, ...) are refused, not looked up
 *  - The source builds no code (no eval or new Function), so formulas work under a strict Content Security Policy
 *
 * Run: node tests/unit/formula.test.js (or npm test)
 */

import { readFileSync } from "fs";
import { compileFormula } from "../../src/utilities/formula.js";
import { FEAScriptError } from "../../src/utilities/errors.js";
import { basicLog, errorLog } from "../../src/utilities/logging.js";

basicLog("");
basicLog("================================");
basicLog("Unit tests: formulas");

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

// The same value, or both NaN (e.g. sqrt of a negative number)
const same = (a, b) =>
  (Number.isNaN(a) && Number.isNaN(b)) || Math.abs(a - b) <= 1e-12 * Math.max(1, Math.abs(b));

// Random points with x and y in [-3, 3], the same every run
let seed = 1;
const random = () => {
  seed = (seed * 16807) % 2147483647;
  return (seed / 2147483647) * 6 - 3;
};
const points = Array.from({ length: 200 }, () => [random(), random()]);

// Formulas and the JavaScript they stand for
const equivalents = [
  ["1 + 0.1 * x", (x) => 1 + 0.1 * x],
  ["100 * exp(-y)", (x, y) => 100 * Math.exp(-y)],
  ["if(x < 2, 10, 1)", (x) => (x < 2 ? 10 : 1)],
  ["x^2 + y^2", (x, y) => x ** 2 + y ** 2],
  ["sqrt(x^2 + y^2)", (x, y) => Math.sqrt(x ** 2 + y ** 2)],
  ["-x^2", (x) => -(x ** 2)],
  ["2 * x - 3 * y / 4", (x, y) => 2 * x - (3 * y) / 4],
  ["(x + y) * (x - y)", (x, y) => (x + y) * (x - y)],
  ["if(x >= 0, if(y <= 0, 1, 2), 3)", (x, y) => (x >= 0 ? (y <= 0 ? 1 : 2) : 3)],
  ["min(x, y) + max(x, 0) - abs(y)", (x, y) => Math.min(x, y) + Math.max(x, 0) - Math.abs(y)],
  ["pow(abs(x), 1.5) * sin(pi * y)", (x, y) => Math.abs(x) ** 1.5 * Math.sin(Math.PI * y)],
  ["log(1 + x * x) / e", (x) => Math.log(1 + x * x) / Math.E],
  ["floor(x) + ceil(y)", (x, y) => Math.floor(x) + Math.ceil(y)],
  ["(x > y) + 2 * (x < 0)", (x, y) => (x > y ? 1 : 0) + 2 * (x < 0 ? 1 : 0)],
];
for (const [text, reference] of equivalents) {
  const formula = compileFormula(text, ["x", "y"]);
  assert(
    points.every(([x, y]) => same(formula(x, y), reference(x, y))),
    `"${text}" matches its JavaScript at ${points.length} points`,
  );
}

// Precedence and associativity
const value = (text) => {
  try {
    return compileFormula(text, [])();
  } catch (error) {
    return error.message;
  }
};
const precedence = [
  ["-2^2", -4],
  ["2^3^2", 512],
  ["2^-1", 0.5],
  ["2 * 3 + 4", 10],
  ["2 + 3 * 4", 14],
  ["(1 + 2) * 3", 9],
  ["1 - 2 - 3", -4],
  ["8 / 4 / 2", 1],
  ["--3", 3],
  ["+3", 3],
  ["1 + 2 < 4", 1],
  ["2 >= 3", 0],
  ["2 < 2", 0],
  ["2 <= 2", 1],
  ["2 > 2", 0],
  ["2 >= 2", 1],
  ["if(0, 1, 2)", 2],
  ["if(-0.5, 1, 2)", 1],
];
for (const [text, expected] of precedence) {
  assert(value(text) === expected, `"${text}" is ${expected} (got ${value(text)})`);
}

// Every function and constant, and the forms of numbers
const functionChecks = [
  ["sin(0.3)", Math.sin(0.3)],
  ["cos(0.3)", Math.cos(0.3)],
  ["tan(0.3)", Math.tan(0.3)],
  ["asin(0.3)", Math.asin(0.3)],
  ["acos(0.3)", Math.acos(0.3)],
  ["atan(0.3)", Math.atan(0.3)],
  ["sinh(0.3)", Math.sinh(0.3)],
  ["cosh(0.3)", Math.cosh(0.3)],
  ["tanh(0.3)", Math.tanh(0.3)],
  ["exp(0.3)", Math.exp(0.3)],
  ["log(0.3)", Math.log(0.3)],
  ["sqrt(0.3)", Math.sqrt(0.3)],
  ["abs(-0.3)", 0.3],
  ["floor(-0.3)", -1],
  ["ceil(-0.3)", -0],
  ["pow(2, 10)", 1024],
  ["min(2, -1)", -1],
  ["max(2, -1)", 2],
  ["pi", Math.PI],
  ["e", Math.E],
  ["1e-3", 0.001],
  ["2.5E2", 250],
  [".5", 0.5],
  ["3.", 3],
];
assert(
  functionChecks.every(([text, expected]) => same(value(text), expected)),
  "every function, constant and number form gives the value of JavaScript",
);

// The variables are the arguments in the order given, and a formula may leave some out
{
  const xy = compileFormula("x - 2 * y", ["x", "y"]);
  const yx = compileFormula("x - 2 * y", ["y", "x"]);
  assert(xy(5, 1) === 3 && yx(1, 5) === 3, "the variables follow the order of the list");
  const nonlinear = compileFormula("u * u", ["x", "u"]);
  assert(nonlinear(7, 3) === 9, "a formula may use only some of its variables (u of a nonlinear model)");
}

// Formulas that are not valid throw INVALID_INPUT with the position
const invalid = [
  ["", "it is empty"],
  ["   ", "it is empty"],
  ["1 + * x", '"*" is not expected here at position 5'],
  [
    "1 + z",
    '"z" is not a variable, function or constant of this formula (its variables are x, y) at position 5',
  ],
  ["(1 + x", '")" is expected at position 7'],
  ["1 $ 2", '"$" is not allowed at position 3'],
  ["1 2", '"2" is not expected here at position 3'],
  ["sin(x, y)", "sin takes 1 value, not 2 at position 1"],
  ["pow(x)", "pow takes 2 values, not 1 at position 1"],
  ["if(x, 1)", "if takes 3 values, not 2 at position 1"],
  ["x +", "it ends too early at position 4"],
  ["1 < 2 < 3", '"<" is not expected here at position 7'],
  ["x.y", '"." is not allowed at position 2'],
  // Two common slips get a hint after the position
  ["2x", '"x" is not expected here at position 2. Write a product with "*", as in 2*x'],
  ["3(x + 1)", '"(" is not expected here at position 2. Write a product with "*", as in 3*(...)'],
  ["x**2", '"*" is not expected here at position 3. Write a power with "^", as in x^2'],
];
for (const [text, expected] of invalid) {
  let error = null;
  try {
    compileFormula(text, ["x", "y"], "coefficient k");
  } catch (caught) {
    error = caught;
  }
  assert(
    error instanceof FEAScriptError &&
      error.code === "INVALID_INPUT" &&
      error.message === `The coefficient k "${text}" is not valid: ${expected}.`,
    `"${text}" throws INVALID_INPUT: ${expected} (got ${error?.message})`,
  );
}
{
  let error = null;
  try {
    compileFormula(5, ["x"]);
  } catch (caught) {
    error = caught;
  }
  assert(error?.code === "INVALID_INPUT", "a formula that is not text throws INVALID_INPUT");
}

// Names of JavaScript objects are not looked up anywhere
const javascriptNames = [
  "constructor",
  "__proto__",
  "toString",
  "hasOwnProperty",
  "this",
  "globalThis",
  "process",
  "Math",
  "Function",
  "eval",
  "constructor(1)",
];
assert(
  javascriptNames.every((text) => {
    try {
      compileFormula(text, ["x"]);
      return false;
    } catch (error) {
      return error instanceof FEAScriptError && error.code === "INVALID_INPUT";
    }
  }),
  `names of JavaScript objects are refused (${javascriptNames.join(", ")})`,
);

// No code is generated, so formulas work where a Content Security Policy forbids eval and new Function
{
  const source = readFileSync(new URL("../../src/utilities/formula.js", import.meta.url), "utf8");
  const code = source.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
  assert(!/\bnew Function\b|\beval\s*\(/.test(code), "formula.js uses neither eval nor new Function");
}

basicLog(`Formula tests: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
