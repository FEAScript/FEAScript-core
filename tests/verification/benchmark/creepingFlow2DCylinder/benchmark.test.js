/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2027 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

/**
 * Benchmark test for 2D creeping flow (Stokes) past a cylinder in a channel
 *
 * A 2 m x 0.4 m channel with a cylinder of radius 0.05 m at (0.6, 0.2), viscosity 1 Pa s, a uniform
 * inlet velocity of 1 m/s, no slip on the walls and the cylinder, and a stress-free outlet. The problem
 * has no closed-form solution, so the reference drag comes from another finite element library,
 * scikit-fem (reference.py).
 *
 * The test solves on a Gmsh mesh of P2-P1 triangles with curved edges on the cylinder. It compares the
 * drag with scikit-fem on the same mesh, where the two must agree closely, and with the value that
 * scikit-fem converges to on finer meshes. It also compares the drag for a viscosity of 1 + x on the same mesh, and
 * checks that a constant viscosity gives the same result as a number and as a function.
 *
 * Run: node tests/verification/benchmark/creepingFlow2DCylinder/benchmark.test.js (or npm test)
 */

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { FEAScriptModel } from "../../../../src/FEAScript.js";
import { importGmshMesh } from "../../../../src/io/gmshReader.js";
import { prepareMesh } from "../../../../src/mesh/meshUtils.js";
import { assembleCreepingFlowMatrix } from "../../../../src/physics/creepingFlow.js";
import { basicLog, errorLog } from "../../../../src/utilities/logging.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const meshesDirectory = path.join(__dirname, "../../../meshes");

// Drag per unit depth (N/m) from scikit-fem 10.0.2 (reference.py)
const SAME_MESH_DRAG = 31.8023516309;
const SAME_MESH_TOLERANCE = 1e-8;
const VARYING_VISCOSITY_DRAG = 50.8790987936; // Same mesh, viscosity 1 + x
const CONVERGED_DRAG = 31.942;
const CONVERGED_TOLERANCE = 5e-3;

// Force of the fluid on the cylinder in x: the sum of the x-momentum equations of its nodes, assembled
// without boundary conditions. Every other node satisfies its equation, so only the constrained nodes have
// a reaction
function computeDrag(model, solutionVector, viscosity) {
  const meshData = prepareMesh(model);
  const { jacobianMatrix } = assembleCreepingFlowMatrix(meshData, {}, { viscosity });
  let drag = 0;
  for (let node = 0; node < meshData.totalNodes; node++) {
    const x = meshData.nodesXCoordinates[node];
    const y = meshData.nodesYCoordinates[node];
    if (Math.abs(Math.hypot(x - 0.6, y - 0.2) - 0.05) > 1e-9) continue;
    jacobianMatrix.forEachInRow(node, (column, value) => {
      drag += value * solutionVector[column];
    });
  }
  return drag;
}

async function runSimulation(viscosity) {
  const meshFile = path.join(meshesDirectory, "channel_cylinder_triang_quadratic.msh");
  const meshContent = fs.readFileSync(meshFile, "utf8");

  const model = new FEAScriptModel();
  model.setModelConfig("creepingFlow", {
    solver: { method: "lusolve" },
    coefficientFunctions: { viscosity },
  });
  model.setMesh(await importGmshMesh({ text: async () => meshContent }));
  model.addBoundaryCondition("inlet", { type: "constantVelocity", u: 1, v: 0 });
  model.addBoundaryCondition("walls", { type: "constantVelocity", u: 0, v: 0 });
  model.addBoundaryCondition("outlet", { type: "stressFree" });
  model.addBoundaryCondition("cylinder", { type: "constantVelocity", u: 0, v: 0 });

  return computeDrag(model, model.solve().solutionVector, viscosity);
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

function checkValue(label, computed, expected, tolerance) {
  assert(
    Math.abs(computed - expected) / Math.abs(expected) < tolerance,
    `${label} expected ${expected}, got ${computed} (relative tolerance ${tolerance})`,
  );
}

basicLog("");
basicLog("================================");
basicLog("Starting benchmark test for creeping flow in 2D (cylinder in a channel)...");

const drag = await runSimulation(1);
checkValue("P2-P1 triangles: drag, scikit-fem on the same mesh,", drag, SAME_MESH_DRAG, SAME_MESH_TOLERANCE);
checkValue("P2-P1 triangles: drag, scikit-fem converged,", drag, CONVERGED_DRAG, CONVERGED_TOLERANCE);

// A constant given as a function is still a constant, also at the open outlet
checkValue(
  "P2-P1 triangles: drag with the viscosity (x, y) => 1, the number 1,",
  await runSimulation(() => 1),
  drag,
  1e-12,
);

// A viscosity that varies adds the part of ∇uᵀ to the viscous term, and changes the condition at the outlet
checkValue(
  "P2-P1 triangles: drag with the viscosity 1 + x, scikit-fem on the same mesh,",
  await runSimulation((x) => 1 + x),
  VARYING_VISCOSITY_DRAG,
  SAME_MESH_TOLERANCE,
);

basicLog("");
if (failed > 0) {
  errorLog(`${passed} passed, ${failed} failed.`);
} else {
  basicLog(`${passed} passed, ${failed} failed.`);
}
basicLog("================================");
if (failed > 0) process.exit(1);
