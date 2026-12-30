/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2027 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

// Import FEAScript library
import { FEAScriptModel, version } from "feascript";

console.log("FEAScript Version:", version);

// Problem data in SI units (the source gives inches and pounds, see README.md)
const width = 3.048; // m
const height = 4.064; // m
const edgeLoad = 1751.268; // N/m, pulling the right edge along x

// 1. Create the model and select the physics
const model = new FEAScriptModel();
model.setModelConfig("structuralPlate", {
  solver: { method: "lusolve" },
  coefficientFunctions: {
    E: (x, y) => 206.8427e9, // Young's modulus (Pa)
    nu: (x, y) => 0.25, // Poisson's ratio
    thickness: (x, y) => 9.144e-4, // Plate thickness (m)
  },
});

// 2. Define the mesh of the book by hand, since the mesh generator does not make a mesh as coarse as two triangles
//    3 ----- 2
//    | 1   / |
//    |   /   |
//    | /   0 |
//    0 ----- 1
// Reddy numbers the nodes and elements from 1 and FEAScript from 0, so each number is one less than in the book
model.setMesh({
  version: 1,
  dimension: 2,
  nodes: { x: [0, width, width, 0], y: [0, 0, height, height] },
  elementBlocks: [
    {
      type: "triangle",
      order: "linear",
      // The nodes of each triangle, 1-2-3 and 1-3-4 in the book. Their order gives the sides their numbers, so
      // boundaries must follow it: a mismatch gives wrong displacements without an error.
      // FEAScript runs around a triangle the other way, so setMesh turns both, sides included, and logs it
      connectivity: [
        [0, 1, 2],
        [0, 2, 3],
      ],
    },
  ],
  // The triangle edges on each boundary, as [element, side]. In a triangle with the nodes [a, b, c], side 0 is
  // the edge a-c, side 1 is a-b and side 2 is b-c
  boundaries: {
    bottom: { sides: [[0, 1]] }, // Element 0, edge between nodes 0 and 1
    right: { sides: [[0, 2]] }, // Element 0, edge between nodes 1 and 2
    top: { sides: [[1, 2]] }, // Element 1, edge between nodes 2 and 3
    left: { sides: [[1, 0]] }, // Element 1, edge between nodes 0 and 3
  },
});

// 3. Apply the boundary conditions
model.addBoundaryCondition("left", { type: "fixed" }); // Clamped edge
model.addBoundaryCondition("right", { type: "edgeLoad", px: edgeLoad, py: 0 }); // Uniform load
model.addBoundaryCondition("bottom", { type: "stressFree" });
model.addBoundaryCondition("top", { type: "stressFree" });

// 4. Solve
const { mesh, fields } = model.solve();

// 5. Print the results
const { x: nodesXCoordinates, y: nodesYCoordinates } = mesh.nodes;
console.log("\nNode |    x (m) |    y (m) | Displacement u (m) | Displacement v (m)");
console.log("-----|----------|----------|--------------------|--------------------");
for (let nodeIndex = 0; nodeIndex < nodesXCoordinates.length; nodeIndex++) {
  console.log(
    `  ${nodeIndex + 1}  | ${nodesXCoordinates[nodeIndex].toFixed(3).padStart(8)} | ${nodesYCoordinates[
      nodeIndex
    ]
      .toFixed(3)
      .padStart(8)} | ${fields.u[nodeIndex].toExponential(4).padStart(18)} | ${fields.v[nodeIndex]
      .toExponential(4)
      .padStart(18)}`,
  );
}
