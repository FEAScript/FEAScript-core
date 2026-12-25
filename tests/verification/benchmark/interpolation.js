/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2027 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

// Run with node tests/verification/benchmark/interpolation.js. No rendering backend required.
import { FEAScriptModel } from "../../../src/FEAScript.js";
import { prepareMesh } from "../../../src/mesh/meshUtils.js";
import { interpolateGrid } from "../../../src/visualization/solutionEvaluation.js";

const model = new FEAScriptModel();
model.setModelConfig("heatConduction");
model.setGeometry({ rectangle: [4, 2] });
model.setMeshConfig({ elements: "quadrilaterals", elementOrder: "linear", divisions: [80, 40] });
const { nodesXCoordinates, nodesYCoordinates } = prepareMesh(model);
const coordinates = { nodesXCoordinates, nodesYCoordinates };
console.time("Locate and interpolate the first field");
interpolateGrid(model, coordinates, nodesXCoordinates);
console.timeEnd("Locate and interpolate the first field");
console.time("Interpolate ten more fields");
for (let i = 0; i < 10; i++) interpolateGrid(model, coordinates, nodesYCoordinates);
console.timeEnd("Interpolate ten more fields");
