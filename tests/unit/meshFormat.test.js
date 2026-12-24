/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2027 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

/**
 * Unit tests for the common mesh format (meshFormat.js), which every mesher and reader returns:
 *  - Structured meshes: a line and a quadrilateral, linear and quadratic, have version, dimension, nodes,
 *    one element block, and boundaries keyed by name with their sides and nodes
 *  - Triangle meshes and Gmsh imports have the same structure after setMesh
 *  - The fields of FEAScript 0.4 agree with the common structure (nodes numbered from 1 against from 0)
 *  - A mesh in the common structure alone (built by hand, or saved as JSON and loaded back) solves, and gives the
 *    same result as the mesh it was saved from
 *  - A hand-built mesh object of FEAScript 0.4 gets the common structure
 *  - Elements that run the wrong way (clockwise, or towards smaller x), of every type, in both forms: turned, with
 *    the same solution as before, and without a change to the mesh of the caller
 *  - Errors: coordinates that are not finite numbers, nodes in no element, elements without area, a condition on a
 *    boundary without sides, nodes out of range, a wrong node count, a side off the elements, a set out of range, a later format
 *    version
 *    (INVALID_INPUT); a 3D mesh and mixed element blocks (UNSUPPORTED_MESH)
 *
 * Run: node tests/unit/meshFormat.test.js (or npm test)
 */

// External imports
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

// Internal imports
import { FEAScriptModel } from "../../src/FEAScript.js";
import { importGmshMesh } from "../../src/io/gmshReader.js";
import { readMesh } from "../../src/mesh/meshUtils.js";
import { MESH_FORMAT_VERSION } from "../../src/mesh/meshFormat.js";
import { generateLineMesh, generateQuadrilateralMesh } from "../../src/mesh/structuredMesh.js";
import { generateTriangleMesh } from "../../src/mesh/triangleMesh.js";
import { FEAScriptError } from "../../src/utilities/errors.js";
import { basicLog, errorLog } from "../../src/utilities/logging.js";

basicLog("");
basicLog("================================");
basicLog("Unit tests: common mesh format");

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

const expectError = (label, code, run, text) => {
  try {
    run();
    assert(false, `${label}: throws FEAScriptError ${code}`);
  } catch (error) {
    assert(
      error instanceof FEAScriptError && error.code === code && (!text || error.message.includes(text)),
      `${label}: throws FEAScriptError ${code}${text ? ` saying "${text}"` : ""} (got ${error.code ?? ""}: ${
        error.message
      })`,
    );
  }
};

// ───────────────────────────── Helpers ─────────────────────────────

const sameArray = (a, b) => a.length === b.length && a.every((value, i) => value === b[i]);

/**
 * Function to check that a mesh has the common structure and that its fields of 0.4 agree with it
 */
function checkStructure(label, mesh, { dimension, type, order, boundaries }) {
  const [block] = mesh.elementBlocks ?? [];
  assert(
    mesh.version === MESH_FORMAT_VERSION && mesh.dimension === dimension,
    `${label}: version ${MESH_FORMAT_VERSION}, dimension ${dimension}`,
  );
  assert(
    mesh.nodes.x === mesh.nodesXCoordinates &&
      mesh.nodes.z === null &&
      (dimension === 1 ? mesh.nodes.y === null : mesh.nodes.y === mesh.nodesYCoordinates),
    `${label}: nodes share the coordinate arrays, ${dimension === 1 ? "y and z" : "z"} null`,
  );
  assert(
    mesh.elementBlocks.length === 1 &&
      block.type === type &&
      block.order === order &&
      block.dimension === dimension,
    `${label}: one block of ${order} ${type} elements`,
  );
  assert(
    block.connectivity.length === mesh.nodalNumbering.length &&
      block.connectivity.every((element, i) =>
        sameArray(
          element,
          mesh.nodalNumbering[i].map((node) => node - 1),
        ),
      ),
    `${label}: the connectivity is the nodal numbering of 0.4, from 0`,
  );
  assert(
    sameArray(Object.keys(mesh.boundaries).sort(), [...boundaries].sort()),
    `${label}: boundaries ${boundaries.join(", ")}`,
  );
  const totalNodes = mesh.nodes.x.length;
  assert(
    Object.entries(mesh.boundaries).every(
      ([name, boundary]) =>
        boundary.dimension === dimension - 1 &&
        boundary.sides === mesh.boundaryElements[name] &&
        boundary.nodes.length > 0 &&
        boundary.nodes.every(
          (node, i) => node >= 0 && node < totalNodes && (i === 0 || node > boundary.nodes[i - 1]),
        ),
    ),
    `${label}: each boundary has dimension ${
      dimension - 1
    }, the sides of boundaryElements, and its nodes in order`,
  );
  assert(
    typeof mesh.nodeSets === "object" && typeof mesh.elementSets === "object",
    `${label}: nodeSets and elementSets`,
  );
}

// ───────────────────────────── Structured meshes ─────────────────────────────

basicLog("");
basicLog("--- Structured meshes ---");

for (const order of ["linear", "quadratic"]) {
  const line = generateLineMesh(2, { elementOrder: order, divisions: 4 });
  checkStructure(`line, ${order}`, line, {
    dimension: 1,
    type: "line",
    order,
    boundaries: ["left", "right"],
  });
  assert(
    sameArray(line.boundaries.left.nodes, [0]) &&
      sameArray(line.boundaries.right.nodes, [line.nodes.x.length - 1]),
    `line, ${order}: the boundary nodes are the end nodes`,
  );

  const rectangle = generateQuadrilateralMesh(
    { rectangle: [2, 1] },
    { elementOrder: order, divisions: [4, 2] },
  );
  checkStructure(`rectangle, ${order}`, rectangle, {
    dimension: 2,
    type: "quadrilateral",
    order,
    boundaries: ["bottom", "right", "top", "left"],
  });
  const nodesAlongX = order === "linear" ? 5 : 9;
  const nodesAlongY = order === "linear" ? 3 : 5;
  assert(
    rectangle.boundaries.bottom.nodes.length === nodesAlongX &&
      rectangle.boundaries.left.nodes.length === nodesAlongY &&
      rectangle.boundaries.bottom.nodes.every((node) => rectangle.nodes.y[node] === 0) &&
      rectangle.boundaries.right.nodes.every((node) => Math.abs(rectangle.nodes.x[node] - 2) < 1e-12),
    `rectangle, ${order}: ${nodesAlongX} nodes on the bottom, ${nodesAlongY} on the left, all on their side`,
  );
}

// ───────────────────────────── Triangle meshes and Gmsh ─────────────────────────────

basicLog("");
basicLog("--- Triangle meshes and Gmsh imports ---");

const square = {
  start: [0, 0],
  boundaries: [
    { name: "bottom", to: [1, 0] },
    { name: "right", to: [1, 1] },
    { name: "top", to: [0, 1] },
    { name: "left" },
  ],
};
for (const order of ["linear", "quadratic"]) {
  const triangles = readMesh(generateTriangleMesh({ shape: square }, { size: 0.25, elementOrder: order }));
  checkStructure(`triangles, ${order}`, triangles, {
    dimension: 2,
    type: "triangle",
    order,
    boundaries: ["bottom", "right", "top", "left"],
  });
  assert(
    triangles.boundaries.top.nodes.every((node) => Math.abs(triangles.nodes.y[node] - 1) < 1e-12),
    `triangles, ${order}: the nodes of "top" are at y = 1`,
  );
}

const meshesDirectory = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "meshes");
for (const [file, type, order] of [
  ["rect_quad_linear.msh", "quadrilateral", "linear"],
  ["rect_triang_quadratic.msh", "triangle", "quadratic"],
]) {
  const content = fs.readFileSync(path.join(meshesDirectory, file), "utf8");
  const imported = readMesh(await importGmshMesh({ text: async () => content }));
  assert(
    imported.dimension === 2 && imported.elementBlocks[0].type === type,
    `${file}: ${order} ${type} elements`,
  );
  checkStructure(file, imported, {
    dimension: 2,
    type,
    order,
    boundaries: Object.keys(imported.boundaryElements),
  });
}

// ───────────────────────────── A mesh in the common structure alone ─────────────────────────────

basicLog("");
basicLog("--- A mesh in the common structure alone ---");

/**
 * Function to solve heat conduction with T = 0 on "left", T = 1 on "right" and no flux on the other boundaries
 */
function solveHeat(mesh, insulated) {
  const model = new FEAScriptModel();
  model.setModelConfig("heatConduction", {
    solver: { method: "lusolve" },
    coefficientFunctions: { thermalConductivity: 1 },
  });
  model.setMesh(mesh);
  model.addBoundaryCondition("left", { type: "constantTemperature", temperature: 0 });
  model.addBoundaryCondition("right", { type: "constantTemperature", temperature: 1 });
  insulated.forEach((name) => model.addBoundaryCondition(name, { type: "symmetry" }));
  return model.solve();
}

// The unit square in two linear triangles, in the FEAScript node order (corners 0, 2, 1 counter-clockwise)
const handBuilt = () => ({
  version: 1,
  dimension: 2,
  nodes: {
    x: [0, 1, 1, 0],
    y: [0, 0, 1, 1],
    z: null,
  },
  elementBlocks: [
    {
      type: "triangle",
      order: "linear",
      dimension: 2,
      connectivity: [
        [0, 2, 1],
        [0, 3, 2],
      ],
    },
  ],
  boundaries: {
    left: { sides: [[1, 1]] },
    right: { sides: [[0, 2]] },
    walls: {
      sides: [
        [0, 0],
        [1, 2],
      ],
    },
  },
});

const fromHand = readMesh(handBuilt());
checkStructure("hand-built triangles", fromHand, {
  dimension: 2,
  type: "triangle",
  order: "linear",
  boundaries: ["left", "right", "walls"],
});
assert(
  sameArray(fromHand.boundaries.left.nodes, [0, 3]) &&
    sameArray(fromHand.boundaries.right.nodes, [1, 2]) &&
    sameArray(fromHand.boundaries.walls.nodes, [0, 1, 2, 3]),
  "hand-built triangles: the boundary nodes are found from the sides",
);
const handResult = solveHeat(handBuilt(), ["walls"]);
assert(
  handResult.solutionVector.every((temperature, i) => Math.abs(temperature - [0, 1, 1, 0][i]) < 1e-12),
  "hand-built triangles: heat conduction gives T = x",
);

// Save a generated mesh as JSON with the common structure only, load it back, and solve both
const generated = generateQuadrilateralMesh(
  { rectangle: [2, 1] },
  { elementOrder: "quadratic", divisions: [4, 2] },
);
const { version, dimension, nodes, elementBlocks, boundaries, nodeSets, elementSets } = generated;
const saved = JSON.stringify({ version, dimension, nodes, elementBlocks, boundaries, nodeSets, elementSets });
const loaded = JSON.parse(saved);
const generatedResult = solveHeat(generated, ["bottom", "top"]);
const loadedResult = solveHeat(loaded, ["bottom", "top"]);
assert(
  loadedResult.solutionVector.length === generatedResult.solutionVector.length &&
    loadedResult.solutionVector.every((temperature, i) => temperature === generatedResult.solutionVector[i]),
  "JSON round trip: the loaded mesh gives the same temperatures, bit for bit",
);

// A hand-built mesh object of FEAScript 0.4 gets the common structure, and is not changed itself
const old = {
  meshDimension: "1D",
  elementOrder: "linear",
  nodesXCoordinates: [0, 0.5, 1],
  nodalNumbering: [
    [1, 2],
    [2, 3],
  ],
  boundaryElements: { left: [[0, 0]], right: [[1, 1]] },
};
const fromOld = readMesh(old);
checkStructure("mesh object of 0.4", fromOld, {
  dimension: 1,
  type: "line",
  order: "linear",
  boundaries: ["left", "right"],
});
assert(old.elementBlocks === undefined, "mesh object of 0.4: the input is left unchanged");

// ───────────────────────────── Errors ─────────────────────────────

basicLog("");
basicLog("--- Errors ---");

const changed = (change) => {
  const mesh = handBuilt();
  change(mesh);
  return () => readMesh(mesh);
};
expectError(
  "node out of range",
  "INVALID_INPUT",
  changed((mesh) => (mesh.elementBlocks[0].connectivity[1] = [0, 4, 2])),
  "outside 0 to 3",
);
expectError(
  "wrong node count",
  "INVALID_INPUT",
  changed((mesh) => (mesh.elementBlocks[0].connectivity[0] = [0, 2])),
  "linear triangle elements have 3",
);
expectError(
  "side off the elements",
  "INVALID_INPUT",
  changed((mesh) => (mesh.boundaries.left.sides = [[2, 0]])),
  '"left"',
);
expectError(
  "node set out of range",
  "INVALID_INPUT",
  changed((mesh) => (mesh.nodeSets = { sensor: [4] })),
  'Node set "sensor"',
);
expectError(
  "element set out of range",
  "INVALID_INPUT",
  changed((mesh) => (mesh.elementSets = { steel: [0, 2] })),
  'Element set "steel"',
);
expectError(
  "unknown element type",
  "INVALID_INPUT",
  changed((mesh) => (mesh.elementBlocks[0].type = "pentagon")),
);
expectError(
  "later version",
  "INVALID_INPUT",
  changed((mesh) => (mesh.version = 2)),
  "Update FEAScript",
);
expectError(
  "3D mesh",
  "UNSUPPORTED_MESH",
  changed((mesh) => (mesh.dimension = 3)),
  "3D",
);
expectError(
  "mixed element blocks",
  "UNSUPPORTED_MESH",
  changed((mesh) => mesh.elementBlocks.push({ ...mesh.elementBlocks[0] })),
  "mixed element types",
);

basicLog("");
basicLog("[Elements that run the wrong way]");

// How to turn an element of each type and order, and its sides
const turnings = {
  line: { linear: [1, 0], quadratic: [2, 1, 0], sides: [1, 0] },
  triangle: { linear: [0, 2, 1], quadratic: [0, 3, 5, 1, 4, 2], sides: [1, 0, 2] },
  quadrilateral: { linear: [0, 2, 1, 3], quadratic: [0, 3, 6, 1, 4, 7, 2, 5, 8], sides: [1, 0, 3, 2] },
};
const solveOn = (mesh) => {
  const model = new FEAScriptModel();
  model.setModelConfig("heatConduction", { solver: { method: "lusolve" } });
  model.setMesh(mesh);
  model.addBoundaryCondition("left", { type: "constantTemperature", temperature: 0 });
  model.addBoundaryCondition("right", { type: "convection", h: 1, ambientTemperature: 100 });
  return model.solve().fields.temperature;
};
for (const order of ["linear", "quadratic"]) {
  const generated = {
    line: generateLineMesh(4, { elementOrder: order, divisions: 7 }),
    triangle: generateTriangleMesh({ rectangle: [4, 2] }, { elementOrder: order, size: 0.6 }),
    quadrilateral: generateQuadrilateralMesh(
      { rectangle: [4, 2] },
      { elementOrder: order, divisions: [5, 3] },
    ),
  };
  for (const [type, right] of Object.entries(generated)) {
    // Every third element the other way, with its sides
    const isTurned = (element) => element % 3 === 1;
    const connectivity = right.elementBlocks[0].connectivity.map((nodes, element) =>
      isTurned(element) ? turnings[type][order].map((local) => nodes[local]) : nodes,
    );
    const sides = Object.entries(right.boundaries).map(([name, boundary]) => [
      name,
      boundary.sides.map(([element, side]) => [
        element,
        isTurned(element) ? turnings[type].sides[side] : side,
      ]),
    ]);
    const common = {
      dimension: right.dimension,
      nodes: right.nodes,
      elementBlocks: [{ ...right.elementBlocks[0], connectivity }],
      boundaries: Object.fromEntries(sides.map(([name, pairs]) => [name, { sides: pairs }])),
    };
    const old = {
      nodesXCoordinates: right.nodesXCoordinates,
      nodesYCoordinates: right.nodesYCoordinates,
      nodalNumbering: connectivity.map((nodes) => nodes.map((node) => node + 1)),
      boundaryElements: Object.fromEntries(sides),
      meshDimension: right.meshDimension,
      elementOrder: order,
      elementShape: right.elementShape,
      totalNodesX: right.totalNodesX,
      totalNodesY: right.totalNodesY,
    };
    for (const [form, mesh] of Object.entries({ common, old })) {
      const before = JSON.stringify(mesh);
      assert(
        sameArray(solveOn(mesh), solveOn(right)) && JSON.stringify(mesh) === before,
        `${order} ${type}, ${form} form: the same solution, and the mesh given stays as it is`,
      );
    }
  }
}

basicLog("");
basicLog("[Input that gave a wrong result without an error]");

expectError(
  "a coordinate that was NaN before JSON",
  "INVALID_INPUT",
  changed((mesh) => (mesh.nodes.x[1] = null)),
  "node 1 has null",
);
expectError(
  "a node in no element",
  "INVALID_INPUT",
  changed((mesh) => {
    mesh.nodes.x.push(9);
    mesh.nodes.y?.push(9);
  }),
  "in no element",
);
expectError(
  "an element without area",
  "INVALID_INPUT",
  changed((mesh) => mesh.nodes.y.fill(0)),
  "has no area",
);
expectError(
  "a condition on a boundary without sides",
  "INVALID_INPUT",
  () => {
    const mesh = generateQuadrilateralMesh({ rectangle: [4, 2] }, { divisions: [2, 1] });
    const { dimension, nodes, elementBlocks, boundaries } = mesh;
    solveOn({ dimension, nodes, elementBlocks, boundaries: { ...boundaries, left: { sides: [] } } });
  },
  "has no element sides",
);

basicLog("");
if (failed > 0) {
  errorLog(`${passed} passed, ${failed} failed.`);
} else {
  basicLog(`${passed} passed, ${failed} failed.`);
}
basicLog("================================");
if (failed > 0) process.exit(1);
