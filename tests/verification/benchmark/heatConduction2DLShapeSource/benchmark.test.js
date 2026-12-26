/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2027 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

/**
 * Benchmark test for 2D steady-state heat conduction with a uniform source in an L-shaped domain
 *
 * The L-shaped domain of lshape.geo (a 0.8 m x 0.8 m square without its 0.4 m x 0.4 m bottom right
 * quarter) with k = 1 W/(m K), a uniform source of 1000 W/m3 and 0 degC on the whole boundary. The
 * temperature gradient is singular at the re-entrant corner (0.4, 0.4). The problem has no closed-form
 * solution, so the reference values come from another finite element library, scikit-fem (reference.py).
 *
 * The test solves on Gmsh meshes of 6-node triangles and 9-node quadrilaterals, refined at the corner,
 * and compares the temperature at (0.2, 0.6) and the integral of the temperature over the domain.
 *
 * Run: node tests/verification/benchmark/heatConduction2DLShapeSource/benchmark.test.js (or npm test)
 */

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { FEAScriptModel } from "../../../../src/FEAScript.js";
import { importGmshMesh } from "../../../../src/io/gmshReader.js";
import { prepareMesh } from "../../../../src/mesh/meshUtils.js";
import { BasisFunctions } from "../../../../src/elements/basisFunctions.js";
import { NumericalIntegration } from "../../../../src/elements/numericalIntegration.js";
import {
  getIntegrationPoints2D,
  performIsoparametricMapping2D,
} from "../../../../src/elements/isoparametricMapping.js";
import { evaluateSolution } from "../../../../src/visualization/solutionEvaluation.js";
import { basicLog, errorLog } from "../../../../src/utilities/logging.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const meshesDirectory = path.join(__dirname, "../../../meshes");

// scikit-fem 10.0.2, extrapolated from uniform grids of up to 98 304 P2 triangles (reference.py)
const REFERENCE_TEMPERATURE = 20.96847; // degC, at (0.2, 0.6)
const REFERENCE_INTEGRAL = 5.48034; // degC m2
const RELATIVE_TOLERANCE = 1e-3;

// Integral of a nodal field over the mesh, with the basis functions and the integration rule of the elements
function integrate(model, nodalValues) {
  const { nop, nodesXCoordinates, nodesYCoordinates, elementOrder, elementShape } = prepareMesh(model);
  const settings = { meshDimension: "2D", elementOrder, elementShape };
  const { gaussPoints, gaussWeights } = new NumericalIntegration(settings).getGaussPointsAndWeights();
  const basisFunctions = new BasisFunctions(settings);
  let integral = 0;
  for (const [ksi, eta, weight] of getIntegrationPoints2D(gaussPoints, gaussWeights, elementShape)) {
    const reference = basisFunctions.getBasisFunctions(ksi, eta);
    for (const elementNodes of nop) {
      const nodes = Array.from(elementNodes, (node) => node - 1);
      const { detJacobian } = performIsoparametricMapping2D({
        ...reference,
        nodesXCoordinates,
        nodesYCoordinates,
        localToGlobalMap: nodes,
        nodesPerElement: nodes.length,
      });
      const value = nodes.reduce((sum, node, i) => sum + nodalValues[node] * reference.basisFunction[i], 0);
      integral += weight * detJacobian * value;
    }
  }
  return integral;
}

async function runSimulation(meshFile) {
  const meshContent = fs.readFileSync(path.join(meshesDirectory, meshFile), "utf8");

  const model = new FEAScriptModel();
  model.setModelConfig("heatConduction", {
    solver: { method: "lusolve" },
    coefficientFunctions: { thermalConductivity: 1, heatSource: 1000 },
  });
  model.setMesh(await importGmshMesh({ text: async () => meshContent }));
  // The three names of lshape.geo cover the whole boundary
  for (const boundary of ["left", "right", "insulated"]) {
    model.addBoundaryCondition(boundary, { type: "constantTemperature", temperature: 0 });
  }

  const result = model.solve();
  return {
    temperature: evaluateSolution(model, result, [[0.2, 0.6]])[0],
    integral: integrate(model, result.solutionVector),
  };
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
basicLog("Starting benchmark test for 2D heat conduction with a source in an L-shaped domain...");

for (const [label, meshFile] of [
  ["P2 triangles", "lshape_triang_quadratic.msh"],
  ["Q2 quadrilaterals", "lshape_quad_quadratic.msh"],
]) {
  const { temperature, integral } = await runSimulation(meshFile);
  checkValue(`${label}: temperature at (0.2, 0.6)`, temperature, REFERENCE_TEMPERATURE, RELATIVE_TOLERANCE);
  checkValue(`${label}: integral of the temperature`, integral, REFERENCE_INTEGRAL, RELATIVE_TOLERANCE);
}

basicLog("");
if (failed > 0) {
  errorLog(`${passed} passed, ${failed} failed.`);
} else {
  basicLog(`${passed} passed, ${failed} failed.`);
}
basicLog("================================");
if (failed > 0) process.exit(1);
