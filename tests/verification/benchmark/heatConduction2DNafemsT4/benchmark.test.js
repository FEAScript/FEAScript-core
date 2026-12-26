/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2027 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

/**
 * Benchmark test for 2D steady-state heat conduction with convection (NAFEMS T4)
 *
 * Replicates the NAFEMS T4 benchmark, also documented as a DIANA FEA tutorial
 * (https://tutorials.dianafea.com/2DHeatTransferConvection.pdf) and by Altair
 * (https://help.altair.com/hwsolvers/os/topics/solvers/os/nafems_test_problem_t4_r.htm):
 * a 0.6 m x 1.0 m rectangular plate ABCD with a fixed 100 degC temperature on the bottom edge
 * AB, an insulated left edge AD, and convection (h = 750 W/(m2.K), ambient = 0 degC) on the top
 * edge CD and right edge BC. The published target temperature at point E (x = 0.6 m, y = 0.2 m,
 * on the convective right edge) is 18.3 degC.
 *
 * The case is solved with "lusolve" and with "pcg" and each of its preconditioners ("jacobi", "ssor", "ic0");
 * PCG must match the LU solution at E.
 *
 * This test is an independent reproduction of the NAFEMS T4 problem and is not sponsored,
 * endorsed, or affiliated with NAFEMS.
 *
 * Run: node tests/verification/benchmark/heatConduction2DNafemsT4/benchmark.test.js (or npm test)
 */

import { FEAScriptModel } from "../../../../src/FEAScript.js";
import { evaluateSolution } from "../../../../src/visualization/solutionEvaluation.js";
import { basicLog, errorLog } from "../../../../src/utilities/logging.js";

const POINT_E = { x: 0.6, y: 0.2 };
const NAFEMS_TARGET_T = 18.3;

function runSimulation(solver = { method: "lusolve" }, elements = "quadrilaterals") {
  const model = new FEAScriptModel();

  model.setModelConfig("heatConduction", {
    solver,
    coefficientFunctions: { thermalConductivity: 52 },
  });
  // Elements of 0.05 m, 12 x 20 quadrilaterals or generated triangles
  model.setGeometry({ rectangle: [0.6, 1.0] });
  model.setMeshConfig({
    elements,
    elementOrder: "quadratic",
    ...(elements === "triangles" ? { size: 0.05 } : { divisions: [12, 20] }),
  });

  model.addBoundaryCondition("bottom", { type: "constantTemperature", temperature: 100 }); // Bottom edge (AB), fixed 100 degC
  // Left edge (AD) is insulated and left unspecified (natural, zero-flux boundary)
  model.addBoundaryCondition("top", { type: "convection", h: 750, ambientTemperature: 0 }); // Top edge (CD), convection to 0 degC
  model.addBoundaryCondition("right", { type: "convection", h: 750, ambientTemperature: 0 }); // Right edge (BC), convection to 0 degC

  const result = model.solve();
  const [temperatureAtE] = evaluateSolution(model, result, [[POINT_E.x, POINT_E.y]]);
  return { temperatureAtE };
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
basicLog("Starting benchmark test for NAFEMS T4 (2D heat conduction with convection)...");

const CONVERGENCE_TOLERANCE = 0.1; // degC
const { temperatureAtE } = runSimulation();

assert(
  Math.abs(temperatureAtE - NAFEMS_TARGET_T) < CONVERGENCE_TOLERANCE,
  `Mesh (12x20): temperature at E expected close to NAFEMS target ${NAFEMS_TARGET_T}, got ${temperatureAtE} (tolerance ${CONVERGENCE_TOLERANCE})`,
);

// Triangles, for the convection terms on their sides
const triangles = runSimulation({ method: "lusolve" }, "triangles");
assert(
  Math.abs(triangles.temperatureAtE - NAFEMS_TARGET_T) < CONVERGENCE_TOLERANCE,
  `Triangles of 0.05 m: temperature at E expected close to NAFEMS target ${NAFEMS_TARGET_T}, got ${triangles.temperatureAtE} (tolerance ${CONVERGENCE_TOLERANCE})`,
);

// The quadrilateral mesh with the PCG solver and each of its preconditioners
const SOLVER_AGREEMENT = 1e-6; // degC
for (const preconditioner of ["jacobi", "ssor", "ic0"]) {
  const pcg = runSimulation({ method: "pcg", preconditioner, tolerance: 1e-12 });
  assert(
    Math.abs(pcg.temperatureAtE - temperatureAtE) < SOLVER_AGREEMENT,
    `Mesh (12x20), pcg with ${preconditioner}: temperature at E matches lusolve, got ${pcg.temperatureAtE} against ${temperatureAtE} (tolerance ${SOLVER_AGREEMENT})`,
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
