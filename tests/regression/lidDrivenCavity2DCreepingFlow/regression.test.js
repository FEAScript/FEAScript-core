/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.4.3 | https://feascript.com
 *  MIT License © 2023–2026 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

/**
 * Regression test for LidDrivenCavity2DCreepingFlow
 *
 * Replicates the physical setup from lidDrivenCavity2DCreepingFlow.js with Q2-Q1 quadrilaterals
 * (structured and Gmsh meshes) and P2-P1 triangles (Gmsh and generated meshes), and asserts the strongest
 * return flow (minimum x-velocity) and that it lies away from the side walls, the nodal mean x-velocity and
 * y-velocity and the number of pressure nodes against known good values. It also checks that a viscosity μ (constant or a function of
 * position) leaves the velocity unchanged and scales the pressure by μ, as the Stokes equations
 * with velocity boundary conditions require
 *
 * Run: node tests/regression/lidDrivenCavity2DCreepingFlow/regression.test.js (or npm test)
 */

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { FEAScriptModel } from "../../../src/FEAScript.js";
import { importGmshMesh } from "../../../src/io/gmshReader.js";
import { basicLog, errorLog } from "../../../src/utilities/logging.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const meshesDirectory = path.join(__dirname, "../../meshes");

const TOLERANCE = 1e-4;
const SYMMETRY_TOLERANCE = 1e-10;

// The lid is the top boundary, key 2 for both the structured and the Gmsh meshes

const cases = [
  {
    label: "12 × 6 Q2-Q1 quadrilaterals",
    mesh: {
      geometry: { rectangle: [4, 2] },
      meshConfig: { elements: "quadrilaterals", elementOrder: "quadratic", divisions: [12, 6] },
      width: 4,
    },
    expectedMinU: -0.32446,
    expectedMeanU: 0.03988,
    expectedMeanV: 0,
    expectedPressureNodes: 91,
  },
  {
    label: "Gmsh Q2-Q1 quadrilaterals (rect_quad_quadratic.msh)",
    meshFile: "rect_quad_quadratic.msh",
    expectedMinU: -0.31898,
    expectedMeanU: 0.02027,
    expectedMeanV: -0.00013,
    expectedPressureNodes: 41,
  },
  {
    label: "Gmsh P2-P1 triangles (rect_triang_quadratic.msh)",
    meshFile: "rect_triang_quadratic.msh",
    expectedMinU: -0.31768,
    expectedMeanU: 0.04319,
    expectedMeanV: -0.0002,
    expectedPressureNodes: 35,
  },
  {
    // Size 0.35 used to leave a triangle in each corner with both sides on the walls, which moved the strongest
    // return flow into a lid corner (u = -0.34549 at (0.125, 1.875)); #147
    label: "generated P2-P1 triangles (size 0.35, minAngle 30)",
    mesh: {
      geometry: { rectangle: [4, 2] },
      meshConfig: { elements: "triangles", elementOrder: "quadratic", size: 0.35, minAngle: 30 },
    },
    expectedMinU: -0.32274,
    expectedMeanU: 0.0303,
    expectedMeanV: 0,
    expectedPressureNodes: 157,
  },
];

async function getMeshSource({ mesh, meshFile }) {
  if (mesh) return mesh;
  const meshContent = fs.readFileSync(path.join(meshesDirectory, meshFile), "utf8");
  return { mesh: await importGmshMesh({ text: async () => meshContent }) };
}

// A mesh source is either a geometry with its mesh configuration, or a mesh object (e.g. imported from Gmsh)
function setMeshSource(model, source) {
  if (source.mesh) {
    model.setMesh(source.mesh);
  } else {
    model.setGeometry(source.geometry);
    model.setMeshConfig(source.meshConfig);
  }
}

function runSimulation(meshSource, modelOptions = {}) {
  const model = new FEAScriptModel();

  model.setModelConfig("creepingFlow", { solver: { method: "lusolve" }, ...modelOptions });
  setMeshSource(model, meshSource);
  ["bottom", "left", "top", "right"].forEach((boundaryName) => {
    model.addBoundaryCondition(
      boundaryName,
      boundaryName === "top"
        ? { type: "constantVelocity", u: 1, v: 0 }
        : { type: "constantVelocity", u: 0, v: 0 },
    );
  });

  return model.solve();
}

function assert(condition, message) {
  if (!condition) {
    errorLog(`FAIL: ${message}`);
    failed++;
  } else {
    basicLog(`PASS: ${message}`);
    passed++;
  }
}

function checkValue(label, name, actual, expected) {
  assert(
    Math.abs(actual - expected) < TOLERANCE,
    `${label}: ${name}: expected ${expected}, got ${actual} (tolerance ${TOLERANCE})`,
  );
}

const mean = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;

let passed = 0;
let failed = 0;

basicLog("");
basicLog("================================");
basicLog("Starting regression test for the lid-driven cavity creeping flow in 2D...");

for (const testCase of cases) {
  const { label } = testCase;
  const { solutionVector, nodesCoordinates, fields } = runSimulation(await getMeshSource(testCase));

  // DOF ordering: [u_0 … u_{N-1}, v_0 … v_{N-1}, p_0 … p_{M-1}]
  const solution = Array.from(solutionVector);
  const totalNodesVelocity = nodesCoordinates.nodesXCoordinates.length;
  const xVelocities = solution.slice(0, totalNodesVelocity);
  const yVelocities = solution.slice(totalNodesVelocity, 2 * totalNodesVelocity);

  checkValue(label, "minimum u (return flow)", Math.min(...xVelocities), testCase.expectedMinU);
  // The strongest return flow is in the recirculation below the lid, not in a corner of the cavity
  const returnFlowX = nodesCoordinates.nodesXCoordinates[xVelocities.indexOf(Math.min(...xVelocities))];
  assert(
    returnFlowX > 1 && returnFlowX < 3,
    `${label}: the strongest return flow is away from the side walls (at x = ${returnFlowX})`,
  );
  checkValue(label, "nodal mean u", mean(xVelocities), testCase.expectedMeanU);
  checkValue(label, "nodal mean v", mean(yVelocities), testCase.expectedMeanV);

  const pressureNodes = solution.length - 2 * totalNodesVelocity;
  assert(
    pressureNodes === testCase.expectedPressureNodes,
    `${label}: number of pressure nodes: expected ${testCase.expectedPressureNodes}, got ${pressureNodes}`,
  );

  // The structured mesh is symmetric about x = maxX / 2, and so is the Stokes flow: u(x, y) = u(maxX - x, y)
  // and v(x, y) = -v(maxX - x, y). A corner of the lid that leaks through a side wall breaks this symmetry
  if (testCase.mesh?.width) {
    const { nodesXCoordinates, nodesYCoordinates } = nodesCoordinates;
    const nodeKey = (x, y) => `${x.toFixed(9)},${y.toFixed(9)}`;
    const nodeIndices = new Map(nodesXCoordinates.map((x, i) => [nodeKey(x, nodesYCoordinates[i]), i]));
    let asymmetry = 0;
    nodesXCoordinates.forEach((x, i) => {
      const mirror = nodeIndices.get(nodeKey(testCase.mesh.width - x, nodesYCoordinates[i]));
      asymmetry = Math.max(
        asymmetry,
        Math.abs(xVelocities[i] - xVelocities[mirror]),
        Math.abs(yVelocities[i] + yVelocities[mirror]),
      );
    });
    assert(
      asymmetry < SYMMETRY_TOLERANCE,
      `${label}: velocity is mirror-symmetric about x = ${
        testCase.mesh.width / 2
      }, largest deviation ${asymmetry.toExponential(3)} (tolerance ${SYMMETRY_TOLERANCE})`,
    );
  }

  // Named fields (one value per mesh node) match the solution vector
  const fieldsMatch =
    fields.u.every((u, i) => u === xVelocities[i]) &&
    fields.v.every((v, i) => v === yVelocities[i]) &&
    fields.velocityMagnitude.every(
      (magnitude, i) => magnitude === Math.hypot(xVelocities[i], yVelocities[i]),
    );
  assert(fieldsMatch, `${label}: fields u, v and velocityMagnitude match the solution vector`);
  const solvedPressures = new Set(solution.slice(2 * totalNodesVelocity));
  const pressureNodesInField = Array.from(fields.p).filter((p) => solvedPressures.has(p)).length;
  assert(
    fields.p.length === totalNodesVelocity &&
      fields.p.every(Number.isFinite) &&
      pressureNodesInField >= testCase.expectedPressureNodes,
    `${label}: field p has a finite value at every node and holds the solved corner pressures`,
  );

  // A viscosity μ leaves the velocity unchanged and scales the pressure by μ
  const meshConfig = await getMeshSource(testCase);
  const maxPressure = Math.max(...fields.p.map(Math.abs));
  for (const [viscosityLabel, viscosity] of [
    ["viscosity 2.5", 2.5],
    ["viscosity (x, y) => 2.5", (x, y) => 2.5],
  ]) {
    const { fields: scaledFields } = runSimulation(meshConfig, { coefficientFunctions: { viscosity } });
    const velocityUnchanged = scaledFields.u.every((u, i) => Math.abs(u - fields.u[i]) < 1e-10);
    const pressureScaled = scaledFields.p.every(
      (p, i) => Math.abs(p - 2.5 * fields.p[i]) < 1e-10 * 2.5 * maxPressure,
    );
    assert(
      velocityUnchanged && pressureScaled,
      `${label}: ${viscosityLabel} leaves the velocity unchanged and scales the pressure by 2.5`,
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
