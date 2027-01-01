/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2027 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

/**
 * Regression test for the 2D structural plate model (StructuralPlate)
 *
 * Solves Example 10.1 from J.N. Reddy, "An Introduction to the Finite Element Method", 2nd ed., McGraw-Hill, 1993,
 * and asserts:
 *   1) the mesh is the one of the book, two triangles split along the diagonal 1-3
 *   2) the assembled stiffness matrix and load vector against Eq. (10.45)
 *   3) the displacements against known-good baseline values and against Table 10.1
 *   4) global force and moment equilibrium of the resulting FE solution
 *   5) the displacements and stresses of every mesh of Table 10.2, on triangles and rectangles
 *   6) a uniform stress patch test, which every element type and order must reproduce exactly
 *   7) the stresses at the nodes: a stress that varies over the plate, and a plate of two materials
 *
 * The test takes the inches and pounds of the book with setUnits, so its numbers are those printed there
 *
 * Run: node tests/regression/structuralPlate/regression.test.js (or npm test)
 */

import { FEAScriptModel } from "../../../src/FEAScript.js";
import { generateMesh, prepareMesh } from "../../../src/mesh/meshUtils.js";
import {
  assembleStructuralPlateMat,
  extractStructuralPlateFields,
} from "../../../src/physics/structuralPlate.js";
import { basicLog, errorLog } from "../../../src/utilities/logging.js";

// Problem data of the book, in its units
const units = { length: "in", youngsModulus: "psi", distributedLoad: "lbf/in", stress: "psi" };
const width = 120; // in
const height = 160; // in
const plateThickness = 0.036; // in
const youngsModulus = 30e6; // psi
const poissonsRatio = 0.25;
const edgeLoad = 10; // lb/in

const coefficientFunctions = {
  E: (x, y) => youngsModulus,
  nu: (x, y) => poissonsRatio,
  thickness: (x, y) => plateThickness,
};

// Eq. (10.45): the equations of nodes 2 and 3, in lb/in and lb
const EXPECTED_MATRIX = [
  [93.0e4, -36.0e4, -16.2e4, 14.4e4],
  [-36.0e4, 72.0e4, 21.6e4, -43.2e4],
  [-16.2e4, 21.6e4, 93.0e4, 0.0],
  [14.4e4, -43.2e4, 0.0, 72.0e4],
];
const EXPECTED_LOADS = [800, 0, 800, 0];
const MATRIX_TOLERANCE = 1e-6; // lb/in and lb. The rounded values printed in the book are exact here

// Baseline displacements in inches (see README.md for derivation and verification)
const EXPECTED = {
  u2: 0.00112911143839,
  v2: 0.0001963672066765,
  u3: 0.001011291114384,
  v3: -0.0001080019636721,
};
const TOLERANCE = 4e-12;

// The two triangles of the book (Fig. 10.5), given by hand since the mesh generator does not make a mesh this
// coarse. Reddy numbers the nodes and elements from 1 and FEAScript from 0, so each number is one less than in the
// book
const bookMesh = {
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
};
const quadrilaterals = (divisions) => ({ elements: "quadrilaterals", elementOrder: "linear", divisions });

// The finer triangle meshes of the book: equal rectangles, each split along its diagonal 1-3 as in bookMesh. Also
// given by hand, since the mesh generator places the triangles its own way
function splitRectangles(divisions) {
  const nodes = { x: [], y: [] };
  for (let row = 0; row <= divisions; row++) {
    for (let column = 0; column <= divisions; column++) {
      nodes.x.push((width * column) / divisions);
      nodes.y.push((height * row) / divisions);
    }
  }

  const connectivity = [];
  const boundaries = { bottom: { sides: [] }, right: { sides: [] }, top: { sides: [] }, left: { sides: [] } };
  for (let row = 0; row < divisions; row++) {
    for (let column = 0; column < divisions; column++) {
      const bottomLeft = row * (divisions + 1) + column;
      const topLeft = bottomLeft + divisions + 1;
      const lowerTriangle = connectivity.length;
      const upperTriangle = lowerTriangle + 1;
      connectivity.push([bottomLeft, bottomLeft + 1, topLeft + 1], [bottomLeft, topLeft + 1, topLeft]);

      // The same sides as in bookMesh
      if (row === 0) boundaries.bottom.sides.push([lowerTriangle, 1]);
      if (column === divisions - 1) boundaries.right.sides.push([lowerTriangle, 2]);
      if (row === divisions - 1) boundaries.top.sides.push([upperTriangle, 2]);
      if (column === 0) boundaries.left.sides.push([upperTriangle, 0]);
    }
  }

  return {
    version: 1,
    dimension: 2,
    nodes,
    elementBlocks: [{ type: "triangle", order: "linear", connectivity }],
    boundaries,
  };
}

// Solves on a given mesh, or on the one generated from a meshConfig
function runSimulation({ mesh, meshConfig, coefficients = coefficientFunctions }) {
  const model = new FEAScriptModel();

  model.setModelConfig("structuralPlate", {
    solver: { method: "lusolve" },
    coefficientFunctions: coefficients,
  });
  model.setUnits(units);
  if (mesh) {
    model.setMesh(mesh);
  } else {
    model.setGeometry({ rectangle: [width, height] });
    model.setMeshConfig(meshConfig);
  }

  model.addBoundaryCondition("left", { type: "fixed" });
  model.addBoundaryCondition("right", { type: "edgeLoad", px: edgeLoad, py: 0 });

  return { model, result: model.solve() };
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
basicLog("Starting regression test for the 2D structural plate model...");

const { model, result } = runSimulation({ mesh: bookMesh });
const { solutionVector, fields } = result;
const meshData = prepareMesh(model);
const { nodesXCoordinates, nodesYCoordinates, nop } = meshData;

basicLog("");
basicLog("[1] Mesh of Example 10.1");

// Node numbers of the book: 1 bottom left, 2 bottom right, 3 top right, 4 top left
assert(
  Array.from(nodesXCoordinates).join() === [0, width, width, 0].join() &&
    Array.from(nodesYCoordinates).join() === [0, 0, height, height].join(),
  "the 4 nodes are at the corners, numbered as in the book",
);
assert(
  nop.length === 2 && nop.every((elementNodes) => elementNodes.includes(1) && elementNodes.includes(3)),
  `2 triangles share the diagonal 1-3, got elements ${JSON.stringify(nop)}`,
);

// Assemble without the support, as the book deletes the rows and columns of the fixed nodes 1 and 4. The assembly
// converts no units, so with the data in inches and pounds the matrix is in lb/in, as in the book
basicLog("");
basicLog("[2] Stiffness matrix and load vector of Eq. (10.45)");

const { jacobianMatrix: Kraw, residualVector: Fraw } = assembleStructuralPlateMat(
  meshData,
  { right: ["edgeLoad", edgeLoad, 0] },
  coefficientFunctions,
);
const denseMatrix = Kraw.toDense();
const freeDOFs = [2, 3, 4, 5]; // [U2, V2, U3, V3]

EXPECTED_MATRIX.forEach((expectedRow, i) => {
  const row = freeDOFs.map((freeDOF) => denseMatrix[freeDOFs[i]][freeDOF]);
  assert(
    row.every((value, j) => Math.abs(value - expectedRow[j]) < MATRIX_TOLERANCE),
    `row ${i + 1} of the matrix: expected [${expectedRow}] lb/in, got [${row}]`,
  );
});
const loads = freeDOFs.map((freeDOF) => Fraw[freeDOF]);
assert(
  loads.every((value, i) => Math.abs(value - EXPECTED_LOADS[i]) < MATRIX_TOLERANCE),
  `load vector: expected [${EXPECTED_LOADS}] lb, got [${loads}]`,
);

basicLog("");
basicLog("[3] Baseline displacement values");

const [u1, u2, u3, u4] = fields.u;
const [v1, v2, v3, v4] = fields.v;

assert(
  [u1, v1, u4, v4].every((value) => value === 0),
  "nodes 1 and 4 (fixed edge): zero displacement",
);
assert(Math.abs(u2 - EXPECTED.u2) < TOLERANCE, `u2: expected ${EXPECTED.u2}, got ${u2}`);
assert(Math.abs(v2 - EXPECTED.v2) < TOLERANCE, `v2: expected ${EXPECTED.v2}, got ${v2}`);
assert(Math.abs(u3 - EXPECTED.u3) < TOLERANCE, `u3: expected ${EXPECTED.u3}, got ${u3}`);
assert(Math.abs(v3 - EXPECTED.v3) < TOLERANCE, `v3: expected ${EXPECTED.v3}, got ${v3}`);

basicLog("");
basicLog("[3b] Named fields: displacements and stresses");

// The solution vector [u1, v1, u2, v2, ...] stays in SI units, as solved, and the fields are in inches
const INCH = 0.0254; // m
const splitsSolution = (field, offset) =>
  field.every((value, i) => Math.abs(value - solutionVector[2 * i + offset] / INCH) < TOLERANCE);
assert(splitsSolution(fields.u, 0), `field u: the u of the solution vector, got [${Array.from(fields.u)}]`);
assert(splitsSolution(fields.v, 1), `field v: the v of the solution vector, got [${Array.from(fields.v)}]`);
assert(
  Math.abs(fields.displacementMagnitude[1] - Math.sqrt(u2 ** 2 + v2 ** 2)) < TOLERANCE,
  `field displacementMagnitude: sqrt(u² + v²) at node 2, got ${fields.displacementMagnitude[1]}`,
);

// Node 2 is only in element 1 and node 4 only in element 2, so they have the stresses of that element. Nodes 1 and
// 3 are in both elements and have the average
for (const name of ["sigmaX", "sigmaY", "sigmaXY"]) {
  const [element1, element2] = result.elementStresses[name];
  const average = (element1 + element2) / 2;
  assert(
    [average, element1, average, element2].every((value, i) => Math.abs(fields[name][i] - value) < 1e-9),
    `field ${name}: element 1, element 2 or their average at each node, got [${Array.from(
      fields[name],
    )}] psi`,
  );
}

// The reactions at the fixed edge are what is left of K u - F, with the system assembled without the support
basicLog("");
basicLog("[4] Global force and moment equilibrium");

function matVec(matrix, vector) {
  return matrix.map((row) => row.reduce((sum, value, colIndex) => sum + value * vector[colIndex], 0));
}
const displacements = [u1, v1, u2, v2, u3, v3, u4, v4];
const reactions = matVec(denseMatrix, displacements).map((value, i) => value - Fraw[i]);
const [reactionX1, reactionY1] = reactions;
const [reactionX4, reactionY4] = reactions.slice(6);

const totalLoad = edgeLoad * height;
const sumForcesX = reactionX1 + reactionX4 + totalLoad;
const sumForcesY = reactionY1 + reactionY4;
// About node 1: a force along x at height y has the moment -y F. The load acts at mid-height
const sumMomentsAboutNode1 = -height * reactionX4 - (height / 2) * totalLoad;

const equilibriumTolerance = 1e-6;
assert(Math.abs(sumForcesX) < equilibriumTolerance, `Force equilibrium along x holds (sum=${sumForcesX})`);
assert(Math.abs(sumForcesY) < equilibriumTolerance, `Force equilibrium along y holds (sum=${sumForcesY})`);
assert(
  Math.abs(sumMomentsAboutNode1) < equilibriumTolerance,
  `Moment equilibrium about node 1 holds (sum=${sumMomentsAboutNode1})`,
);

basicLog("");
basicLog("[5] Displacements and stresses of Table 10.2");

// Displacements at the corner (120, 0) in, in 1e-4 in, and stresses in psi, each as [value, location in inches],
// with the digits printed in the book
const tableCases = [
  {
    label: "1 × 1 triangular",
    mesh: bookMesh,
    corner: { u: 11.291, v: 1.9637 },
    stresses: { sigmaX: [285.9, [80, 53.33]], sigmaY: [14.4, [80, 53.33]], sigmaXY: [10.8, [80, 53.33]] },
  },
  {
    label: "2 × 2 triangular",
    mesh: splitRectangles(2),
    corner: { u: 11.372, v: 2.1745 },
    stresses: { sigmaX: [279.7, [80, 53.33]], sigmaY: [69.36, [20, 53.33]], sigmaXY: [23.2, [40, 26.67]] },
  },
  {
    label: "4 × 4 triangular",
    mesh: splitRectangles(4),
    corner: { u: 11.284, v: 2.1255 },
    stresses: { sigmaX: [280.0, [80, 53.33]], sigmaY: [69.59, [10, 26.67]], sigmaXY: [35.93, [20, 13.33]] },
  },
  {
    label: "1 × 1 rectangular",
    meshConfig: quadrilaterals([1, 1]),
    corner: { u: 10.853, v: 2.3256 },
    stresses: { sigmaX: [277.8, [60, 80]], sigmaY: [25.84, [60, 80]], sigmaXY: [0.0, [60, 80]] },
  },
  {
    label: "2 × 2 rectangular",
    meshConfig: quadrilaterals([2, 2]),
    corner: { u: 11.078, v: 2.0212 },
    stresses: { sigmaX: [277.8, [30, 40]], sigmaY: [37.46, [30, 40]], sigmaXY: [13.23, [30, 40]] },
  },
  {
    label: "4 × 4 rectangular",
    meshConfig: quadrilaterals([4, 4]),
    corner: { u: 11.15, v: 2.0094 },
    stresses: { sigmaX: [280.4, [75, 60]], sigmaY: [49.74, [15, 60]], sigmaXY: [27.73, [15, 20]] },
  },
];
// Half of the last printed digit
const TABLE_TOLERANCE = { u: 5.1e-4, v: 5.1e-5, sigmaX: 5.1e-2, sigmaY: 5.1e-3, sigmaXY: 5.1e-3 };
const LOCATION_TOLERANCE = 5.1e-3; // in

// The index of the node or the element centre at a location. Without one there it is -1, so the checks fail with an
// undefined value
const findPosition = ({ x, y }, [locationX, locationY]) =>
  Array.from(x).findIndex(
    (value, i) =>
      Math.abs(value - locationX) < LOCATION_TOLERANCE && Math.abs(y[i] - locationY) < LOCATION_TOLERANCE,
  );

tableCases.forEach(({ label, mesh, meshConfig, corner, stresses }) => {
  const {
    mesh: tableMesh,
    fields: tableFields,
    elementStresses,
  } = runSimulation({ mesh, meshConfig }).result;
  const cornerIndex = findPosition(tableMesh.nodes, [width, 0]);

  Object.entries(corner).forEach(([name, expected]) => {
    const value = tableFields[name][cornerIndex] * 1e4;
    assert(
      Math.abs(value - expected) < TABLE_TOLERANCE[name],
      `${label}: ${name} expected ${expected}e-4 in, got ${value}e-4 in`,
    );
  });
  Object.entries(stresses).forEach(([name, [expected, location]]) => {
    const value = elementStresses[name][findPosition(elementStresses, location)];
    assert(
      Math.abs(value - expected) < TABLE_TOLERANCE[name],
      `${label}: ${name} at (${location.join(", ")}) in expected ${expected} psi, got ${value} psi`,
    );
  });
});

// Under a uniform stress the displacements are linear in x and y. The nodal forces K u of that exact solution
// must then balance the loads of the four edges at every node, so no support is needed. The stresses computed from
// it must be the given ones at every node and element centre
basicLog("");
basicLog("[6] Patch test: uniform stress");

const sigmaX = 3000; // psi
const sigmaY = -1000;
const sigmaXY = 2000;
const strainX = (sigmaX - poissonsRatio * sigmaY) / youngsModulus;
const strainY = (sigmaY - poissonsRatio * sigmaX) / youngsModulus;
const shearStrain = (sigmaXY * 2 * (1 + poissonsRatio)) / youngsModulus;

const patchBoundaryConditions = {
  right: ["edgeLoad", sigmaX * plateThickness, sigmaXY * plateThickness],
  left: ["edgeLoad", -sigmaX * plateThickness, -sigmaXY * plateThickness],
  top: ["edgeLoad", sigmaXY * plateThickness, sigmaY * plateThickness],
  bottom: ["edgeLoad", -sigmaXY * plateThickness, -sigmaY * plateThickness],
};
const PATCH_TOLERANCE = 1e-9; // Largest nodal imbalance and stress error, relative to the largest load and stress

// The largest difference between the stresses computed from given displacements and the exact ones, at all nodes and
// element centres
function largestStressError(meshData, displacements, exactStressesAt) {
  const { fields, elementStresses } = extractStructuralPlateFields(
    displacements,
    2,
    meshData,
    coefficientFunctions,
  );
  const errorsOf = (stresses, x, y) =>
    Array.from(x).flatMap((xValue, i) =>
      Object.entries(exactStressesAt(xValue, y[i])).map(([name, exact]) =>
        Math.abs(stresses[name][i] - exact),
      ),
    );
  return Math.max(
    ...errorsOf(fields, meshData.nodesXCoordinates, meshData.nodesYCoordinates),
    ...errorsOf(elementStresses, elementStresses.x, elementStresses.y),
  );
}

const patchMeshes = [
  { elements: "triangles", elementOrder: "linear", size: 40 },
  { elements: "triangles", elementOrder: "quadratic", size: 40 },
  { elements: "quadrilaterals", elementOrder: "linear", divisions: [3, 4] },
  { elements: "quadrilaterals", elementOrder: "quadratic", divisions: [3, 4] },
];

patchMeshes.forEach((meshConfig) => {
  const patchMeshData = prepareMesh({ mesh: generateMesh({ rectangle: [width, height] }, meshConfig) });
  const { jacobianMatrix, residualVector } = assembleStructuralPlateMat(
    patchMeshData,
    patchBoundaryConditions,
    coefficientFunctions,
  );

  const exactSolution = Array.from(patchMeshData.nodesXCoordinates).flatMap((x, i) => {
    const y = patchMeshData.nodesYCoordinates[i];
    return [strainX * x + shearStrain * y, strainY * y];
  });
  const nodalForces = matVec(jacobianMatrix.toDense(), exactSolution);
  const largestLoad = Math.max(...residualVector.map(Math.abs));
  const largestImbalance = Math.max(...nodalForces.map((force, i) => Math.abs(force - residualVector[i])));
  const patchError = largestImbalance / largestLoad;
  assert(
    patchError < PATCH_TOLERANCE,
    `${meshConfig.elementOrder} ${meshConfig.elements}: largest nodal imbalance ${patchError.toExponential(
      3,
    )} (tolerance ${PATCH_TOLERANCE})`,
  );

  const exactStresses = () => ({ sigmaX, sigmaY, sigmaXY });
  const stressError = largestStressError(patchMeshData, exactSolution, exactStresses) / sigmaX;
  assert(
    stressError < PATCH_TOLERANCE,
    `${meshConfig.elementOrder} ${meshConfig.elements}: largest stress error ${stressError.toExponential(
      3,
    )} (tolerance ${PATCH_TOLERANCE})`,
  );
});

// Quadratic elements reproduce displacements that are quadratic in x and y, whose stresses are linear. Each node
// has its own stress then, so this also checks that every node gets the stress of its own position
basicLog("");
basicLog("[7] Stresses at the nodes");

const bendingStress = (x, y) => ({ sigmaX: 50 * (y - height / 2), sigmaY: 0, sigmaXY: 0 }); // psi, zero at mid-height
const curvature = 50 / youngsModulus; // 1/in
const bendingDisplacement = (x, y) => [
  curvature * x * (y - height / 2),
  (-curvature * (x ** 2 + poissonsRatio * (y - height / 2) ** 2)) / 2,
];
// The stresses of an element are taken 1e-6 of the way from the node to the centre, so they are not exact here
const NODAL_STRESS_TOLERANCE = 1e-5; // Relative to the largest stress

patchMeshes
  .filter(({ elementOrder }) => elementOrder === "quadratic")
  .forEach((meshConfig) => {
    const bendingMeshData = prepareMesh({ mesh: generateMesh({ rectangle: [width, height] }, meshConfig) });
    const exactSolution = Array.from(bendingMeshData.nodesXCoordinates).flatMap((x, i) =>
      bendingDisplacement(x, bendingMeshData.nodesYCoordinates[i]),
    );
    const largestStress = bendingStress(0, height).sigmaX;
    const stressError = largestStressError(bendingMeshData, exactSolution, bendingStress) / largestStress;
    assert(
      stressError < NODAL_STRESS_TOLERANCE,
      `bending, quadratic ${meshConfig.elements}: largest stress error ${stressError.toExponential(
        3,
      )} (tolerance ${NODAL_STRESS_TOLERANCE})`,
    );
  });

// A plate of two materials that meet at mid-width, with nu = 0: the stress is load / thickness in both, so also at the
// nodes between them, where each element must take its own E
[{ meshConfig: quadrilaterals([2, 2]) }, { mesh: splitRectangles(2) }].forEach((meshOption) => {
  const { fields: jointFields } = runSimulation({
    ...meshOption,
    coefficients: {
      E: (x) => (x < width / 2 ? youngsModulus : youngsModulus / 3),
      nu: 0,
      thickness: plateThickness,
    },
  }).result;
  const expected = edgeLoad / plateThickness;
  const stressError = Math.max(...jointFields.sigmaX.map((value) => Math.abs(value - expected))) / expected;
  assert(
    stressError < PATCH_TOLERANCE,
    `two materials, ${
      meshOption.mesh ? "triangles" : "rectangles"
    }: sigmaX is load / thickness at every node, largest error ${stressError.toExponential(
      3,
    )} (tolerance ${PATCH_TOLERANCE})`,
  );
});

basicLog("");
if (failed > 0) {
  errorLog(`${passed} passed, ${failed} failed.`);
} else {
  basicLog(`${passed} passed, ${failed} failed.`);
}
basicLog("================================");
if (failed > 0) process.exit(1);
