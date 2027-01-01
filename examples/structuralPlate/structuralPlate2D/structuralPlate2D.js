/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2027 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

// Steel plate, 2 m x 1 m and 10 mm thick, fixed along its left edge and pulled to the right along its right
// edge. Away from the fixed edge the stress is close to load / thickness, and the plate gets longer by about
// stress * width / E

// Import FEAScript library
import { FEAScriptModel, evaluateSolution, version } from "feascript";

console.log("FEAScript Version:", version);

const width = 2; // m
const height = 1; // m
const thickness = 0.01; // m
const youngsModulus = 200e9; // E (Pa)
const poissonsRatio = 0.3; // nu
const load = 100e3; // Pull on the right edge, per metre of edge (N/m)

// 1. Create the model and select the physics
const model = new FEAScriptModel();
model.setModelConfig("structuralPlate", {
  coefficientFunctions: { E: youngsModulus, nu: poissonsRatio, thickness },
});

// 2. Define the mesh
model.setGeometry({ rectangle: [width, height] });
model.setMeshConfig({ elements: "quadrilaterals", elementOrder: "linear", divisions: [16, 8] });

// 3. Apply the boundary conditions. The top and bottom edges are free, so they need none
model.addBoundaryCondition("left", { type: "fixed" });
model.addBoundaryCondition("right", { type: "edgeLoad", px: load, py: 0 });

// 4. Solve. The fields of the result have one value per mesh node: the displacements u and v, and the
// stresses sigmaX, sigmaY and sigmaXY
const result = model.solve();

// 5. Print the results in mm and MPa, next to the estimates
const valueAt = (field, x, y) => evaluateSolution(model, result, [[x, y]], { field })[0];
const stretch = valueAt("u", width, height / 2); // At the middle of the right edge (m)
const stress = valueAt("sigmaX", width / 2, height / 2); // At the centre of the plate (Pa)
const estimatedStress = load / thickness;
const estimatedStretch = (estimatedStress * width) / youngsModulus;
console.log(`Stretch: ${(stretch * 1e3).toFixed(4)} mm (estimate ${(estimatedStretch * 1e3).toFixed(4)} mm)`);
console.log(`Stress: ${(stress / 1e6).toFixed(2)} MPa (estimate ${(estimatedStress / 1e6).toFixed(2)} MPa)`);
