/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2026 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

/**
/**
 * Unit tests for graded divisions, `{ count, ratio, symmetric }` instead of a number of elements (#262):
 *  - Lengths: the last element over the first is the ratio and neighbours differ by one factor; symmetric
 *    elements mirror each other, with an even and an odd count; the middle node of a quadratic element stays in the
 *    middle of its sides, also in a skewed quadrilateral; a ratio of 1 gives the mesh of a plain number
 *  - Blocks: shared edges match from both sides, whatever corner each block starts from and in both directions;
 *    other gradings on the two sides are refused, naming the edges
 *  - Solve: the linear temperature in a wall is exact; a boundary layer has a smaller error than with as many even
 *    elements, in 1D and 2D; the deflection of a beam is exact at its nodes; evaluateSolution finds the elements
 *  - Config: the divisions go through JSON
 *  - Errors (INVALID_INPUT): a count, a ratio or a symmetric out of range, an unknown setting
 *
 * Run: node tests/unit/gradedMesh.test.js (or npm test)
 */

import { FEAScriptModel } from "../../src/FEAScript.js";
import { generateLineMesh, generateQuadrilateralMesh } from "../../src/mesh/structuredMesh.js";
import { evaluateSolution } from "../../src/visualization/solutionEvaluation.js";
import { FEAScriptError } from "../../src/utilities/errors.js";
import { basicLog, errorLog, logSystem } from "../../src/utilities/logging.js";

basicLog("");
basicLog("================================");
basicLog("Unit tests: graded divisions");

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

const expectError = (label, run, ...texts) => {
  try {
    quiet(run);
    assert(false, `${label}: throws INVALID_INPUT`);
  } catch (error) {
    assert(
      error instanceof FEAScriptError &&
        error.code === "INVALID_INPUT" &&
        texts.every((text) => error.message.includes(text)),
      `${label}: throws INVALID_INPUT saying "${texts.join('" and "')}" (got ${error.message})`,
    );
  }
};

const near = (a, b, tolerance = 1e-12) => Math.abs(a - b) <= tolerance * Math.max(1, Math.abs(b));
const line = (divisions, elementOrder = "linear", length = 1) =>
  quiet(() => generateLineMesh(length, { divisions, elementOrder })).nodesXCoordinates;
const quadrilaterals = (geometry, options) => quiet(() => generateQuadrilateralMesh(geometry, options));
const lengthsOf = (x) => x.slice(1).map((value, i) => value - x[i]);
/** Function to give the different values of a list, sorted, with rounding differences left out */
const distinct = (values) =>
  [...values].sort((a, b) => a - b).filter((value, i, sorted) => i === 0 || value - sorted[i - 1] > 1e-10);

// ───────────────────────────── Lengths ─────────────────────────────

basicLog("");
basicLog("--- Lengths of the elements ---");

for (const [count, ratio] of [
  [10, 5],
  [7, 0.2],
  [2, 3],
  [40, 1000],
]) {
  const x = line({ count, ratio }, "linear", 2.5);
  const lengths = lengthsOf(x);
  const factor = ratio ** (1 / (count - 1));
  assert(
    x.length === count + 1 &&
      x[0] === 0 &&
      x[count] === 2.5 &&
      near(lengths[count - 1] / lengths[0], ratio, 1e-9),
    `${count} elements with ratio ${ratio}: the last over the first is ${lengths[count - 1] / lengths[0]}`,
  );
  assert(
    lengths.slice(1).every((length, i) => near(length / lengths[i], factor, 1e-9)),
    `${count} elements with ratio ${ratio}: each is ${factor.toFixed(4)} times the one before it`,
  );
}
for (const count of [3, 8, 9]) {
  for (const ratio of [6, 1 / 6]) {
    const lengths = lengthsOf(line({ count, ratio, symmetric: true }));
    const middle = lengths[Math.floor(count / 2)];
    assert(
      lengths.every((length, i) => near(length, lengths[count - 1 - i])) &&
        near(middle / lengths[0], ratio, 1e-9),
      `${count} symmetric elements: they mirror each other, and the middle over the ends is ${
        middle / lengths[0]
      }`,
    );
  }
}
{
  const linear = line({ count: 6, ratio: 4 });
  const quadratic = line({ count: 6, ratio: 4 }, "quadratic");
  assert(
    quadratic.length === 13 &&
      linear.every((x, i) => x === quadratic[2 * i]) &&
      linear.slice(1).every((x, i) => near(quadratic[2 * i + 1], (x + linear[i]) / 2)),
    "a line of quadratic elements has the ends of the linear ones, and its middle nodes in the middle",
  );
}
{
  // A skewed quadrilateral: the middle node of every side, and the center, of each 9-node element
  const {
    nodesXCoordinates: X,
    nodesYCoordinates: Y,
    nodalNumbering,
  } = quadrilaterals(
    {
      shape: [
        [0, 0],
        [4, 0.5],
        [3, 2],
        [0.5, 1.5],
      ],
    },
    {
      elementOrder: "quadratic",
      divisions: [
        { count: 5, ratio: 8 },
        { count: 4, ratio: 3, symmetric: true },
      ],
    },
  );
  const triples = [
    [0, 1, 2],
    [6, 7, 8],
    [0, 3, 6],
    [2, 5, 8],
    [1, 4, 7],
    [3, 4, 5],
  ];
  assert(
    nodalNumbering.every((element) =>
      triples.every(([a, m, b]) =>
        [X, Y].every((C) => near(C[element[m] - 1], (C[element[a] - 1] + C[element[b] - 1]) / 2)),
      ),
    ),
    "quadratic quadrilaterals keep their middle nodes in the middle of each side",
  );
}
{
  const geometry = { rectangle: [4, 2] };
  const mesh = quadrilaterals(geometry, { divisions: [{ count: 4, ratio: 8 }, 2] });
  const [x, y] = [distinct(mesh.nodesXCoordinates), distinct(mesh.nodesYCoordinates)];
  assert(
    x.length === 5 && near(lengthsOf(x)[3] / lengthsOf(x)[0], 8, 1e-9) && y.join() === "0,1,2",
    `one direction can be graded and the other even (x ${x.map((value) => value.toFixed(3)).join(", ")})`,
  );
  // Without a grading the mesh is the one of the plain numbers, to the last bit
  const plain = quadrilaterals(geometry, { divisions: [7, 1] });
  for (const divisions of [
    [{ count: 7 }, { count: 1, ratio: 5 }],
    [{ count: 7, ratio: 1, symmetric: true }, 1],
  ]) {
    const same = quadrilaterals(geometry, { divisions });
    assert(
      ["nodesXCoordinates", "nodesYCoordinates"].every((key) =>
        same[key].every((value, i) => value === plain[key][i]),
      ),
      `${JSON.stringify(divisions)} is the mesh of [7, 1]`,
    );
  }
  assert(
    line({ count: 7, ratio: 1 }).join() === line(7).join(),
    "a line with ratio 1 is the mesh of its count",
  );
}

// ───────────────────────────── Blocks ─────────────────────────────

basicLog("");
basicLog("--- Blocks ---");

const temperature = (value) => ({ type: "constantTemperature", temperature: value });
const A = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
];
const B = [
  [1, 0],
  [3, 0],
  [3, 1],
  [1, 1],
];
{
  // B from each of its corners, in both directions. Its y divisions must run along the shared edge as those of A do
  let checked = 0;
  for (const points of [B, [...B].reverse()]) {
    for (let start = 0; start < 4; start++) {
      const block = [0, 1, 2, 3].map((i) => points[(start + i) % 4]);
      // The first edge of the block and its last, from its first corner
      const alongX = block[0][1] === block[1][1];
      const upwards = block[0][1] === 0;
      const rightwards = block[0][0] === 1;
      const y = { count: 5, ratio: upwards ? 4 : 1 / 4 };
      const x = { count: 3, ratio: rightwards ? 2 : 1 / 2 };
      const mesh = quadrilaterals(
        { blocks: [A, block] },
        {
          divisions: [[2, { count: 5, ratio: 4 }], alongX ? [x, y] : [y, x]],
        },
      );
      const ys = lengthsOf(distinct(mesh.nodesYCoordinates));
      const xs = lengthsOf(distinct(mesh.nodesXCoordinates));
      if (
        mesh.nodesXCoordinates.length === 36 &&
        mesh.nodalNumbering.length === 25 &&
        ys.length === 5 &&
        near(ys[4] / ys[0], 4, 1e-9) &&
        xs.length === 5 &&
        near(xs[4] / xs[2], 2, 1e-9)
      ) {
        checked++;
      }
      expectError(
        `block from corner (${block[0]}) with the ratio the other way`,
        () =>
          generateQuadrilateralMesh(
            { blocks: [A, block] },
            {
              divisions: [
                [2, { count: 5, ratio: 4 }],
                alongX ? [x, { ...y, ratio: 1 / y.ratio }] : [{ ...y, ratio: 1 / y.ratio }, x],
              ],
            },
          ),
        "the edge of blocks[1] from",
        "the edge of blocks[0] from",
        "in this direction to match",
      );
    }
  }
  assert(
    checked === 8,
    `the shared edge matches for each first corner and direction of a block (${checked} of 8)`,
  );
}
expectError(
  "a graded edge against an even one",
  () =>
    generateQuadrilateralMesh(
      { blocks: [A, B] },
      {
        divisions: [
          [2, { count: 5, ratio: 4 }],
          [2, 5],
        ],
      },
    ),
  "has even elements, but it needs ratio",
);
expectError(
  "a symmetric edge against one that is not",
  () =>
    generateQuadrilateralMesh(
      { blocks: [A, B] },
      {
        divisions: [
          [2, { count: 5, ratio: 4, symmetric: true }],
          [2, { count: 5, ratio: 4 }],
        ],
      },
    ),
  "it needs symmetric elements of ratio 4",
);
{
  // A ring of eight blocks around a square hole: chains that close on themselves, and a grading that crosses four
  // blocks. The same grading for every block, as all start at their lower left corner
  const blocks = [];
  for (const i of [0, 1, 2]) {
    for (const j of [0, 1, 2]) {
      if (i === 1 && j === 1) continue;
      blocks.push([
        [i, j],
        [i + 1, j],
        [i + 1, j + 1],
        [i, j + 1],
      ]);
    }
  }
  const divisions = [
    { count: 4, ratio: 3, symmetric: true },
    { count: 3, ratio: 0.5 },
  ];
  const mesh = quadrilaterals({ blocks }, { elementOrder: "quadratic", divisions });
  const counts = [3 * 8 + 1, 3 * 6 + 1];
  assert(
    distinct(mesh.nodesXCoordinates).length === counts[0] &&
      distinct(mesh.nodesYCoordinates).length === counts[1] &&
      mesh.nodesXCoordinates.length === counts[0] * counts[1] - 7 * 5,
    `one pair of graded divisions for a ring of eight blocks (${mesh.nodesXCoordinates.length} nodes)`,
  );
}

// ───────────────────────────── Solve ─────────────────────────────

basicLog("");
basicLog("--- Solve ---");

/** Function to solve a config with the direct solver */
const solve = (config) =>
  quiet(() => new FEAScriptModel({ solver: { method: "lusolve" }, ...config }).solve());
const largest = (values) => values.reduce((max, value) => Math.max(max, Math.abs(value)), 0);

for (const elementOrder of ["linear", "quadratic"]) {
  const wall = {
    model: "heatConduction",
    boundaryConditions: { left: temperature(400), right: temperature(300) },
  };
  const exact = (x) => 400 - 50 * x; // 2 m wide
  const graded = { count: 6, ratio: 20 };
  for (const [label, geometry, divisions] of [
    ["line", { line: 2 }, graded],
    ["rectangle", { rectangle: [2, 1] }, [graded, { count: 4, ratio: 0.1, symmetric: true }]],
    [
      "two blocks",
      {
        blocks: [
          {
            start: [0, 0],
            boundaries: [{ to: [1.2, 0] }, { to: [0.8, 1] }, { to: [0, 1] }, { name: "left" }],
          },
          {
            start: [2, 1],
            boundaries: [{ to: [0.8, 1] }, { to: [1.2, 0] }, { to: [2, 0] }, { name: "right" }],
          },
        ],
      },
      [
        [graded, { count: 4, ratio: 5 }],
        [3, { count: 4, ratio: 1 / 5 }],
      ],
    ],
  ]) {
    const { fields, mesh } = solve({ ...wall, geometry, meshConfig: { elementOrder, divisions } });
    const error = largest(fields.temperature.map((value, i) => value - exact(mesh.nodes.x[i])));
    assert(
      error < 1e-9,
      `${elementOrder}, ${label}: the linear temperature is exact (${error.toExponential(2)})`,
    );
  }

  // A boundary layer at the right end, u = expm1(50 x) / expm1(50): advection-diffusion in 1D, u'' = 50 u', and heat
  // conduction in 2D with the source that gives it
  const peclet = 50;
  const layer = (x) => Math.expm1(peclet * x) / Math.expm1(peclet);
  const problems = {
    "1D": (divisions) => ({
      model: "generalFormPDE",
      coefficients: { A: 1, B: -peclet, C: 0, D: 0 },
      geometry: { line: 1 },
      meshConfig: { elementOrder, divisions },
      boundaryConditions: {
        left: { type: "constantValue", value: 0 },
        right: { type: "constantValue", value: 1 },
      },
    }),
    "2D": (divisions) => ({
      model: "heatConduction",
      coefficients: { heatSource: (x) => (-(peclet ** 2) * Math.exp(peclet * x)) / Math.expm1(peclet) },
      geometry: { rectangle: [1, 0.2] },
      meshConfig: { elementOrder, divisions: [divisions, 2] },
      boundaryConditions: { left: temperature(0), right: temperature(1) },
    }),
  };
  for (const [label, problem] of Object.entries(problems)) {
    // The largest error at the nodes, and in 2D between them too, where linear elements are at their worst
    const errorWith = (divisions) =>
      quiet(() => {
        const model = new FEAScriptModel({ solver: { method: "lusolve" }, ...problem(divisions) });
        const result = model.solve();
        const { x } = result.mesh.nodes;
        if (label === "1D") return largest(result.fields.u.map((value, i) => value - layer(x[i])));
        const points = Array.from({ length: 1001 }, (_, i) => [i / 1000, 0.07]);
        const values = Array.from(evaluateSolution(model, result, points));
        return largest(values.map((value, i) => value - layer(points[i][0])));
      });
    const [even, graded] = [errorWith(20), errorWith({ count: 20, ratio: 1 / 20 })];
    assert(
      graded < even / 4,
      `${label} ${elementOrder}: 20 graded elements in a boundary layer, error ${graded.toExponential(
        2,
      )}, even ones ${even.toExponential(2)}`,
    );
  }

  // A cantilever with a tip load: the deflection of a beam element is exact at its nodes, x² (3 L - x) P / (6 EI)
  const { fields, mesh } = solve({
    model: "eulerBernoulliBeam",
    coefficients: { EI: 1e5 },
    geometry: { line: 4 },
    meshConfig: { elementOrder: "linear", divisions: { count: 5, ratio: 7 } },
    boundaryConditions: { 1: { type: "fixed" }, 6: { type: "force", force: -1000 } },
  });
  const deflection = (x) => (-1000 * x * x * (12 - x)) / 6e5;
  const beamError = largest(fields.w.map((w, i) => w - deflection(mesh.nodes.x[i])));
  if (elementOrder === "linear") {
    assert(
      beamError < 1e-12,
      `a beam of graded elements is exact at its nodes (${beamError.toExponential(2)})`,
    );
  }
}

{
  // The config object, through JSON
  const model = quiet(
    () =>
      new FEAScriptModel({
        model: "heatConduction",
        geometry: { rectangle: [2, 1] },
        meshConfig: {
          divisions: [
            { count: 6, ratio: 3 },
            { count: 4, ratio: 2, symmetric: true },
          ],
        },
        boundaryConditions: { left: temperature(1), top: temperature(0) },
      }),
  );
  const config = JSON.parse(JSON.stringify(quiet(() => model.toConfig({ json: true }))));
  const [first, again] = quiet(() => [model.solve(), new FEAScriptModel(config).solve()]);
  assert(
    config.meshConfig.divisions[1].symmetric === true &&
      again.fields.temperature.every((value, i) => value === first.fields.temperature[i]),
    "graded divisions go through JSON in the config and give the same result",
  );
}

// ───────────────────────────── Errors ─────────────────────────────

basicLog("");
basicLog("--- Errors ---");

for (const [divisions, ...texts] of [
  [{ ratio: 2 }, "divisions.count must be a positive integer"],
  [{ count: 2.5, ratio: 2 }, "divisions.count must be a positive integer"],
  [{ count: 4, ratio: 0 }, "divisions.ratio must be a number from 0.000001 to 1000000"],
  [{ count: 4, ratio: -2 }, "divisions.ratio must be"],
  [{ count: 4, ratio: "2" }, "divisions.ratio must be"],
  [{ count: 4, ratio: NaN }, "divisions.ratio must be"],
  [{ count: 4, ratio: 1e7 }, "divisions.ratio must be"],
  [{ count: 4, ratio: 2, symmetric: 1 }, "divisions.symmetric must be true or false"],
  [{ count: 4, growth: 2 }, "Unknown setting growth of divisions. Settings: count, ratio, symmetric."],
  [{ count: 0, ratio: 0 }, "divisions.count", "divisions.ratio"],
  [null, "divisions must be a positive integer; got null. For graded elements, give { count, ratio }."],
  [[4], "divisions must be a positive integer"],
]) {
  expectError(`line, ${JSON.stringify(divisions)}`, () => generateLineMesh(1, { divisions }), ...texts);
}
expectError(
  "rectangle, the second entry",
  () => generateQuadrilateralMesh({ rectangle: [1, 1] }, { divisions: [2, { count: 3, ratio: 0 }] }),
  "divisions[1].ratio must be",
);
expectError(
  "rectangle, one grading for both directions",
  () => generateQuadrilateralMesh({ rectangle: [1, 1] }, { divisions: { count: 3, ratio: 2 } }),
  "divisions must be [nx, ny]",
);
expectError(
  "blocks, an entry of the second block",
  () =>
    generateQuadrilateralMesh(
      { blocks: [A, B] },
      {
        divisions: [
          [2, 2],
          [{ count: 2, ratio: 0 }, 2],
        ],
      },
    ),
  "divisions[1][0].ratio must be",
);

basicLog("");
if (failed > 0) {
  errorLog(`${passed} passed, ${failed} failed.`);
} else {
  basicLog(`${passed} passed, ${failed} failed.`);
}
basicLog("================================");
if (failed > 0) process.exit(1);
