/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2026 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

/**
 * Unit tests for multi-block quadrilateral meshes, a geometry `{ blocks }` meshed with elements:
 * "quadrilaterals" (#142):
 *  - Counts: an L-shape of three blocks has the nodes and elements of three grids, less the nodes of the two
 *    shared edges, for linear and quadratic elements
 *  - Conforming: every element side is either shared by two elements or on exactly one named boundary, and the
 *    boundaries hold the outer edges only
 *  - Names: an outer edge without a name is in "boundary"; the `{ name, points }` form names only the outer
 *    edges; a clockwise block gives the same mesh as its counter-clockwise form
 *  - Divisions: `size` gives each chain of edges the largest count of its edges; `divisions` as one pair or one
 *    pair per block
 *  - Solve: heat conduction with the linear exact solution u = x is reproduced at every node, on a stepped domain
 *    of three blocks and on two blocks with a slanted shared edge, for linear and quadratic elements; a rectangle
 *    split into two or four blocks gives the same mesh and solution as one rectangle; the config of the model goes
 *    through JSON and gives the same result
 *  - Errors (INVALID_INPUT): divisions that do not match along shared edges, a name on a shared edge, blocks that
 *    overlap, meet along part of an edge or at a point of an edge, are not joined, are not convex or have other
 *    than four corners; holes or points with blocks; triangles on blocks
 *
 * Run: node tests/unit/blockMesh.test.js (or npm test)
 */

import { FEAScriptModel } from "../../src/FEAScript.js";
import { generateQuadrilateralMesh } from "../../src/mesh/structuredMesh.js";
import { generateMesh } from "../../src/mesh/meshUtils.js";
import { FEAScriptError } from "../../src/utilities/errors.js";
import { basicLog, errorLog, logSystem } from "../../src/utilities/logging.js";

basicLog("");
basicLog("================================");
basicLog("Unit tests: multi-block quadrilateral meshes");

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

const quiet = (run) => {
  logSystem("none");
  try {
    return run();
  } finally {
    logSystem("basic");
  }
};

const expectError = (label, code, run, text) => {
  try {
    quiet(run);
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

// The local nodes of the four sides of a linear quadrilateral (0 bottom, 1 left, 2 top, 3 right): 1--3 over 0--2
const linearSides = [
  [0, 2],
  [0, 1],
  [1, 3],
  [2, 3],
];

/**
 * Function to check that a linear block mesh is conforming: each element side is shared by two elements or is
 * an outer side, listed in exactly one boundary
 */
function checkConforming(mesh, label) {
  const count = new Map();
  const key = (a, b) => (a < b ? `${a},${b}` : `${b},${a}`);
  mesh.nodalNumbering.forEach((element) =>
    linearSides.forEach(([a, b]) => {
      const k = key(element[a], element[b]);
      count.set(k, (count.get(k) ?? 0) + 1);
    }),
  );
  const listed = new Map();
  Object.values(mesh.boundaryElements).forEach((sides) =>
    sides.forEach(([element, side]) => {
      const [a, b] = linearSides[side];
      const k = key(mesh.nodalNumbering[element][a], mesh.nodalNumbering[element][b]);
      listed.set(k, (listed.get(k) ?? 0) + 1);
    }),
  );
  const outer = [...count].filter(([, n]) => n === 1).map(([k]) => k);
  assert(
    [...count.values()].every((n) => n === 1 || n === 2),
    `${label}: every element side belongs to one or two elements`,
  );
  assert(
    outer.length === listed.size && outer.every((k) => listed.get(k) === 1),
    `${label}: the boundaries hold exactly the outer sides, each once (${outer.length} outer sides, ${listed.size} listed)`,
  );
}

/**
 * Function to solve heat conduction with an optional heat source; without a source, fixed temperatures on the
 * vertical outer edges and no flux through the horizontal ones give the exact solution u = x. With the direct
 * solver, so that the comparisons test the mesh to rounding, not the tolerance of an iterative solver
 */
function solveHeat(geometry, meshConfig, conditions, heatSource = 0) {
  return quiet(() => {
    const model = new FEAScriptModel();
    model.setModelConfig("heatConduction", {
      coefficientFunctions: { heatSource },
      solver: { method: "lusolve" },
    });
    model.setGeometry(geometry);
    model.setMeshConfig({ elements: "quadrilaterals", ...meshConfig });
    Object.entries(conditions).forEach(([name, condition]) => model.addBoundaryCondition(name, condition));
    return { model, result: model.solve() };
  });
}
const maxErrorFromX = (result) =>
  result.fields.temperature.reduce((max, t, i) => Math.max(max, Math.abs(t - result.mesh.nodes.x[i])), 0);
const temperature = (value) => ({ type: "constantTemperature", temperature: value });
const insulated = { type: "symmetry" };

/** Function to split the 2 x 1 rectangle into equal blocks with only its outer edges named */
function rectangleBlocks(columns, rows) {
  const width = 2 / columns;
  const height = 1 / rows;
  return {
    blocks: Array.from({ length: columns * rows }, (_, index) => {
      const column = index % columns;
      const row = Math.floor(index / columns);
      const x0 = column * width;
      const x1 = (column + 1) * width;
      const y0 = row * height;
      const y1 = (row + 1) * height;
      return {
        start: [x0, y0],
        boundaries: [
          { ...(row === 0 ? { name: "bottom" } : {}), to: [x1, y0] },
          { ...(column === columns - 1 ? { name: "right" } : {}), to: [x1, y1] },
          { ...(row === rows - 1 ? { name: "top" } : {}), to: [x0, y1] },
          ...(column === 0 ? [{ name: "left" }] : [{}]),
        ],
      };
    }),
  };
}

/** Function to compare solved nodal results without relying on node numbering */
function compareRectangleSolutions(reference, candidate, label) {
  assert(
    candidate.mesh.nodalNumbering.length === reference.mesh.nodalNumbering.length,
    `${label}: both meshes have the same number of elements`,
  );
  const expectedBoundaries = reference.mesh.boundaryElements;
  const actualBoundaries = candidate.mesh.boundaryElements;
  assert(
    Object.keys(actualBoundaries).length === Object.keys(expectedBoundaries).length &&
      Object.entries(expectedBoundaries).every(
        ([name, sides]) => actualBoundaries[name]?.length === sides.length,
      ),
    `${label}: each named boundary has the same number of sides`,
  );
  const key = (value) => Math.round(value * 1e9);
  const sortedNodes = (result) =>
    result.mesh.nodes.x
      .map((x, index) => ({
        x,
        y: result.mesh.nodes.y[index],
        temperature: result.fields.temperature[index],
      }))
      .sort((a, b) => key(a.x) - key(b.x) || key(a.y) - key(b.y));
  const expected = sortedNodes(reference);
  const actual = sortedNodes(candidate);
  if (expected.length !== actual.length) {
    assert(
      false,
      `${label}: both meshes have the same number of nodes (${expected.length} and ${actual.length})`,
    );
    return;
  }
  const maxCoordinateError = expected.reduce(
    (max, point, index) =>
      Math.max(max, Math.abs(point.x - actual[index].x), Math.abs(point.y - actual[index].y)),
    0,
  );
  assert(
    maxCoordinateError < 1e-12,
    `${label}: node coordinates match after sorting (${maxCoordinateError.toExponential(2)})`,
  );
  if (maxCoordinateError >= 1e-12) return;
  const maxTemperatureDifference = expected.reduce(
    (max, point, index) => Math.max(max, Math.abs(point.temperature - actual[index].temperature)),
    0,
  );
  assert(
    maxTemperatureDifference < 1e-10,
    `${label}: nodal temperatures match (${maxTemperatureDifference.toExponential(2)})`,
  );
}

// ───────────────────────────── L-shape ─────────────────────────────

basicLog("");
basicLog("--- L-shape of three blocks ---");

// A step: the blocks A [0, 1] x [0, 1], B [1, 2] x [0, 1] and C [1, 2] x [1, 2]
const step = {
  blocks: [
    {
      start: [0, 0],
      boundaries: [
        { name: "bottom", to: [1, 0] },
        { to: [1, 1] },
        { name: "top", to: [0, 1] },
        { name: "left" },
      ],
    },
    {
      start: [1, 0],
      boundaries: [{ name: "bottom", to: [2, 0] }, { name: "right", to: [2, 1] }, { to: [1, 1] }, {}],
    },
    {
      start: [1, 1],
      boundaries: [
        { to: [2, 1] },
        { name: "right", to: [2, 2] },
        { name: "top", to: [1, 2] },
        { name: "step" },
      ],
    },
  ],
};

for (const [elementOrder, perBlock, perEdge] of [
  ["linear", 25, 5],
  ["quadratic", 81, 9],
]) {
  const mesh = quiet(() => generateQuadrilateralMesh(step, { elementOrder, size: 0.25 }));
  assert(
    mesh.nodesXCoordinates.length === 3 * perBlock - 2 * perEdge && mesh.nodalNumbering.length === 48,
    `${elementOrder}: 3 blocks of 4 x 4 elements, the nodes of 2 shared edges merged (${mesh.nodesXCoordinates.length} nodes, ${mesh.nodalNumbering.length} elements)`,
  );
  assert(
    Object.entries(mesh.boundaryElements)
      .map(([name, sides]) => `${name}:${sides.length}`)
      .sort()
      .join() === "bottom:8,left:4,right:8,step:4,top:8",
    `${elementOrder}: the outer edges, by name, and no shared edge`,
  );
}
checkConforming(
  quiet(() => generateQuadrilateralMesh(step, { size: 0.25 })),
  "L-shape",
);

// An option that the function does not take is refused, for blocks and for a single rectangle; the elements
// setting of a meshConfig is accepted when it matches
assert(
  quiet(() => generateQuadrilateralMesh(step, { elements: "quadrilaterals", size: 0.25 })).nodalNumbering
    .length === 48,
  'a meshConfig with elements: "quadrilaterals" is accepted',
);
for (const [label, geometry] of [
  ["blocks", step],
  ["a rectangle", { rectangle: [1, 1] }],
]) {
  for (const [options, text] of [
    [
      { devisions: [2, 2] },
      "Unknown option devisions. Options of generateQuadrilateralMesh: size, divisions, elementOrder.",
    ],
    [{ size: 0.25, minAngle: 30 }, "Unknown option minAngle."],
    [4, "The options of generateQuadrilateralMesh must be an object"],
    [
      { elements: "triangles", size: 0.25 },
      'generateQuadrilateralMesh makes quadrilaterals; got elements: "triangles"',
    ],
  ]) {
    expectError(
      `${label}, options ${JSON.stringify(options)}`,
      "INVALID_INPUT",
      () => generateQuadrilateralMesh(geometry, options),
      text,
    );
  }
}

for (const elementOrder of ["linear", "quadratic"]) {
  const { result } = solveHeat(
    step,
    { elementOrder, size: 0.25 },
    { left: temperature(0), step: temperature(1), right: temperature(2), top: insulated, bottom: insulated },
  );
  const error = maxErrorFromX(result);
  assert(
    error < 1e-12,
    `${elementOrder}: u = x on the L-shape at every node (max error ${error.toExponential(2)})`,
  );
}

// ───────────────────────────── Slanted shared edge ─────────────────────────────

basicLog("");
basicLog("--- Two blocks with a slanted shared edge ---");

const slanted = {
  blocks: [
    {
      start: [0, 0],
      boundaries: [
        { name: "bottom", to: [1.2, 0] },
        { to: [0.8, 1] },
        { name: "top", to: [0, 1] },
        { name: "left" },
      ],
    },
    {
      start: [1.2, 0],
      boundaries: [
        { name: "bottom", to: [2, 0] },
        { name: "right", to: [2, 1] },
        { name: "top", to: [0.8, 1] },
        {},
      ],
    },
  ],
};
const slantedConditions = { left: temperature(0), right: temperature(2), top: insulated, bottom: insulated };
for (const elementOrder of ["linear", "quadratic"]) {
  const { model, result } = solveHeat(
    slanted,
    {
      elementOrder,
      divisions: [
        [3, 4],
        [2, 4],
      ],
    },
    slantedConditions,
  );
  const error = maxErrorFromX(result);
  assert(error < 1e-12, `${elementOrder}: u = x at every node (max error ${error.toExponential(2)})`);
  assert(
    result.mesh.nodes.x.length === (elementOrder === "linear" ? 6 * 5 : 11 * 9),
    `${elementOrder}: 3 + 2 elements across, one shared column of nodes (${result.mesh.nodes.x.length} nodes)`,
  );
  if (elementOrder === "quadratic") {
    const config = JSON.parse(JSON.stringify(quiet(() => model.toConfig({ json: true }))));
    const again = quiet(() => new FEAScriptModel(config).solve());
    assert(
      again.fields.temperature.every((t, i) => t === result.fields.temperature[i]),
      "the config of the model goes through JSON and gives the same result",
    );
  }
}

// ───────────────────────────── Equivalent block partitions ─────────────────────────────

basicLog("");
basicLog("--- Equivalent rectangle meshes ---");

for (const elementOrder of ["linear", "quadratic"]) {
  const conditions = {
    left: temperature(0),
    right: temperature(2),
    top: insulated,
    bottom: insulated,
  };
  // A varying source makes the solution sensitive to assembly across block interfaces.
  const heatSource = (x, y) => 1 + x * y;
  const reference = solveHeat(
    { rectangle: [2, 1] },
    { elementOrder, divisions: [8, 4] },
    conditions,
    heatSource,
  ).result;
  const twoBlocks = solveHeat(
    rectangleBlocks(2, 1),
    {
      elementOrder,
      divisions: [
        [4, 4],
        [4, 4],
      ],
    },
    conditions,
    heatSource,
  ).result;
  const fourBlocks = solveHeat(
    rectangleBlocks(2, 2),
    {
      elementOrder,
      divisions: [
        [4, 2],
        [4, 2],
        [4, 2],
        [4, 2],
      ],
    },
    conditions,
    heatSource,
  ).result;
  compareRectangleSolutions(reference, twoBlocks, `${elementOrder}: one rectangle vs. two blocks`);
  compareRectangleSolutions(reference, fourBlocks, `${elementOrder}: one rectangle vs. four blocks`);
}

// ───────────────────────────── Names, orientation, divisions ─────────────────────────────

basicLog("");
basicLog("--- Names, orientation and divisions ---");

{
  // Plain lists: every outer edge in "boundary"; a { name, points } block names only its outer edges
  const mesh = quiet(() =>
    generateQuadrilateralMesh(
      {
        blocks: [
          [
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 1],
          ],
          {
            name: "wall",
            points: [
              [1, 0],
              [2, 0],
              [2, 1],
              [1, 1],
            ],
          },
        ],
      },
      { divisions: [2, 2] },
    ),
  );
  assert(
    mesh.boundaryElements.boundary.length === 6 && mesh.boundaryElements.wall.length === 6,
    `unnamed outer edges are in "boundary" and a named block names its outer edges only (${mesh.boundaryElements.boundary.length} and ${mesh.boundaryElements.wall.length} sides)`,
  );

  // A clockwise block: the same nodes as its counter-clockwise form
  const ccw = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ];
  const right = [
    [1, 0],
    [2, 0],
    [2, 1],
    [1, 1],
  ];
  const a = quiet(() => generateQuadrilateralMesh({ blocks: [ccw, right] }, { divisions: [3, 2] }));
  const b = quiet(() =>
    generateQuadrilateralMesh({ blocks: [ccw, right.slice().reverse()] }, { divisions: [3, 2] }),
  );
  const points = (mesh) =>
    mesh.nodesXCoordinates
      .map((x, i) => `${x.toFixed(12)},${mesh.nodesYCoordinates[i].toFixed(12)}`)
      .sort()
      .join(";");
  assert(points(a) === points(b), "a clockwise block gives the same nodes as its counter-clockwise form");

  // size: a chain of edges takes the largest count of its edges. Block A is 1 wide and B 3 wide; they share a
  // vertical edge of length 1, and the vertical edges of B are 1 long too, so both take 4 elements at size 0.25
  const sized = quiet(() =>
    generateQuadrilateralMesh(
      {
        blocks: [
          ccw,
          [
            [1, 0],
            [4, 0],
            [4, 1],
            [1, 1],
          ],
        ],
      },
      { size: 0.25 },
    ),
  );
  assert(
    sized.nodalNumbering.length === 4 * 4 + 12 * 4,
    `size: 4 x 4 and 12 x 4 elements (${sized.nodalNumbering.length} elements)`,
  );

  // Two blocks 1 wide and 2 high, side by side: 2 x 4 elements each at size 0.5
  const pair = quiet(() =>
    generateQuadrilateralMesh(
      {
        blocks: [
          [
            [0, 0],
            [1, 0],
            [1, 2],
            [0, 2],
          ],
          [
            [1, 0],
            [2, 0],
            [2, 2],
            [1, 2],
          ],
        ],
      },
      { size: 0.5 },
    ),
  );
  checkConforming(pair, "two blocks, size 0.5");
  assert(
    pair.nodalNumbering.length === 2 * 2 * 4,
    `2 x 4 elements in each block (${pair.nodalNumbering.length})`,
  );

  checkConforming(
    quiet(() =>
      generateMesh(step, {
        elements: "quadrilaterals",
        divisions: [
          [2, 3],
          [5, 3],
          [5, 4],
        ],
      }),
    ),
    "L-shape with one pair of divisions per block",
  );
}

// ───────────────────────────── Errors ─────────────────────────────

basicLog("");
basicLog("--- Errors ---");

const square = (x0, y0, w = 1, h = 1) => [
  [x0, y0],
  [x0 + w, y0],
  [x0 + w, y0 + h],
  [x0, y0 + h],
];
const mesh = (blocks, options = { divisions: [2, 2] }) => generateQuadrilateralMesh({ blocks }, options);

expectError(
  "divisions that differ along a shared edge",
  "INVALID_INPUT",
  () =>
    mesh([square(0, 0), square(1, 0)], {
      divisions: [
        [2, 2],
        [2, 3],
      ],
    }),
  "must have as many",
);
expectError(
  "divisions per block that do not match through the L-shape",
  "INVALID_INPUT",
  () =>
    generateQuadrilateralMesh(step, {
      divisions: [
        [2, 3],
        [2, 3],
        [3, 3],
      ],
    }),
  "must have as many",
);
expectError(
  "a list of divisions of the wrong length",
  "INVALID_INPUT",
  () => mesh([square(0, 0), square(1, 0)], { divisions: [[2, 2]] }),
  "one per block",
);
expectError(
  "divisions that are not positive integers",
  "INVALID_INPUT",
  () => mesh([square(0, 0), square(1, 0)], { divisions: [2, 0] }),
  "positive integer",
);
expectError(
  "a name on a shared edge",
  "INVALID_INPUT",
  () =>
    mesh([
      {
        start: [0, 0],
        boundaries: [
          { name: "a", to: [1, 0] },
          { name: "inner", to: [1, 1] },
          { name: "a", to: [0, 1] },
          { name: "a" },
        ],
      },
      square(1, 0),
    ]),
  "leave out its name",
);
expectError(
  "overlapping blocks",
  "INVALID_INPUT",
  () => mesh([square(0, 0), square(0.5, 0)]),
  "corner to corner",
);
expectError(
  "a block inside another",
  "INVALID_INPUT",
  () => mesh([square(0, 0, 3, 3), square(1, 1)]),
  "overlap",
);
expectError("the same block twice", "INVALID_INPUT", () => mesh([square(0, 0), square(0, 0)]), "overlap");
expectError(
  "blocks that meet along part of an edge",
  "INVALID_INPUT",
  () => mesh([square(0, 0, 1, 2), square(1, 0)]),
  "corner to corner",
);
expectError(
  "a corner on the middle of an edge",
  "INVALID_INPUT",
  () => mesh([square(0, 0, 2, 1), square(0.5, 1)]),
  "corner to corner",
);
expectError(
  "blocks that are not joined",
  "INVALID_INPUT",
  () => mesh([square(0, 0), square(2, 0)]),
  "shares no edge",
);
expectError(
  "blocks that only touch at a corner",
  "INVALID_INPUT",
  () => mesh([square(0, 0), square(1, 1)]),
  "shares no edge",
);
expectError(
  "a block that is not convex",
  "INVALID_INPUT",
  () =>
    mesh([
      [
        [0, 0],
        [2, 0],
        [0.5, 0.5],
        [0, 2],
      ],
    ]),
  "convex",
);
expectError(
  "a block of five corners",
  "INVALID_INPUT",
  () =>
    mesh([
      [
        [0, 0],
        [1, 0],
        [2, 1],
        [1, 2],
        [0, 1],
      ],
    ]),
  "exactly 4 corners",
);
expectError("no blocks", "INVALID_INPUT", () => mesh([]), "list of quadrilaterals");
expectError(
  "holes with blocks",
  "INVALID_INPUT",
  () =>
    generateQuadrilateralMesh(
      { blocks: [square(0, 0)], holes: [square(0.2, 0.2, 0.1, 0.1)] },
      { divisions: [2, 2] },
    ),
  "no holes",
);
expectError(
  "blocks with a shape",
  "INVALID_INPUT",
  () => generateQuadrilateralMesh({ blocks: [square(0, 0)], shape: square(0, 0) }, { divisions: [2, 2] }),
  "{ blocks }",
);
expectError(
  "triangles on blocks",
  "INVALID_INPUT",
  () => generateMesh({ blocks: [square(0, 0)] }, { elements: "triangles", size: 0.5 }),
  "quadrilaterals",
);
expectError(
  "size as a function on blocks",
  "INVALID_INPUT",
  () => mesh([square(0, 0)], { size: () => 0.5 }),
  "function of position",
);

basicLog("");
if (failed > 0) {
  errorLog(`${passed} passed, ${failed} failed.`);
} else {
  basicLog(`${passed} passed, ${failed} failed.`);
}
basicLog("================================");
if (failed > 0) process.exit(1);
