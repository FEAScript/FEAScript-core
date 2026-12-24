/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2027 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

// Internal imports
import { FEAScriptError } from "./errors.js";

// Formulas as text, such as a thermal conductivity of "1 + 0.1 * x". A formula can come from a saved model or a
// shared link, so it is never run as JavaScript: it is parsed against a small grammar, and the function is built
// from the parsed tree as nested closures. No code is generated, so formulas also work where a Content Security
// Policy forbids eval and new Function (the lite build is tested on such a page). The grammar is the one of the
// formula fields of FEAScript Studio:
//
//   formula    = comparison
//   comparison = sum [ ("<" | ">" | "<=" | ">=") sum ]       (1 when true, 0 when false)
//   sum        = product { ("+" | "-") product }
//   product    = unary { ("*" | "/") unary }
//   unary      = ("-" | "+") unary | power
//   power      = atom [ "^" unary ]                           (so -2^2 = -4 and 2^3^2 = 512)
//   atom       = number | variable | constant | "(" comparison ")"
//              | "if" "(" comparison "," comparison "," comparison ")"   (the condition is true when not 0)
//              | function "(" comparison { "," comparison } ")"

// The functions of a formula and their number of arguments
const formulaFunctions = {
  sin: [1, Math.sin],
  cos: [1, Math.cos],
  tan: [1, Math.tan],
  asin: [1, Math.asin],
  acos: [1, Math.acos],
  atan: [1, Math.atan],
  sinh: [1, Math.sinh],
  cosh: [1, Math.cosh],
  tanh: [1, Math.tanh],
  exp: [1, Math.exp],
  log: [1, Math.log],
  sqrt: [1, Math.sqrt],
  abs: [1, Math.abs],
  floor: [1, Math.floor],
  ceil: [1, Math.ceil],
  pow: [2, Math.pow],
  min: [2, Math.min],
  max: [2, Math.max],
};
const formulaConstants = { pi: Math.PI, e: Math.E };

const tokenPattern =
  /\s*(\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?|[a-zA-Z_]\w*|<=|>=|[-+*/^(),<>])/y;

/**
 * Function to split a formula into tokens, each with its position in the text
 * @param {string} text - The formula
 * @param {function} fail - Function that throws the error of the formula, given a message and a position
 * @returns {Array<{ text: string, position: number }>} The tokens; positions count from 1
 */
function tokenize(text, fail) {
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
    tokens.push({ text: match[1], position: tokenPattern.lastIndex - match[1].length + 1 });
  }
  return tokens;
}

/**
 * Function to compile a formula into a function of its variables, without running any JavaScript from the text
 * @param {string} text - The formula, e.g. "1 + 0.1 * x" or "if(x < 2, 10, 1)"
 * @param {string[]} variables - The names of the variables, in the order of the arguments of the returned
 *  function, e.g. ["x", "y"]
 * @param {string} [label] - What the formula is for, e.g. "coefficient thermalConductivity", for the messages
 * @returns {(...values: number[]) => number} A function of the variables, in their order, that returns a number
 * @throws {FEAScriptError} INVALID_INPUT for a formula that is not valid, naming the position in the text
 */
export function compileFormula(text, variables, label = "formula") {
  const fail = (message, position, more = "") => {
    const where = position === undefined ? "" : ` at position ${position}`;
    throw new FEAScriptError(
      "INVALID_INPUT",
      `The ${label} "${text}" is not valid: ${message}${where}.${more}`,
    );
  };
  if (typeof text !== "string") fail(`a formula must be text, got ${typeof text}`);

  const tokens = tokenize(text, fail);
  if (!tokens.length) fail("it is empty");
  const endPosition = text.trimEnd().length + 1;
  let index = 0;
  const peek = () => tokens[index]?.text;
  // A hint for two common slips: a product written without "*" (2x), and "**" for a power (x**2)
  const hintAt = (at) => {
    const before = tokens[at - 1]?.text;
    const token = tokens[at]?.text;
    if (before === "*" && token === "*") return ' Write a power with "^", as in x^2.';
    if (/^[\d.]/.test(before ?? "") && /^[a-zA-Z_(]/.test(token ?? "")) {
      return ` Write a product with "*", as in ${before}*${token === "(" ? "(...)" : token}.`;
    }
    return "";
  };

  const next = () => tokens[index++];
  const expect = (expected) => {
    const token = next();
    if (token?.text !== expected) {
      fail(`"${expected}" is expected`, token?.position ?? endPosition);
    }
  };

  // Each rule returns a closure that takes the array of variable values
  const comparison = () => {
    const left = sum();
    const operator = peek();
    if (operator === "<" || operator === ">" || operator === "<=" || operator === ">=") {
      next();
      const right = sum();
      if (operator === "<") return (values) => (left(values) < right(values) ? 1 : 0);
      if (operator === ">") return (values) => (left(values) > right(values) ? 1 : 0);
      if (operator === "<=") return (values) => (left(values) <= right(values) ? 1 : 0);
      return (values) => (left(values) >= right(values) ? 1 : 0);
    }
    return left;
  };
  const sum = () => {
    let left = product();
    while (peek() === "+" || peek() === "-") {
      const operator = next().text;
      const a = left;
      const b = product();
      left = operator === "+" ? (values) => a(values) + b(values) : (values) => a(values) - b(values);
    }
    return left;
  };
  const product = () => {
    let left = unary();
    while (peek() === "*" || peek() === "/") {
      const operator = next().text;
      const a = left;
      const b = unary();
      left = operator === "*" ? (values) => a(values) * b(values) : (values) => a(values) / b(values);
    }
    return left;
  };
  const unary = () => {
    if (peek() === "-") {
      next();
      const operand = unary();
      return (values) => -operand(values);
    }
    if (peek() === "+") {
      next();
      return unary();
    }
    return power();
  };
  const power = () => {
    const base = atom();
    if (peek() === "^") {
      next();
      const exponent = unary();
      return (values) => Math.pow(base(values), exponent(values));
    }
    return base;
  };
  const argumentsOf = (name, count, position) => {
    expect("(");
    const values = [comparison()];
    while (peek() === ",") {
      next();
      values.push(comparison());
    }
    expect(")");
    if (values.length !== count) {
      fail(`${name} takes ${count} value${count === 1 ? "" : "s"}, not ${values.length}`, position);
    }
    return values;
  };
  const atom = () => {
    const token = next();
    if (token === undefined) fail("it ends too early", endPosition);
    const { text: name, position } = token;
    if (name === "(") {
      const value = comparison();
      expect(")");
      return value;
    }
    if (/^[\d.]/.test(name)) {
      const number = Number(name);
      return () => number;
    }
    const variableIndex = variables.indexOf(name);
    if (variableIndex !== -1) return (values) => values[variableIndex];
    if (Object.hasOwn(formulaConstants, name)) {
      const constant = formulaConstants[name];
      return () => constant;
    }
    if (name === "if") {
      const [condition, yes, no] = argumentsOf("if", 3, position);
      return (values) => (condition(values) !== 0 ? yes(values) : no(values));
    }
    if (Object.hasOwn(formulaFunctions, name)) {
      const [count, fn] = formulaFunctions[name];
      const args = argumentsOf(name, count, position);
      if (count === 1) {
        const [a] = args;
        return (values) => fn(a(values));
      }
      const [a, b] = args;
      return (values) => fn(a(values), b(values));
    }
    if (/^[a-zA-Z_]/.test(name)) {
      const known = variables.length ? `its variables are ${variables.join(", ")}` : "it has no variables";
      fail(`"${name}" is not a variable, function or constant of this formula (${known})`, position);
    }
    fail(`"${name}" is not expected here`, position, hintAt(index - 1));
  };

  const evaluate = comparison();
  if (index < tokens.length) fail(`"${peek()}" is not expected here`, tokens[index].position, hintAt(index));

  // A function of the variables, e.g. (x, y) => ..., as a JavaScript coefficient function would be
  return (...values) => evaluate(values);
}
