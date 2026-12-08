<img src="https://feascript.github.io/FEAScript-website/assets/feascript-logo.png" width="80" alt="FEAScript logo">

# Unit Tests

This folder contains unit tests for individual FEAScript modules, including solvers, assemblers,
and utilities.

| Test file                    | Covers                                                                                                               |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `solvers.test.js`            | Jacobi solver convergence; sparse matrix assembly and CSR/CSC/dense conversion; sparse solver input; WebGPU check    |
| `model.test.js`              | Boundary condition input checks; solution format for every model and solver method; `FEAScriptWorker` options, start |
| `elements2D.test.js`         | Basis functions and quadrature rules of linear and quadratic quadrilaterals and triangles                            |
| `isoparametricMapping.test.js` | 1D and 2D isoparametric mapping: element length and area integration, mapped coordinates, physical basis derivatives, and constant Jacobian |
| `plotInterpolation.test.js`  | Point location and solution interpolation of the contour plot, for all 2D element types                              |
| `solutionEvaluation.test.js` | evaluateSolution: exact values, NaN outside the domain and in holes, a solve, fields, input errors                   |
| `gmshReader.test.js`         | Gmsh reader, including meshes with non-contiguous node tags (same nodes, connectivity, solution)                     |
| `triangleMesh.test.js`       | Triangle mesh generator: angles, areas, boundaries, holes, embedded points, quadratic nodes, small angles, a solve   |

Run all unit, regression, and verification tests from the repository root with:

```bash
npm test
```

Each unit test can also be run directly with:

```bash
node tests/unit/<test-file>.js
```
