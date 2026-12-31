/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2027 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

/**
 * Unit tests for the algebraic multigrid preconditioner of the PCG solver ("amg")
 *
 * CSR helpers:
 *  - The product and the transpose of small matrices match the dense ones, and the transpose has sorted columns
 *
 * The preconditioner:
 *  - Symmetric and positive: u · M⁻¹v = v · M⁻¹u and u · M⁻¹u > 0
 *  - A system of at most 200 unknowns has one level, solved exactly, so PCG takes one iteration
 *  - A diagonal matrix, which cannot be coarsened, has one level and is solved
 *  - The levels do not depend on the scale of the matrix, from 1e-40 to 1e20
 *  - A singular matrix (no fixed value) throws UNSUPPORTED_SOLVER, with one level and with several
 *
 * Models, against "lusolve":
 *  - Heat conduction in 2D, on linear and quadratic quadrilaterals and triangles, with stretched elements, with a
 *    conductivity that jumps by 1,000 and with a small one
 *  - The linear and the nonlinear general form PDE in 1D
 *  - The iterations stay below a limit as the mesh is refined, while those of IC(0) grow
 *  - The levels are in result.info.multigrid, which is null for the other preconditioners
 *  - solveAsync() gives the result of solve()
 *  - The Euler-Bernoulli beam throws UNSUPPORTED_SOLVER, and a PDE with advection falls back to "lusolve"
 */

// Internal imports
import { FEAScriptModel } from "../../src/FEAScript.js";
import { multiplyCsr, transposeCsr } from "../../src/linalg/csr.js";
import { SparseMatrix } from "../../src/linalg/sparseMatrix.js";
import { createMultigrid } from "../../src/solvers/multigrid.js";
import { pcgSolver } from "../../src/solvers/pcgSolver.js";
import { FEAScriptError } from "../../src/utilities/errors.js";
import { basicLog, errorLog, logSystem } from "../../src/utilities/logging.js";

basicLog("");
basicLog("================================");
basicLog("Unit tests: the algebraic multigrid preconditioner");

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

function failureOf(run) {
  try {
    run();
    return null;
  } catch (error) {
    return error;
  }
}

const largestDifference = (a, b) =>
  a.reduce((largest, value, i) => Math.max(largest, Math.abs(value - b[i])), 0);

// The 5-point Laplacian on a side × side grid of unknowns, times a scale. With fixed = false its rows sum to zero, as
// without a fixed value on any boundary, and the matrix is singular
function laplacian(side, { scale = 1, fixed = true } = {}) {
  const matrix = new SparseMatrix(side * side);
  for (let row = 0; row < side; row++) {
    for (let column = 0; column < side; column++) {
      const i = row * side + column;
      let neighbors = 0;
      for (const [r, c] of [
        [row, column - 1],
        [row, column + 1],
        [row - 1, column],
        [row + 1, column],
      ]) {
        if (r < 0 || r >= side || c < 0 || c >= side) continue;
        matrix.setValue(i, r * side + c, -scale);
        neighbors++;
      }
      matrix.setValue(i, i, (fixed ? 4 : neighbors) * scale);
    }
  }
  return matrix;
}

// CSR helpers
{
  basicLog("");
  basicLog("[CSR helpers]");

  const a = [
    [2, 0, -1],
    [0, 0, 3],
    [1, 4, 0],
    [0, 0, 0],
  ];
  const b = [
    [0, 5],
    [1, 0],
    [-2, 7],
  ];
  const toCsr = (dense) => {
    const csr = { rowPointers: [0], columnIndices: [], values: [] };
    for (const row of dense) {
      row.forEach((value, j) => {
        if (value === 0) return;
        csr.columnIndices.push(j);
        csr.values.push(value);
      });
      csr.rowPointers.push(csr.values.length);
    }
    return csr;
  };
  const toDense = ({ rowPointers, columnIndices, values }, columnCount) =>
    Array.from({ length: rowPointers.length - 1 }, (_, i) => {
      const row = new Array(columnCount).fill(0);
      for (let k = rowPointers[i]; k < rowPointers[i + 1]; k++) row[columnIndices[k]] += values[k];
      return row;
    });
  const product = a.map((row) => [0, 1].map((j) => row.reduce((sum, value, k) => sum + value * b[k][j], 0)));
  assert(
    JSON.stringify(toDense(multiplyCsr(toCsr(a), toCsr(b), 2), 2)) === JSON.stringify(product),
    "multiplyCsr gives the dense product",
  );
  const transposed = transposeCsr(toCsr(a), 3);
  assert(
    JSON.stringify(toDense(transposed, 4)) === JSON.stringify([0, 1, 2].map((j) => a.map((row) => row[j]))) &&
      Array.from(transposed.columnIndices).join() === "0,2,2,0,1",
    "transposeCsr gives the dense transpose, with sorted columns",
  );
}

// The preconditioner
{
  basicLog("");
  basicLog("[Preconditioner]");

  const side = 40;
  const n = side * side;
  const matrix = laplacian(side);
  const apply = createMultigrid(matrix.toCSR(), n);
  const dot = (a, b) => a.reduce((sum, value, i) => sum + value * b[i], 0);
  const u = Float64Array.from({ length: n }, (_, i) => Math.sin(3 * i + 1));
  const v = Float64Array.from({ length: n }, (_, i) => Math.cos(i * i));
  const applied = (vector) => {
    const result = new Float64Array(n);
    apply(vector, result);
    return result;
  };
  const uMv = dot(u, applied(v));
  const vMu = dot(v, applied(u));
  assert(
    apply.levelSizes.length > 1 && Math.abs(uMv - vMu) < 1e-12 * Math.sqrt(dot(u, u) * dot(v, v)),
    `u · M⁻¹v = v · M⁻¹u with ${apply.levelSizes.length} levels (difference ${Math.abs(
      uMv - vMu,
    ).toExponential(3)})`,
  );
  assert(dot(u, applied(u)) > 0 && dot(v, applied(v)) > 0, "u · M⁻¹u is positive");

  const solve = (system, b) =>
    pcgSolver(system, b, new Float64Array(b.length), {
      maxIterations: 500,
      tolerance: 1e-12,
      preconditioner: "amg",
    });
  const smallSide = 14;
  const small = solve(laplacian(smallSide), v.slice(0, smallSide * smallSide));
  assert(
    small.converged && small.iterations === 1 && small.multigrid.unknowns.join() === "196",
    `196 unknowns: one level, solved exactly in one iteration (got ${small.iterations})`,
  );

  const diagonal = new SparseMatrix(300);
  for (let i = 0; i < 300; i++) diagonal.setValue(i, i, 1 + i);
  const uncoupled = solve(diagonal, new Float64Array(300).fill(1));
  assert(
    uncoupled.converged &&
      uncoupled.multigrid.unknowns.join() === "300" &&
      uncoupled.solutionVector.every((value, i) => Math.abs(value * (1 + i) - 1) < 1e-12),
    "A diagonal matrix cannot be coarsened: one level, solved by smoothing",
  );

  const levels = apply.levelSizes.join();
  for (const scale of [1e-40, 1e20]) {
    const scaled = solve(laplacian(side, { scale }), u);
    assert(
      scaled.converged && scaled.multigrid.unknowns.join() === levels,
      `Matrix times ${scale}: the same levels, ${levels} (${scaled.iterations} iterations)`,
    );
  }

  for (const singularSide of [10, side]) {
    const failure = failureOf(() =>
      createMultigrid(laplacian(singularSide, { fixed: false }).toCSR(), singularSide * singularSide),
    );
    assert(
      failure instanceof FEAScriptError &&
        failure.code === "UNSUPPORTED_SOLVER" &&
        failure.message.includes("no fixed value"),
      `${singularSide * singularSide} unknowns, singular: UNSUPPORTED_SOLVER (got ${failure?.message})`,
    );
  }
}

// Models
logSystem("none");
const results = [];
const check = (condition, message) => results.push([condition, message]);
{
  const amg = { method: "pcg", preconditioner: "amg", tolerance: 1e-12 };
  const heat = (meshConfig, { rectangle = [4, 2], thermalConductivity = 1, h = 1 } = {}) => ({
    model: "heatConduction",
    coefficients: { thermalConductivity },
    geometry: { rectangle },
    meshConfig,
    boundaryConditions: {
      bottom: { type: "constantTemperature", temperature: 200 },
      top: { type: "convection", h, ambientTemperature: 20 },
      left: { type: "symmetry" },
      right: { type: "convection", h, ambientTemperature: 20 },
    },
  });
  const mesh = (elementOrder, ...divisions) => ({ elements: "quadrilaterals", elementOrder, divisions });
  const solve = (config, solver) => new FEAScriptModel({ ...config, solver }).solve();
  const jump = (x, y) => (x > 1 && x < 2 && y > 0.5 && y < 1.5 ? 1000 : 1);

  const pde = (B, options = {}) => ({
    model: "generalFormPDE",
    coefficients: { A: "1 + x", B, C: -1, D: 1 },
    geometry: { line: 1 },
    meshConfig: { elementOrder: "quadratic", divisions: 300 },
    boundaryConditions: { left: { type: "constantValue", value: 1 }, right: { type: "zeroGradient" } },
    ...options,
  });

  const cases = [
    ["linear quadrilaterals", heat(mesh("linear", 40, 20))],
    ["quadratic quadrilaterals", heat(mesh("quadratic", 20, 10))],
    ["linear triangles", heat({ elements: "triangles", elementOrder: "linear", size: 0.12 })],
    ["quadratic triangles", heat({ elements: "triangles", elementOrder: "quadratic", size: 0.24 })],
    ["linear elements stretched 10:1", heat(mesh("linear", 40, 20), { rectangle: [40, 2] })],
    ["quadratic elements stretched 10:1", heat(mesh("quadratic", 20, 10), { rectangle: [40, 2] })],
    ["a conductivity jump of 1,000", heat(mesh("linear", 40, 20), { thermalConductivity: jump })],
    ["a conductivity of 1e-9", heat(mesh("linear", 40, 20), { thermalConductivity: 1e-9, h: 1e-9 })],
    ["linear general form PDE in 1D", pde(0)],
    [
      "nonlinear general form PDE in 1D",
      pde(0, { nonlinear: true, coefficients: { A: 1, B: 0, C: 0, D: "u * u", dDdu: "2 * u" } }),
    ],
  ];
  for (const [label, config] of cases) {
    const reference = solve(config, { method: "lusolve" });
    const result = solve(config, amg);
    const difference = largestDifference(result.solutionVector, reference.solutionVector);
    const levels = result.info.multigrid?.unknowns;
    check(
      difference < 1e-7 && levels?.length > 1 && levels[0] === result.solutionVector.length,
      `${label}: matches lusolve in ${
        result.info.iterations
      } iterations, levels ${levels} (largest difference ${difference.toExponential(3)})`,
    );
  }

  // The iterations hardly grow with the mesh; those of IC(0) double with each refinement
  for (const [elementOrder, limit] of [
    ["linear", 12],
    ["quadratic", 16],
  ]) {
    const scale = elementOrder === "linear" ? 2 : 1;
    const iterationsOf = (preconditioner) =>
      [1, 2, 4].map((refinement) => {
        const divisions = [40, 20].map((count) => count * refinement * scale);
        const solver = { method: "pcg", preconditioner };
        return solve(heat(mesh(elementOrder, ...divisions)), solver).info.iterations;
      });
    const multigrid = iterationsOf("amg");
    const cholesky = iterationsOf("ic0");
    check(
      multigrid.every((count) => count <= limit) && cholesky[2] > 3 * cholesky[0],
      `${elementOrder} elements, refined twice: ${multigrid.join(
        ", ",
      )} iterations, at most ${limit} (IC(0): ${cholesky.join(", ")})`,
    );
  }

  const plate = heat(mesh("linear", 40, 20));
  check(
    solve(plate, { method: "pcg" }).info.multigrid === null &&
      solve(plate, { method: "lusolve" }).info.multigrid === null &&
      solve(plate, { preconditioner: "amg" }).info.preconditioner === "amg",
    'result.info.multigrid is null for other solvers, and "amg" needs no method on heat conduction',
  );

  const once = solve(plate, amg);
  const awaited = await new FEAScriptModel({ ...plate, solver: amg }).solveAsync({ threads: 1 });
  check(
    awaited.solutionVector.every((value, i) => value === once.solutionVector[i]) &&
      awaited.info.multigrid.unknowns.join() === once.info.multigrid.unknowns.join(),
    "solveAsync() gives the result and the levels of solve()",
  );

  const beam = {
    model: "eulerBernoulliBeam",
    coefficients: { EI: 1, q: -1 },
    geometry: { line: 1 },
    meshConfig: { divisions: 10 },
    boundaryConditions: { 1: { type: "fixed" } },
  };
  for (const solver of [amg, { preconditioner: "amg" }]) {
    const failure = failureOf(() => solve(beam, solver));
    check(
      failure?.code === "UNSUPPORTED_SOLVER" && failure.message.includes('"amg" is not supported'),
      `Euler-Bernoulli beam with ${JSON.stringify(solver)}: UNSUPPORTED_SOLVER (got ${failure?.message})`,
    );
  }

  const advection = failureOf(() => solve(pde(5), amg));
  const fallback = solve(pde(5), { preconditioner: "amg" });
  check(
    advection?.code === "UNSUPPORTED_SOLVER" &&
      fallback.info.method === "lusolve" &&
      fallback.info.multigrid === null,
    'A PDE with advection: UNSUPPORTED_SOLVER with method "pcg", "lusolve" without a method',
  );
}
logSystem("basic");
basicLog("");
basicLog("[Models]");
for (const [condition, message] of results) assert(condition, message);

basicLog("");
if (failed > 0) {
  errorLog(`${passed} passed, ${failed} failed.`);
} else {
  basicLog(`${passed} passed, ${failed} failed.`);
}
basicLog("================================");
if (failed > 0) process.exit(1);
