<img src="https://feascript.github.io/FEAScript-website/assets/feascript-logo.png" width="80" alt="FEAScript logo">

# Unit Tests

This folder contains unit tests for individual FEAScript modules, including solvers, assemblers,
and utilities.

| Test file                        | Covers                                                                                                                                                            |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `solvers.test.js`                | Jacobi solver convergence; PCG and GMRES with their preconditioners against LU; sparse matrix assembly and CSR/CSC/dense conversion; sparse solver input; WebGPU check                                                 |
| `multigrid.test.js`             | The "amg" preconditioner of PCG: CSR products and transposes, symmetry, one and several levels, scale, singular matrices; heat conduction and the general form PDE against LU; iterations on refined meshes; the models it refuses |
| `model.test.js`                  | Boundary condition input checks; solution format for every model and solver method; `FEAScriptWorker` options, start                                              |
| `elements1D.test.js`             | Basis functions and quadrature rules of linear, quadratic and Hermite cubic line elements                                                                         |
| `elements2D.test.js`             | Basis functions and quadrature rules of linear and quadratic quadrilaterals and triangles                                                                         |
| `isoparametricMapping.test.js`   | 1D and 2D isoparametric mapping: element length and area integration, mapped coordinates, physical basis derivatives, and constant Jacobian                       |
| `formula.test.js`                | Formulas as text: same values as JavaScript, precedence, functions, errors with position, no eval                                                                 |
| `units.test.js`                  | Units as text: factors to SI, forms of a unit, Celsius and Fahrenheit offsets, dimension check per quantity, errors with position                                 |
| `modelUnits.test.js`             | Units of a model: same results in m and mm, K, °C and °F, beam, flow and plate units; mesh, fields and CSV headers in the user's units; refusals                  |
| `plotInterpolation.test.js`      | Point location and solution interpolation of the contour plot, for all 2D element types                                                                           |
| `solutionEvaluation.test.js`     | evaluateSolution: exact values, NaN outside the domain and in holes, a solve, fields, input errors                                                                |
| `gmshReader.test.js`             | Gmsh reader, including meshes with non-contiguous node tags and MSH 2.2 meshes (same nodes, connectivity, solution), reversed entities, and the unsupported formats |
| `meshImport.test.js`             | importMesh: the same mesh as `.msh`, `.inp` and `.vtu` gives the same solution; formats, `.inp` parts, sets and surfaces, VTU encodings and fields, 8-node and clockwise elements, the import report, refused files |
| `blockMesh.test.js`              | Multi-block quadrilateral meshes: counts, conforming sides, names, divisions per block, u = x on an L-shape and a slanted shared edge, every block error |
| `gradedMesh.test.js`             | Graded divisions: element lengths for a ratio, symmetric elements, quadratic middle nodes, shared edges of blocks in every orientation, a wall, a boundary layer, a beam, the config, every error |
| `triangleMesh.test.js`           | Triangle mesh generator: angles, areas, boundaries, holes, embedded points, quadratic nodes, small angles, a solve                                                |
| `config.test.js`                 | Config object: same result as the builders (heat conduction, nonlinear PDE, beam), toConfig round trip through JSON, json option, every config error, worker path |
| `batch.test.js`                  | Batch runs: run merging, results against `solve()` bit for bit with 1, 2 and 4 threads, result order, `onResult`, `"auto"`, nonlinear and beam batches, run errors named, function coefficients, stopping, option errors |
| `threadPool.test.js`             | One solve on several threads: threaded PCG against one thread bit for bit with 1, 2 and 4 threads, the pool reused and restarted, fallback to one thread (`"ssor"`, `"ic0"`, no `SharedArrayBuffer`), errors |
| `reductions.test.js`             | blockedDot: an empty vector, the plain sum within one block bit for bit, the block sums in order at 4,095, 4,096 and 4,097 entries, a block summed before it is added, Array and Float64Array |
| `deprecatedMeshSettings.test.js` | Mesh settings and boundary keys of 0.3: same solution as the new form; each deprecation warning printed once                                                      |

Run all unit, regression, and verification tests from the repository root with:

```bash
npm test
```

Each unit test can also be run directly with:

```bash
node tests/unit/<test-file>.js
```
