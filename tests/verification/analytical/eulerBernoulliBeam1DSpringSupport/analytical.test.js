/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2026 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

/**
 * Analytical test for EulerBernoulliBeam1DSpringSupport
 *
 * Checks the transverse spring boundary condition of the 1D Euler-Bernoulli beam model against the
 * closed-form solution of a beam pinned at x = 0, supported by a linear spring of stiffness k at
 * x = L, and loaded by a point force P at midspan x = L/2:
 *   - Spring displacement: w(L) = P / (2k)
 *   - Spring force on beam: -k * w(L) = -P / 2
 *   - Midpoint displacement: w(L/2) = P / (4k) + P * L^3 / (48 * EI)
 *
 * Because the exact deflection is piecewise cubic with its breakpoint at x = L/2, cubic Hermite
 * elements reproduce the nodal values exactly on any even-division mesh, so a tight tolerance is
 * used.
 *
 * Run: node tests/verification/analytical/eulerBernoulliBeam1DSpringSupport/analytical.test.js (or npm test)
 */

import { FEAScriptModel } from "../../../../src/FEAScript.js";
import { basicLog, errorLog } from "../../../../src/utilities/logging.js";

const L = 4;
const EI = 1.0e5;
const k = 2000;
const P = -1000; // Downward midspan load
const TOLERANCE = 1e-9;

const wMidExpected = P / (4 * k) + (P * L ** 3) / (48 * EI);
const wSpringExpected = P / (2 * k);
const springForceExpected = -P / 2;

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

function runSpringSupportBeam(divisions) {
  const midNode = divisions / 2 + 1;
  const springNode = divisions + 1;

  const model = new FEAScriptModel();
  model.setModelConfig("eulerBernoulliBeam", {
    solver: { method: "lusolve" },
    coefficientFunctions: {
      EI: () => EI,
    },
  });
  model.setGeometry({ line: L });
  model.setMeshConfig({ elementOrder: "linear", divisions });
  model.addBoundaryCondition("1", { type: "pinned" });
  model.addBoundaryCondition(String(midNode), { type: "force", force: P });
  model.addBoundaryCondition(String(springNode), { type: "spring", stiffness: k });

  const { fields } = model.solve();
  return {
    wPin: fields.w[0],
    wMid: fields.w[midNode - 1],
    wSpring: fields.w[springNode - 1],
  };
}

basicLog("");
basicLog("================================");
basicLog("Starting analytical test for the Euler-Bernoulli beam in 1D (spring support)...");

for (const divisions of [2, 4]) {
  basicLog("");
  basicLog(`[${divisions} divisions] Pinned-spring beam under a midspan point load`);

  const { wPin, wMid, wSpring } = runSpringSupportBeam(divisions);
  const springForce = -k * wSpring;

  assert(Math.abs(wPin) < TOLERANCE, `${divisions} elements: pinned end has zero deflection (got ${wPin})`);
  assert(
    Math.abs(wMid - wMidExpected) < TOLERANCE,
    `${divisions} elements: midpoint deflection matches closed form (got ${wMid}, expected ${wMidExpected})`,
  );
  assert(
    Math.abs(wSpring - wSpringExpected) < TOLERANCE,
    `${divisions} elements: spring displacement matches closed form (got ${wSpring}, expected ${wSpringExpected})`,
  );
  assert(
    Math.abs(springForce - springForceExpected) < TOLERANCE,
    `${divisions} elements: spring force matches closed form (got ${springForce}, expected ${springForceExpected})`,
  );
}

basicLog("");
if (failed > 0) {
  errorLog(`${passed} passed, ${failed} failed.`);
} else {
  basicLog(`${passed} passed, ${failed} failed.`);
}
basicLog("================================");
if (failed > 0) process.exit(1);
