/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2027 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

/**
 * Analytical test for CreepingFlow2DPoiseuille
 *
 * Guards the pressure gradient of creeping flow, which is zero in the Couette test. In a channel of length L and
 * height H the fluid enters with a uniform velocity and leaves through a stress-free outlet. Away from the inlet the
 * flow is the Poiseuille flow of the flow rate Q per unit depth
 *
 *   u = 6 Q y (H - y) / H³,   v = 0,   p = 12 μ Q (L - x) / H³
 *
 * Both Taylor-Hood pairs reproduce these fields exactly. The disturbance of the inlet falls as exp(-7.5 x / H)
 * (the first Papkovich-Fadle eigenvalue of the channel, from sin(z) = z), to about 1e-13 at x = 4 H, so the nodes from
 * there on are compared with a tolerance of 1e-10. The elements must be short enough to follow this decay: with
 * quadrilaterals of H / 4 along the channel the disturbance is still 2e-9 there.
 *
 * Q comes from the velocity prescribed at the inlet nodes, not from the solution. It is a little below the velocity
 * times H, because the two corner nodes take the zero velocity of the walls.
 *
 * Run: node tests/verification/analytical/creepingFlow2DPoiseuille/analytical.test.js (or npm test)
 */

import { FEAScriptModel } from "../../../../src/FEAScript.js";
import { basicLog, errorLog } from "../../../../src/utilities/logging.js";

const TOLERANCE = 1e-10; // Relative to the mean velocity and to the pressure at the inlet
const LENGTH = 3;
const HEIGHT = 0.5;
const VISCOSITY = 2;
const INLET_VELOCITY = 1;
const DEVELOPED_FROM = 4 * HEIGHT;

// Flow rate through the inlet: the prescribed nodal values, integrated exactly with Simpson's rule on each
// quadratic element side
function inletFlowRate(x, y) {
  const inletY = Array.from(y)
    .filter((_, node) => Math.abs(x[node]) < 1e-9)
    .sort((a, b) => a - b);
  const velocity = inletY.map((_, i) => (i === 0 || i === inletY.length - 1 ? 0 : INLET_VELOCITY));
  let flowRate = 0;
  for (let i = 0; i + 2 < inletY.length; i += 2) {
    flowRate += ((inletY[i + 2] - inletY[i]) * (velocity[i] + 4 * velocity[i + 1] + velocity[i + 2])) / 6;
  }
  return flowRate;
}

function runSimulation(meshConfig) {
  const model = new FEAScriptModel();
  model.setModelConfig("creepingFlow", {
    solver: { method: "lusolve" },
    coefficientFunctions: { viscosity: VISCOSITY },
  });
  model.setGeometry({ rectangle: [LENGTH, HEIGHT] });
  model.setMeshConfig({ elementOrder: "quadratic", ...meshConfig });
  model.addBoundaryCondition("left", { type: "constantVelocity", u: INLET_VELOCITY, v: 0 });
  model.addBoundaryCondition("bottom", { type: "constantVelocity", u: 0, v: 0 });
  model.addBoundaryCondition("top", { type: "constantVelocity", u: 0, v: 0 });
  model.addBoundaryCondition("right", { type: "stressFree" });

  const { fields, nodesCoordinates } = model.solve();
  const { nodesXCoordinates: x, nodesYCoordinates: y } = nodesCoordinates;
  const flowRate = inletFlowRate(x, y);
  const meanVelocity = flowRate / HEIGHT;
  const pressureGradient = (12 * VISCOSITY * flowRate) / HEIGHT ** 3;

  const deviations = { u: 0, v: 0, p: 0 };
  let comparedNodes = 0;
  for (let node = 0; node < x.length; node++) {
    if (x[node] < DEVELOPED_FROM - 1e-9) continue;
    comparedNodes++;
    const exactU = (6 * flowRate * y[node] * (HEIGHT - y[node])) / HEIGHT ** 3;
    const exactP = pressureGradient * (LENGTH - x[node]);
    deviations.u = Math.max(deviations.u, Math.abs(fields.u[node] - exactU) / meanVelocity);
    deviations.v = Math.max(deviations.v, Math.abs(fields.v[node]) / meanVelocity);
    deviations.p = Math.max(deviations.p, Math.abs(fields.p[node] - exactP) / (pressureGradient * LENGTH));
  }
  return { flowRate, comparedNodes, deviations };
}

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

basicLog("");
basicLog("================================");
basicLog("Starting analytical test for creeping flow in 2D (Poiseuille flow)...");

for (const [label, meshConfig] of [
  ["Q2-Q1 quadrilaterals", { elements: "quadrilaterals", divisions: [48, 8] }],
  ["P2-P1 triangles", { elements: "triangles", size: 0.1 }],
]) {
  const { flowRate, comparedNodes, deviations } = runSimulation(meshConfig);
  for (const [field, exact] of [
    ["u", "6 Q y (H - y) / H^3"],
    ["v", "0"],
    ["p", "12 μ Q (L - x) / H^3"],
  ]) {
    assert(
      comparedNodes > 0 && deviations[field] < TOLERANCE,
      `${label}: ${field} = ${exact} with Q = ${flowRate.toFixed(6)}, largest relative deviation of ` +
        `${comparedNodes} nodes ${deviations[field].toExponential(3)} (tolerance ${TOLERANCE})`,
    );
  }
}

basicLog("");
if (failed > 0) {
  errorLog(`${passed} passed, ${failed} failed.`);
} else {
  basicLog(`${passed} passed, ${failed} failed.`);
}
basicLog("================================");
if (failed > 0) process.exit(1);
