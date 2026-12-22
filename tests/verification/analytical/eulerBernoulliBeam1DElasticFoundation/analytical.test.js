/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2026 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

/**
 * Analytical test for EulerBernoulliBeam1DElasticFoundation
 *
 * Checks the elastic foundation term c0 of the 1D Euler-Bernoulli beam model against the exact
 * deflection of a simply supported beam on a Winkler foundation under a sine load:
 *   w(x) = q0 * sin(pi x / L) / (EI * (pi / L)^4 + k)
 *
 * Run: node tests/verification/analytical/eulerBernoulliBeam1DElasticFoundation/analytical.test.js (or npm test)
 */

import { FEAScriptModel } from "../../../../src/FEAScript.js";
import { basicLog, errorLog } from "../../../../src/utilities/logging.js";

const L = 10;
const EI = 1.0e5;
const q0 = -100; // Peak of the downward sine load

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

/**
 * Largest nodal deflection error, relative to the exact midspan deflection
 */
function relativeError(k, divisions) {
  const model = new FEAScriptModel();
  model.setModelConfig("eulerBernoulliBeam", {
    solver: { method: "lusolve" },
    coefficientFunctions: {
      EI: () => EI,
      c0: () => k,
      q: (x) => q0 * Math.sin((Math.PI * x) / L),
    },
  });
  model.setGeometry({ line: L });
  model.setMeshConfig({ elementOrder: "linear", divisions });
  model.addBoundaryCondition("1", { type: "pinned" });
  model.addBoundaryCondition(String(divisions + 1), { type: "pinned" });

  const { fields } = model.solve();
  const wMidspan = q0 / (EI * (Math.PI / L) ** 4 + k);
  let error = 0;
  for (let node = 0; node <= divisions; node++) {
    const exact = wMidspan * Math.sin((Math.PI * node) / divisions);
    error = Math.max(error, Math.abs(fields.w[node] - exact));
  }
  return error / Math.abs(wMidspan);
}

basicLog("");
basicLog("================================");
basicLog("Starting analytical test for the Euler-Bernoulli beam in 1D (elastic foundation)...");

basicLog("");
basicLog("[1] Foundation stiffness k = 1000");

const k = 1.0e3;
const divisionsList = [4, 8, 16];
const errors = divisionsList.map((divisions) => relativeError(k, divisions));

// Cubic Hermite elements are fourth-order accurate: halving the elements divides the error by about 16
for (let i = 1; i < errors.length; i++) {
  assert(
    errors[i] < errors[i - 1] / 12,
    `Error falls from ${errors[i - 1]} (${divisionsList[i - 1]} elements) to ${errors[i]} (${
      divisionsList[i]
    } elements)`,
  );
}
assert(errors[2] < 2e-6, `Relative error with 16 elements is below 2e-6 (got ${errors[2]})`);

basicLog("");
basicLog("[2] No foundation (k = 0)");

// Without a foundation the nodal deflections are exact, so there is no error left to reduce
for (const divisions of divisionsList) {
  const error = relativeError(0, divisions);
  assert(error < 1e-10, `Nodal deflections are exact with ${divisions} elements (relative error ${error})`);
}

basicLog("");
if (failed > 0) {
  errorLog(`${passed} passed, ${failed} failed.`);
} else {
  basicLog(`${passed} passed, ${failed} failed.`);
}
basicLog("================================");
if (failed > 0) process.exit(1);
