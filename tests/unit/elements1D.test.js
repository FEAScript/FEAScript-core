/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2026 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

/**
 * Unit tests for 1D element basis functions and quadrature
 *
 * Covers (linear, quadratic and Hermite cubic line elements):
 *  - Partition of unity and zero-sum derivatives
 *  - Kronecker delta property at the nodes
 *  - Derivatives against central finite differences
 *  - Quadrature weights sum (reference element length) and exact integration of monomials
 *  - The Hermite cubic rotation degrees of freedom and their elementLength scaling
 *
 * Run: node tests/unit/elements1D.test.js (or npm test)
 */

import { BasisFunctions } from "../../src/elements/basisFunctions.js";
import { NumericalIntegration } from "../../src/elements/numericalIntegration.js";
import { basicLog, errorLog } from "../../src/utilities/logging.js";

basicLog("");
basicLog("================================");
basicLog("Unit tests: 1D elements");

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

const TOLERANCE = 1e-12;
const close = (a, b, tolerance = TOLERANCE) => Math.abs(a - b) < tolerance;
const sum = (values) => values.reduce((total, value) => total + value, 0);

// Reference line element on ksi in [0, 1], FEAScript numbering: left to right,
// and for the quadratic element the mid-edge node sits between the end nodes,
// so it is node 1
//
// Linear:    Quadratic:        Hermite cubic (two nodes, two dofs each: w and theta):
// 0 --- 1    0 --- 1 --- 2     0 --- 1
//                              w0,theta0   w1,theta1
const lineElements = [
  {
    elementOrder: "linear",
    label: "linear line element",
    dofs: 2,
    // Nodes where each dof equals 1 and every other dof vanishes
    nodeKronecker: [
      { ksi: 0, dof: 0 },
      { ksi: 1, dof: 1 },
    ],
    // Dofs that add up to 1 at any point, i.e. the shapes that translate the element
    translationDofs: [0, 1],
    // 2-point Gauss rule, exact up to degree 3
    isExact: (p) => p <= 3,
    exactnessLabel: "degree 3",
  },
  {
    elementOrder: "quadratic",
    label: "quadratic line element",
    dofs: 3,
    nodeKronecker: [
      { ksi: 0, dof: 0 },
      { ksi: 0.5, dof: 1 },
      { ksi: 1, dof: 2 },
    ],
    translationDofs: [0, 1, 2],
    // 3-point Gauss rule, exact up to degree 5
    isExact: (p) => p <= 5,
    exactnessLabel: "degree 5",
  },
  {
    elementOrder: "hermiteCubic",
    label: "Hermite cubic line element",
    dofs: 4,
    // w0 at ksi = 0, w1 at ksi = 1; the rotation dofs are checked below
    nodeKronecker: [
      { ksi: 0, dof: 0 },
      { ksi: 1, dof: 2 },
    ],
    translationDofs: [0, 2],
    elementLength: 2.5,
    // 6-point Gauss rule, exact up to degree 11
    isExact: (p) => p <= 11,
    exactnessLabel: "degree 11",
  },
];

for (const element of lineElements) {
  const { elementOrder, label, dofs, nodeKronecker, translationDofs } = element;
  const elementLength = element.elementLength ?? null;
  const basis = new BasisFunctions({ meshDimension: "1D", elementOrder });
  const evaluate = (ksi) => basis.getBasisFunctions(ksi, null, elementLength);

  // Translation: the shapes and their ksi derivatives of a rigid translation
  const interior = evaluate(0.37);
  assert(interior.basisFunction.length === dofs, `${label}: returns ${dofs} basis functions`);
  assert(
    close(sum(translationDofs.map((dof) => interior.basisFunction[dof])), 1),
    `${label}: translation shapes sum to 1`,
  );
  assert(
    close(sum(translationDofs.map((dof) => interior.basisFunctionDerivKsi[dof])), 0),
    `${label}: ksi derivatives of the translation shapes sum to 0`,
  );

  // Kronecker delta at the nodes
  let deltaOk = true;
  for (const { ksi, dof } of nodeKronecker) {
    const { basisFunction } = evaluate(ksi);
    basisFunction.forEach((value, i) => {
      if (!close(value, i === dof ? 1 : 0)) deltaOk = false;
    });
  }
  assert(deltaOk, `${label}: Kronecker delta property at the nodes`);

  // Derivatives against central finite differences
  const h = 1e-6;
  const ksi0 = 0.3;
  const analytic = evaluate(ksi0);
  const plus = evaluate(ksi0 + h).basisFunction;
  const minus = evaluate(ksi0 - h).basisFunction;
  let derivativesOk = true;
  for (let i = 0; i < dofs; i++) {
    const finiteDifference = (plus[i] - minus[i]) / (2 * h);
    if (!close(analytic.basisFunctionDerivKsi[i], finiteDifference, 1e-6)) derivativesOk = false;
  }
  assert(derivativesOk, `${label}: derivatives match finite differences`);

  // Quadrature, through the same rule the 1D assemblers use
  const { gaussPoints, gaussWeights } = new NumericalIntegration({
    meshDimension: "1D",
    elementOrder,
  }).getGaussPointsAndWeights();
  assert(close(sum(gaussWeights), 1), `${label}: quadrature weights sum to the reference element length (1)`);

  let exactOk = true;
  for (let p = 0; p <= 12; p++) {
    if (!element.isExact(p)) continue;
    const numeric = gaussPoints.reduce((total, ksi, i) => total + gaussWeights[i] * ksi ** p, 0);
    const exact = 1 / (p + 1);
    if (!close(numeric, exact)) exactOk = false;
  }
  assert(exactOk, `${label}: quadrature exact for monomials up to ${element.exactnessLabel}`);
}

// Hermite cubic: the rotation dofs interpolate dw/dx, scaled by the element length
{
  const elementLength = 2.5;
  const basis = new BasisFunctions({ meshDimension: "1D", elementOrder: "hermiteCubic" });
  const evaluate = (ksi) => basis.getBasisFunctions(ksi, null, elementLength);

  let rotationOk = true;
  for (const { ksi, dof } of [
    { ksi: 0, dof: 1 },
    { ksi: 1, dof: 3 },
  ]) {
    const { basisFunctionDerivKsi } = evaluate(ksi);
    basisFunctionDerivKsi.forEach((value, i) => {
      if (!close(value / elementLength, i === dof ? 1 : 0)) rotationOk = false;
    });
  }
  assert(rotationOk, "Hermite cubic: rotation dofs interpolate the slope, scaled by the element length");

  // Second derivatives against central differences of the first derivatives
  const h = 1e-6;
  const ksi0 = 0.4;
  const analytic = evaluate(ksi0);
  const plus = evaluate(ksi0 + h).basisFunctionDerivKsi;
  const minus = evaluate(ksi0 - h).basisFunctionDerivKsi;
  let secondDerivativesOk = true;
  for (let i = 0; i < 4; i++) {
    const finiteDifference = (plus[i] - minus[i]) / (2 * h);
    if (!close(analytic.basisFunctionDerivKsi2[i], finiteDifference, 1e-5)) {
      secondDerivativesOk = false;
    }
  }
  assert(
    secondDerivativesOk,
    "Hermite cubic: second derivatives match finite differences of the first derivatives",
  );
}

basicLog(`1D element tests: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
