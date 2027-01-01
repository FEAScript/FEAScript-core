/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2027 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

// FEAScript lite: a small build with no dependencies, for pages that embed a model (course pages, explainers,
// games, offline tools). It has the full API, for every model that runs on the frontal solver: heat conduction, the
// general-form PDE and front propagation, with the frontal (default), Jacobi, PCG and GMRES solvers (PCG for heat
// conduction and the general-form PDE). Creeping flow needs the LU solver, so it is left out with it; so is the
// Euler-Bernoulli beam, on which Jacobi diverges (PCG solves it, but lite does not offer the beam yet).
// Left out, each replaced by a stub that throws a FEAScriptError naming what to use instead:
//  - the mathjs LU solver ("lusolve"), and with it mathjs
//  - the WebGPU Jacobi solver ("jacobi-gpu", wgblas) and the web worker (FEAScriptWorker); solveBatch runs every run in the
//    calling thread
//  - the algebraic multigrid preconditioner of PCG ("amg"), about 6 KB, which pays off on large meshes
//  - the structural plate model
//  - the .inp and VTU readers of importMesh, about 30 KB; importMesh reads Gmsh files
//  - the VTK.js plots (plotSolution and plotInterpolatedSolution with Plotly stay)
// The files carry no "http://" or "https://" link, so pages with link checks (such as kidvo.eu games) can ship them
// as they are; the build fails if one is left.
// Run: npm run build:lite (npm run build runs it too)

import resolve from "@rollup/plugin-node-resolve";
import commonjs from "@rollup/plugin-commonjs";
import { minify } from "terser";
import { readFileSync } from "node:fs";

// The version of the banner of src/index.js, as in the full build's banner (rollup.config.js)
const source = readFileSync(new URL("./src/index.js", import.meta.url), "utf8");
const version = source.match(/^ \*  Version: (\S+) \|/m)?.[1];
if (!version) throw new Error("The version in the banner of src/index.js was not found");
const maxSize = 221 * 1024; // Bytes. The lite files are about 220 KB (0.5.0, with solveBatch, the PCG kernels, importMesh, the mesh checks and graded divisions); a much larger file means a dependency got in

const unsupported = (what, instead) =>
  `throw new FEAScriptError("UNSUPPORTED_SOLVER", ${JSON.stringify(
    `The lite build of FEAScript has no ${what}. ${instead}`,
  )});`;
const fullBuild = "Use the full build (feascript instead of feascript/lite) for it.";

const noReader = (name, format) => `
    import { FEAScriptError } from "../utilities/errors.js";
    export async function ${name}() {
      throw new FEAScriptError("UNSUPPORTED_MESH", ${JSON.stringify(
        `The lite build of FEAScript does not read ${format} files. ${fullBuild}`,
      )});
    }`;

// Source modules left out of lite, with the module that replaces each (keyed by the path under src/)
const stubs = {
  "solvers/mathjsLUSolver.js": `
    import { FEAScriptError } from "../utilities/errors.js";
    export function mathjsLUSolver() {
      ${unsupported(
        '"lusolve" solver',
        `Use "frontal", "jacobi", "pcg" or "gmres", or the full build for "lusolve".`,
      )}
    }`,
  "solvers/multigrid.js": `
    import { FEAScriptError } from "../utilities/errors.js";
    export function createMultigrid() {
      ${unsupported('"amg" preconditioner', `Use "ic0", "ssor" or "jacobi", or the full build for "amg".`)}
    }`,
  "solvers/webgpuAvailability.js": `
    import { FEAScriptError } from "../utilities/errors.js";
    export async function assertWebGPUAvailable() {
      ${unsupported(
        '"jacobi-gpu" solver',
        `Use "frontal", "jacobi", "pcg" or "gmres", or the full build for "jacobi-gpu".`,
      )}
    }`,
  "solvers/webgpuJacobiSolver.js": `
    import { FEAScriptError } from "../utilities/errors.js";
    export class WebGPUComputeEngine {
      constructor() { ${unsupported('"jacobi-gpu" solver', fullBuild)} }
    }`,
  "workers/worker.js": `
    import { FEAScriptError } from "../utilities/errors.js";
    export class FEAScriptWorker {
      constructor() { ${unsupported("web worker (FEAScriptWorker)", fullBuild)} }
    }`,
  // Batch runs: no workers, so solveBatch solves every run in the calling thread, with the same results
  "workers/batchPool.js": `
    import { FEAScriptError } from "../utilities/errors.js";
    export const workersAvailable = false;
    export async function logicalCores() { return 1; }
    export async function runBatchInWorkers() {
      throw new FEAScriptError("INTERNAL_ERROR", "The lite build of FEAScript has no workers.");
    }`,
  // One solve on several threads: no workers, so a threaded PCG solve runs on one thread, with the same result
  "workers/threadPool.js": `
    import { FEAScriptError } from "../utilities/errors.js";
    export function sharedMemoryAvailable() { return false; }
    export function terminateThreadPool() {}
    export async function runOnThreads() {
      throw new FEAScriptError("INTERNAL_ERROR", "The lite build of FEAScript has no workers.");
    }`,
  "physics/structuralPlate.js": `
    import { FEAScriptError } from "../utilities/errors.js";
    const noPlate = () => { ${unsupported("structural plate model", fullBuild)} };
    export const assembleStructuralPlateMat = noPlate, extractStructuralPlateFields = noPlate;`,
  "io/inpReader.js": noReader("readInpMesh", ".inp"),
  "io/vtuReader.js": noReader("readVtuMesh", "VTU"),
  "visualization/vtkPlot.js": `
    import { FEAScriptError } from "../utilities/errors.js";
    const noVtk = () => { ${unsupported("VTK.js plots", `Use plotSolution (Plotly), or the full build. `)} };
    export const plotSolutionVtk = noVtk, plotInterpolatedSolutionVtk = noVtk, createColorScale = noVtk,
      createContourLineOptions = noVtk, transformSolverOutputToVtkData = noVtk, transformSolverOutputToVTP = noVtk,
      transformSolverOutputToMLBuffers = noVtk;`,
};

// Changes to the sources for lite, per file under src/. Each must be found, so a change in the source stops the
// build here
const liteHint =
  " The lite build of FEAScript has the frontal, jacobi, pcg and gmres solvers only; the full build has them all.";
const modelPatches = [
  // The default solver, of a new model and of setConfig: lusolve is not in lite
  ['const defaultSolverMethod = "lusolve";', 'const defaultSolverMethod = "frontal";'],
  // and for the symmetric models too: the default "pcg" falls back to "lusolve", which lite does not have
  ['const symmetricDefaultSolverMethod = "pcg";', 'const symmetricDefaultSolverMethod = "frontal";'],
  // The solvers each model can use in lite, so a model or solver that lite leaves out fails before the mesh is built
  [
    '  heatConduction: ["lusolve", "jacobi", "frontal", "pcg", "gmres"],',
    '  heatConduction: ["jacobi", "frontal", "pcg", "gmres"],',
  ],
  [
    '  generalFormPDE: ["lusolve", "jacobi", "frontal", "pcg", "gmres"],',
    '  generalFormPDE: ["jacobi", "frontal", "pcg", "gmres"],',
  ],
  [
    '  frontPropagation: ["lusolve", "jacobi", "frontal", "gmres"],',
    '  frontPropagation: ["jacobi", "frontal", "gmres"],',
  ],
  [
    '  creepingFlow: ["lusolve"],\n  eulerBernoulliBeam: ["lusolve", "jacobi", "pcg", "gmres"],',
    "  creepingFlow: [],\n  eulerBernoulliBeam: [],",
  ],
  // The structural plate is not in lite: its stub says so, before the solver method is checked
  [
    "  validateSolverMethod() {\n    const { solverConfig, nonlinear } = this;\n",
    "  validateSolverMethod() {\n    const { solverConfig, nonlinear } = this;\n" +
      '    if (solverConfig === "structuralPlate") assembleStructuralPlateMat();\n',
  ],
  // The error for those says why
  ["      }${solverConfig}.${asyncHint}`,", "      }${solverConfig}.${asyncHint}" + liteHint + "`,"],
];
// The WebGPU compute engine: lite refuses "jacobi-gpu" in assertWebGPUAvailable, the line before, so the worker
// that would load src/workers/webgpuWorker.js is dead code. Removing it keeps every worker and "../" path out of
// lite, which pages that check their files for them (kidvo.eu) refuse
const solverPatches = [
  [
    /\n  const base = import\.meta\.url;\n[\s\S]*?\n  return \{ computeEngine, worker \};\n/,
    "\n  return { computeEngine: null, worker: null };\n",
  ],
];
const patches = { "FEAScript.js": modelPatches, "solvers/linearSystemSolver.js": solverPatches };

const liteSources = {
  name: "feascript-lite-sources",
  load(id) {
    const path = id.replace(/\\/g, "/");
    const key = Object.keys(stubs).find((k) => path.endsWith("/src/" + k));
    return key ? stubs[key] : null;
  },
  transform(code, id) {
    const path = id.replace(/\\/g, "/");
    const key = Object.keys(patches).find((k) => path.endsWith("/src/" + k));
    if (!key) return null;
    code = code.replace(/\r\n/g, "\n"); // The patches use "\n"; a Windows checkout can have "\r\n"
    for (const [from, to] of patches[key]) {
      const found = typeof from === "string" ? code.includes(from) : from.test(code);
      if (!found) this.error(`${key} has changed; review the lite patch: ${from}`);
      code = code.replace(from, to);
    }
    return { code, map: null };
  },
};

const banner =
  `/*! FEAScript ${version} lite (frontal, Jacobi, PCG and GMRES solvers, no dependencies) | feascript.com | MIT License` +
  ` (c) 2023-2027 FEAScript. Includes @stdlib code under the Apache-2.0 License. */`;

// Minifies each file, keeps each license header once (the @stdlib Apache-2.0 header is repeated in every module,
// about 20 KB in all), and writes every link without its scheme
const liteOutput = {
  name: "feascript-lite-output",
  async renderChunk(code, chunk, options) {
    const seen = new Set();
    const keepLicenseOnce = (_node, comment) => {
      if (!/@license|Apache/i.test(comment.value) || seen.has(comment.value)) return false;
      seen.add(comment.value);
      return true;
    };
    const minified = await minify(code, {
      module: options.format === "es",
      compress: { passes: 2 },
      mangle: true,
      format: { comments: keepLicenseOnce },
    });
    return { code: `${banner}\n${minified.code.replace(/https?:\/\//g, "")}\n`, map: null };
  },
  generateBundle(_options, bundle) {
    for (const file of Object.values(bundle)) {
      if (file.type !== "chunk") continue;
      const checks = [
        [/https?:\/\//, "a link with http:// or https://"],
        [/csAmd|typed-function/, "mathjs code"],
        [/wgblas/, "wgblas code"],
        [/\bimport\s*\(/, "a dynamic import"],
        [/\bnew Worker\b/, "a web worker"],
        [/\.\.\//, 'a "../" path'],
      ];
      for (const [pattern, what] of checks) {
        if (pattern.test(file.code)) this.error(`${file.fileName} contains ${what}`);
      }
      const size = Buffer.byteLength(file.code);
      if (size > maxSize) this.error(`${file.fileName} is ${size} bytes, over the lite limit of ${maxSize}`);
    }
  },
};

export default {
  input: "src/index.js",
  output: [
    { file: "dist/feascript-lite.esm.min.js", format: "esm" },
    { file: "dist/feascript-lite.umd.min.js", format: "umd", name: "FEAScript" },
  ],
  plugins: [liteSources, resolve({ browser: true, preferBuiltins: false }), commonjs(), liteOutput],
  onwarn(warning, warn) {
    if (warning.code !== "CIRCULAR_DEPENDENCY") warn(warning);
  },
};
