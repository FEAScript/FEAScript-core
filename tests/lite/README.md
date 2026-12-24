<img src="https://feascript.github.io/FEAScript-website/assets/feascript-logo.png" width="80" alt="FEAScript logo">

# Lite Build Test

## Purpose

This test checks the lite build: `dist/feascript-lite.esm.min.js` and `dist/feascript-lite.umd.min.js`, made by
`npm run build:lite` from [`rollup.lite.config.js`](../../rollup.lite.config.js). Lite is the full API without
mathjs, the WebGPU solver, the web worker and the vtk.js plots, for pages that embed a model.

## Checks

| Check                           | What it shows                                                                                                                                        |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Same solution as the full build | Heat conduction (default solver, Jacobi, quadrilaterals, triangles), the general-form PDE and front propagation, from the ES module and the UMD file |
| What lite leaves out            | Creeping flow, the beam, `"lusolve"`, `"jacobi-gpu"`, `FEAScriptWorker` and `plotSolutionVtk` throw `UNSUPPORTED_SOLVER`                             |
| Mesh import                     | `importMesh` reads a Gmsh mesh as the full build does, and `.inp` and VTU files throw `UNSUPPORTED_MESH`                                              |
| Exports and version             | Both files export the same names as the full build, and the same version                                                                             |
| Links and size                  | Neither file has an `http://` or `https://` link, a worker or a `../` path, and each is under 212 KB                                                 |

The browser side, a classic script tag on a page with a strict Content Security Policy, is checked by
[`tests/umd/lite.test.html`](../umd/lite.test.html) (`npm run test:browser`).

## How to run

From the repository root, after `npm run build` or `npm run build:lite`:

```bash
node tests/lite/lite.test.js
```

`npm test` runs it too. When the lite files are not built, it reports SKIP.
