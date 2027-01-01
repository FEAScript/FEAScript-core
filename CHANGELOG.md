# Changelog

All notable changes to FEAScript-core are documented in this file. The format is based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project follows
[Semantic Versioning](https://semver.org/) (while in 0.x, minor versions may contain breaking changes).

## [Unreleased]

### Added

- An algebraic multigrid preconditioner for `"pcg"`
  ([#138](https://github.com/FEAScript/FEAScript-core/issues/138)):
  `solver: { method: "pcg", preconditioner: "amg" }`, for heat conduction and the symmetric general form PDE. Its
  iterations hardly grow as the mesh is refined, while those of `"ic0"` double with each refinement: on a heat
  conduction mesh with 80,601 unknowns it takes 8 iterations on linear and 12 on quadratic elements, against 217 and 207. It is built from the matrix by smoothed aggregation, so it works on every mesh, imported ones included.
  `result.info.multigrid` gives the unknowns on each level, `{ unknowns: [80601, 8978, 1057, 150] }`, and is `null`
  for the other solvers. It runs on one thread. `"ic0"` stays the default. The Euler-Bernoulli beam throws
  `UNSUPPORTED_SOLVER` with it, and the lite build does not include it
- Graded divisions for lines, quadrilaterals and blocks
  ([#262](https://github.com/FEAScript/FEAScript-core/issues/262)): each number of `divisions` can also be
  `{ count, ratio, symmetric }`, for smaller elements near a wall or a corner. `ratio` is the length of the last
  element over that of the first, and the lengths in between form a geometric series: `divisions: { count: 20, ratio: 10 }`
  for a line, `[{ count: 20, ratio: 10 }, 8]` for a quadrilateral. With `symmetric: true` the elements mirror each
  other about the middle, and `ratio` is the middle element over those at the ends: above 1 for small elements at
  both ends of a channel, below 1 for small elements in the middle. Quadratic elements keep their middle nodes in the
  middle of each side. In blocks, the elements on a shared edge must match from both sides; `INVALID_INPUT` names the
  edges that do not, and the ratio needed. Plain numbers give the same meshes as
  before. The lite size limit is raised from 214 KB to 216 KB for it
- Meshes from other tools ([#151](https://github.com/FEAScript/FEAScript-core/issues/151)):
  `const mesh = await importMesh(file, { format })` reads Gmsh (`"msh"`), Abaqus and CalculiX (`"inp"`) and VTK XML
  (`"vtu"`) files into the mesh that `setMesh` takes. `format` can be left out for a `File`, whose name tells it.
  The file is a `File` or `Blob`, its text, or its bytes. `importGmshMesh(file)` stays, the same as format `"msh"`
  - `.inp`: `*NODE`, `*ELEMENT` (plane, shell and membrane elements of 3, 4, 6, 8 and 9 nodes, and lines), `*NSET`,
    `*ELSET` and `*SURFACE`, also inside one `*PART` with one `*INSTANCE`. The boundaries are the surfaces and the
    sets of line elements
  - VTU: ASCII, base64 and raw data, inside the arrays or appended, uncompressed or compressed with zlib. The point
    and cell arrays are in `mesh.pointFields` and `mesh.cellFields`, in the order of the nodes and elements of the
    mesh. The boundaries are the line cells that an integer cell array marks
  - In both formats, 8-node quadrilaterals get a center node, and clockwise elements are turned
  - `mesh.importReport`, for every format, lists the skipped keywords, elements and sets, with their counts and, for
    `.inp` files, their lines, what was changed (such as renumbered nodes), and what to check before a solve
  - The lite build reads only Gmsh files
- The preconditioner in the run report ([#255](https://github.com/FEAScript/FEAScript-core/issues/255)):
  `result.info.preconditioner` names the preconditioner of `"pcg"` or `"gmres"`, the one set or the default
  (`"ic0"` or `"ilu0"`), and is `null` for the other methods
- One solve on several threads ([#139](https://github.com/FEAScript/FEAScript-core/issues/139)):
  `await model.solveAsync({ threads })` solves any model with `"pcg"` or `"gmres"` with the `"jacobi"`
  preconditioner, or with `"jacobi"`, on several threads, the nonlinear models included (each Newton-Raphson
  iteration solves its linear system on the threads). The result is that of `solve()`, bit for bit, on any number of
  threads, and `result.info.threads` gives the number used. `threads` is a number or `"auto"` (the default): one
  thread below 10,000 unknowns, and otherwise up to 4. Other solver methods and preconditioners, the assembly, pages
  without `SharedArrayBuffer` (not cross-origin isolated) or that cannot start `blob:` workers, and the lite build
  solve on one thread, with the same result. `solveAsync` now takes one options object, also for `"jacobi-gpu"`
  (`{ computeEngine, maxIterations, tolerance }`), and `FEAScriptWorker.solve()` takes `threads` too. `solve()`
  stays synchronous, and `solve({ threads })` throws `INVALID_INPUT` and points to `solveAsync`. `result.info` has
  `threads` (1 for `solve()`)
- Batch runs ([#139](https://github.com/FEAScript/FEAScript-core/issues/139)): `await model.solveBatch(runs, options)`
  solves many variants of a model, such as a parameter sweep, in parallel. Each run is a change to the model in the
  config-object form of `setConfig`, applied on top of `model.toConfig()`: `coefficients`, `meshConfig`,
  `boundaryConditions`, `solver`, `newton` and `units` change entry by entry, and every other key is replaced whole.
  The results come back in the order of the runs, each the same as `solve()` returns, bit for bit. `threads` is a
  number of workers or `"auto"` (the default), which solves the first run in the calling thread and starts workers
  only when the rest of the batch would take longer than starting them; `signal` stops the batch and `onResult`
  reports each result as it arrives. Every run is checked before any worker starts (`INVALID_INPUT` names each run
  that is not valid). A run that fails while solving does not stop the others: its error, with "Run 2: ..." before
  its message and its code kept, is in its place among the results. Coefficients given as functions cannot reach a
  worker: with more than one thread they throw `INVALID_INPUT` and ask for a formula, and `"auto"` runs them in the
  calling thread. Workers are web workers in the browser and worker threads in Node.js. In the lite build the batch runs in the calling thread, and the lite
  size limit is raised from 192 KB to 200 KB for it
- The unit parser in the public API ([#237](https://github.com/FEAScript/FEAScript-core/issues/237)): `parseUnit(text)`
  reads a unit as `setUnits` does and returns its `factor` and `offset` to SI (SI value = `factor * value +
offset`) and its `dimension`; `parseUnit(text, { quantity })` also refuses a unit of another dimension than the
  quantity, with the message of `setUnits`. `quantityUnits` gives the SI unit of each quantity and cannot be
  changed. For apps that take a unit from their users, such as a value typed with its unit in a form. Both are in
  the lite build
- GMRES solver for non-symmetric systems ([#118](https://github.com/FEAScript/FEAScript-core/issues/118)):
  `solver: { method: "gmres" }`, the restarted generalized minimal residual method, GMRES(50), with right
  preconditioning, for heat conduction, the general-form PDE (with advection too, also nonlinear), front
  propagation and the Euler–Bernoulli beam. It takes `maxIterations` and `tolerance` (on the residual relative to
  the right-hand side, the same measure as `"jacobi"` and `"pcg"`), throws `NOT_CONVERGED` when it does not reach
  the tolerance and reports its iterations in `result.info`. Its `preconditioner` is `"ilu0"` (incomplete LU with
  no fill-in, the default) or `"jacobi"`. With `"ilu0"` it solves a 6,561-node heat conduction plate in 50
  iterations, and on 1D meshes ILU(0) is the exact LU factorization, so it converges in one iteration; `"jacobi"` is
  much weaker and can stall on fine meshes. A zero or missing diagonal entry, or a zero ILU(0) pivot, throws
  `UNSUPPORTED_SOLVER` before iterating. Creeping flow does not take it yet: its pressure rows have no diagonal
  entry, so it needs a block preconditioner. It is also in the lite build
- Multi-block quadrilateral meshes ([#142](https://github.com/FEAScript/FEAScript-core/issues/142)):
  `setGeometry({ blocks: [...] })` takes a domain made of convex quadrilaterals that meet edge to edge, such as an
  L-shape, and `elements: "quadrilaterals"` meshes each block with a mapped grid, linear or quadratic, and merges
  the nodes of the edges the blocks share, so the mesh is conforming. A block is a polygon of four points in any
  of the three forms of a shape; in a path a boundary may leave out its name. Shared edges are inside the domain
  and take no name; an outer edge without a name is in the boundary `"boundary"`. `size` gives each chain of
  edges that must match (opposite edges of a block, and shared edges) the largest count of its edges;
  `divisions` takes one `[nx, ny]` for every block or a list of one per block. Blocks that overlap, meet along
  part of an edge, are not joined, are not convex, or divisions that do not match along a shared edge throw
  `INVALID_INPUT` naming the edges. Blocks take no holes or points, and are not meshed with triangles
- Preconditioners for the PCG solver ([#116](https://github.com/FEAScript/FEAScript-core/issues/116)):
  `solver: { method: "pcg", preconditioner }` with `"ic0"` (incomplete Cholesky with no fill-in, the
  default), `"ssor"` (symmetric Gauss-Seidel, no setup) or `"jacobi"` (the diagonal). On heat conduction meshes of 1,000 to
  15,000 nodes, `"ic0"` needs 3 to 4.5 times fewer iterations than `"jacobi"`, and `"ssor"` about 2.4 times fewer.
  Where the incomplete Cholesky factorization breaks down (a pivot that is not positive, possible with quadratic
  elements), it is repeated with a small diagonal shift. A preconditioner with another method, or an unknown one,
  throws `INVALID_INPUT`. It is kept by `toConfig()`
- Preconditioned conjugate gradient solver ([#115](https://github.com/FEAScript/FEAScript-core/issues/115)):
  `solver: { method: "pcg" }`, with the Jacobi (diagonal) preconditioner, for heat conduction, the
  Euler–Bernoulli beam and the general-form PDE, also nonlinear. It takes `maxIterations` and `tolerance` (on the
  residual relative to the right-hand side) like `"jacobi"`, and reports its iterations in `result.info`. It
  needs a symmetric definite system: a non-symmetric one (e.g. a general-form PDE with advection) or an indefinite
  one throws `UNSUPPORTED_SOLVER` before a wrong result is returned. Creeping flow and front propagation do not
  take it. It is also in the lite build, for heat conduction and the general-form PDE
- CSV export of a result ([#154](https://github.com/FEAScript/FEAScript-core/issues/154)): `resultToCsv(result)`
  returns the CSV text (write it to a file in Node.js with `fs.writeFileSync(path, resultToCsv(result))`) and
  `downloadResultCsv(result, fileName)` downloads it in the browser. One row per node, with its coordinates (`x`,
  plus `y` on 2D meshes) and every named result field, or `solution` for a result without named fields, under a
  header row. With units set, the header of each column gives its unit, e.g. `x [mm]` and `temperature [C]`
- Gmsh MSH 2.2 meshes ([#176](https://github.com/FEAScript/FEAScript-core/issues/176)): `importGmshMesh` reads
  the 2.2 text format as well as 4.1, and gives the same mesh as the 4.1 file of the same model. An element that
  Gmsh writes once for each of its physical groups is added once and put in every group. Any other version, and
  the binary format, throws `UNSUPPORTED_MESH` naming the version and saying how to save a 4.1 text file; before,
  such a file gave a broken mesh with no error
- A common mesh format ([#149](https://github.com/FEAScript/FEAScript-core/issues/149)), the same for every mesher
  and reader: `version`, `dimension`, `nodes: { x, y, z }`, `elementBlocks` (each with its `type`, `order`,
  `dimension` and `connectivity`), `boundaries` keyed by name (the element `sides` and the `nodes` of each), and
  named `nodeSets` and `elementSets`. All indices start at 0. The generators, `importGmshMesh` and
  `model.getMesh()` return it, and `setMesh` takes it, also built by hand or loaded from JSON, after checking it
  (`INVALID_INPUT` listing every problem, `UNSUPPORTED_MESH` for a 3D mesh or more than one element block). The
  local node orders and side numbers of each element type are documented. `y` and `z` leave room for 3D
- Physical units with a dimension check ([#156](https://github.com/FEAScript/FEAScript-core/issues/156)):
  `model.setUnits({ length: "mm", temperature: "C" })`, also as the `units` key of a config and in
  `FEAScriptWorker.setUnits`. Each physical quantity of a model takes its own unit, such as `"W/(m*K)"`,
  `"kN*m"` or `"psi"`, checked against the dimension of the quantity before anything is solved; a quantity not
  named stays in SI. Inputs are read in these units, the solve runs in SI, and the fields and the mesh of the
  result come back in them, with `fieldInfo.unit` and `result.units` giving the units, and the units in the
  plot titles and CSV headers. Temperatures in °C and °F convert with their offset. Without `setUnits` every
  number is used as before and no unit is reported. The general form PDE and front propagation take no units
- A whole model as one config object ([#163](https://github.com/FEAScript/FEAScript-core/issues/163)):
  `new FEAScriptModel(config)` or `model.setConfig(config)`, and `model.toConfig()` to get it back, also in
  `FEAScriptWorker.setConfig(config)`. The object holds the `model`, its `coefficients`, a `geometry` with its
  `meshConfig` or a `mesh`, the `boundaryConditions`, the `solver` and, for nonlinear models, `newton`, with a
  `formatVersion`. Coefficients and the triangle mesh size can be formulas as text, such as `"1 + 0.1 * x"` or
  `"if(x < 2, 10, 1)"`, so a whole model can be saved as JSON. Formulas are parsed by FEAScript and never run as
  JavaScript, so they also work under a strict Content Security Policy and in the lite build; a formula that is
  not valid throws `INVALID_INPUT` naming the position. The parser is exported as `compileFormula(text,
variables)`, which returns a function of the variables. `toConfig({ json: true })` refuses coefficients given
  as JavaScript functions, which JSON cannot hold. The builder methods work as before
- One result shape for every model and solver method ([#165](https://github.com/FEAScript/FEAScript-core/issues/165)):
  `solve()`, `solveAsync()` and `FEAScriptWorker.solve()` return the `model` name, the `mesh` in the common
  format, and named `fields` for every model, one `Float64Array` per field with one value per mesh node:
  `temperature` for heat conduction, `u` for the general form PDE and front propagation, as before `u`, `v`, `p`
  and `velocityMagnitude` for creeping flow and `w` and `theta` for the beam. `fieldInfo` gives the location,
  unit (null until units are added) and meaning of each field. The creeping flow pressure is solved at the
  corner nodes and averaged at the others, as before, and `fieldInfo.p` says so. `solutionVector` stays: the raw
  unknowns, in solver order. The CSV export names the column of a heat conduction result `temperature` and
  that of the other scalar models `u`, instead of `solution`
- Node and element sets from Gmsh: each `Physical Point` group becomes a node set and each `Physical Surface` group
  an element set, keyed by name
- Workers in bundled apps: `new FEAScriptWorker({ workerUrl })` and `solveBatch(runs, { workerUrl })` take the URL of
  `feascript-worker.esm.js`, which the package exports as `feascript/worker`. A bundler such as Vite or webpack
  moves the library and leaves the worker file behind, so give it the URL, e.g. with Vite
  `import workerUrl from "feascript/worker?url"`. A worker that cannot be loaded now fails at once with the new error
  code `WORKER_UNAVAILABLE`, which says what to do, instead of `"Timeout waiting for worker to be ready"` after 50 s.
  The WebGPU worker of `"jacobi-gpu"` fails the same way
- Benchmark tests against scikit-fem: heat conduction with a source in an L-shaped domain, and the drag on a
  cylinder in a channel in creeping flow. Analytical tests for Poiseuille flow, for creeping flow with a varying viscosity and for the order
  of convergence of heat conduction in 2D, and the NAFEMS T4 benchmark on triangles

### Changed

- `transformSolverOutputToVTP` writes one `DataArray` for each entry of `result.fields`, each with its name
  ([#273](https://github.com/FEAScript/FEAScript-core/issues/273)): `velocityMagnitude`, `u`, `v` and `p` for
  creeping flow, and `w` and `theta` for the beam. The field shown by default stays the active one
  (`Scalars="..."`). With the `field` option only that field is written, with its name. A result without `fields`
  keeps the name `solution`. The array of a heat conduction file is now called `temperature`, not `solution`

- `"pcg"` with the `"ic0"` preconditioner is the default solver of heat conduction, the Euler-Bernoulli beam and
  the linear general-form PDE, instead of `"lusolve"` ([#119](https://github.com/FEAScript/FEAScript-core/issues/119)):
  a model without a solver `method` now solves with it, and `result.info.method` says which method solved the
  system. On the 2D fin with quadratic elements (Node.js, AMD Ryzen 5 9600X), it solves about 6 times faster than
  `"lusolve"`: 0.13 s instead of 0.80 s with 20,301 unknowns and 0.73 s instead of 4.2 s with 80,601 (the threads
  benchmark, `heatConduction2DFinThreads` in FEAScript-benchmark). Its solutions differ from those of `"lusolve"`
  within the solver tolerance (a relative residual of `1e-8`); set `solver: { method: "lusolve" }` for the direct
  solver. A system that PCG cannot solve falls back to `"lusolve"`: a general-form PDE with advection (not
  symmetric) without a word, and a system that is not positive definite or does not converge with a warning. A
  method that is set never falls back. Front propagation and creeping flow keep `"lusolve"`, and the lite build
  `"frontal"`. The default preconditioner of `"pcg"` is now `"ic0"` (it was `"jacobi"`), which needs far fewer
  iterations; `"jacobi"` is the one that runs on several threads, so `solveAsync({ threads })` with `"ic0"` solves
  on one thread and says so once. A `preconditioner` without a `method` is taken as one of the default `"pcg"`
- The `"pcg"`, `"jacobi"` and `"gmres"` solvers sum their dot products and norms in fixed blocks of 4,096 rows and adds the block sums in order
  ([#139](https://github.com/FEAScript/FEAScript-core/issues/139)), so that one solve gives the same result bit for
  bit on one thread and on any number of threads (the worker pool). Their solutions change by rounding
  only. The core of a threaded solve is in place: the PCG iterations with the Jacobi preconditioner, the Jacobi solver and
  GMRES with the Jacobi preconditioner run on a pool of
  workers that share the matrix and the vectors through `SharedArrayBuffer` and meet at an `Atomics` barrier after
  each operation, with no message per iteration (used by `solveAsync({ threads })`, above). The iterations fuse the
  operations they can into one pass over the rows, so the threads meet three times per PCG iteration instead of
  eight, and once per Jacobi iteration instead of three; GMRES fuses each Gram-Schmidt update with the next dot
  product. The fused passes do the same arithmetic in the same order, so the solutions do not change. On the 2D fin
  (quadratic elements, Node.js, AMD Ryzen 5 9600X), PCG with the Jacobi preconditioner on 4 threads solves 5,151
  unknowns 1.4× faster than before the fusing, 20,301 unknowns 1.3× faster, and 321,201 unknowns in 3.0 s instead
  of 9.9 s on one thread, where memory bandwidth, not the barriers, is the limit (the threads benchmark,
  `heatConduction2DFinThreads` in FEAScript-benchmark). The workers
  run a small piece of code of their own, so they start in milliseconds and need no `workerUrl`; a page that cannot
  start them (for example one whose Content-Security-Policy refuses `blob:` workers) solves on one thread. The lite
  build has no pool, and its size limit is raised from 200 KB to 208 KB for the shared PCG code
- Interpolated contour plots (Plotly and VTK) locate their grid points in the mesh once and reuse them for other
  fields and solves on that mesh. The grid has 200 points along the longer side of the domain, whatever the length
  unit, instead of 50 points per meter (Plotly) or per length unit (VTK)
- The first interpolated contour plot of a fine mesh is much faster, as is `evaluateSolution` for scattered points: a
  point is looked for only in the elements around it, not in all of them. On a square with a hole (Node.js, AMD
  Ryzen 5 9600X), locating the grid takes 0.13 s instead of 8.0 s on 43,529 nodes. The values do not change
- `importGmshMesh` returns the mesh in the common format instead of the mesh as read from the file. Its properties
  of 0.4 (`nodalNumbering.quadElements` and `.triangleElements`, `boundaryNodePairs`, `physicalPropMap`,
  `boundaryConditions`, `elementTypes`, `gmshV`, `ascii`, `fltBytes`) can still be read, with a deprecation
  warning at the first read of each. They are not copied with the mesh (JSON, web workers). A mesh in the form of
  0.4 built by hand still works with `setMesh`
- `importGmshMesh` leaves out the elements it cannot use, such as the tetrahedra of a 3D mesh or 8-node
  quadrilaterals, with a warning, and lists them in `mesh.importReport.skippedElements` instead of failing. The
  flat faces of a 3D mesh can be solved this way. Nodes that no 2D element uses are removed. 2D elements that are
  not in a plane, or a mesh with no usable element left, still throw `UNSUPPORTED_MESH`, naming what was left out
- The `"jacobi-gpu"` solver runs on [wgblas](https://github.com/manit2004/wgblas) instead of Taichi.js. The
  system matrix stays in compressed sparse row (CSR) format on the GPU instead of being turned into a dense
  matrix, and the arithmetic is in double-double (about 48 bits of mantissa) instead of 32-bit floats, so the
  residual goes down to about 1e-14 instead of about 1e-7. Its default tolerance is now `1e-8` (was `1e-4`), as
  for `"jacobi"`
- The libraries that the built files contain (math.js, delaunator, Constrainautor, robust-predicates and the
  stdlib BLAS functions) are no longer dependencies of the npm package: installing it adds 1 package instead of 162
  (48 MB)

### Fixed

- Creeping flow throws `INVALID_INPUT` when every boundary sets the velocity and the inflow and the outflow differ by
  more than 1% of the larger one ([#272](https://github.com/FEAScript/FEAScript-core/issues/272)). It returned a
  velocity field that grew as the mesh was refined. The message gives both values and suggests a `"stressFree"`
  outlet. The lite size limit is raised from 219 KB to 221 KB for it
- A nonlinear model with a very small solution no longer gives zeros. The Newton-Raphson tolerance (`1e-4`) was
  compared with the increment whatever the size of the solution, and the last increment was not added, so
  `u = 1e-5` at both ends of a line gave 0. The tolerance is now relative to the solution when its norm is below 1,
  and the last increment is added
- The nonlinear general-form PDE and front propagation no longer stop with `NOT_CONVERGED` when the values of the
  solution are large or the mesh is fine. The Newton-Raphson iterations were taken to diverge at an increment above
  100, whatever the size of the problem: `u = 50` at both ends of a line, or a front in a domain of 20 m, failed at
  the first iterations. The limit is now 100 times the first increment, or the size of the initial solution if that
  is larger. The error message also counts the iteration that diverged
- The `"pcg"` solver, the default of heat conduction, `"jacobi"`, `"jacobi-gpu"` and `"gmres"` no longer stop too
  early with small coefficients. The residual was measured against the whole right-hand side, where the prescribed
  values count in full whatever the coefficients: a plate between 600 K and 300 K with a conductivity of `2.6e-5`
  W/(mm·K) was up to 1.2 K off with `"pcg"`. The tolerance must now also be met with each equation divided by its
  diagonal entry
- The `"lusolve"` solver gives the right solution whatever the size of the coefficients and of the values. math.js
  takes numbers closer than `2.2e-16` as equal, so with coefficients below about `1e-15` it skipped the largest pivot
  and took small pivots and right-hand side values as zero: the solution was wrong, or the solve stopped with an
  `Error` about a singular matrix. A matrix is now taken as singular by comparing each pivot with the terms it was
  computed from, and the error has the code `SINGULAR_MATRIX`
- The `"frontal"` solver, the default of the lite build, no longer stops with `SINGULAR_MATRIX` when the coefficients
  are very small. It refused every pivot below `1e-10`; the limit is now relative to the entries of the row
- `"frontal"` also solves systems with zeros on the diagonal, e.g. where advection or reaction cancels the diffusion.
  It stopped with `SINGULAR_MATRIX`; it now assembles another element first, to choose among more pivots
- Creeping flow with a viscosity that varies in space. The viscous term was `∇·(μ∇u)`, which is right only for a
  constant viscosity; it is now `∇·(μ(∇u + ∇uᵀ))`, so velocities and pressures change where the viscosity varies. An
  open boundary (`"stressFree"` or without a condition) then has zero traction. Results with a constant viscosity,
  given as a number, a function or a formula, are the same as before
- Creeping flow with an outlet that has no condition gives the same result as with `"stressFree"`, as documented. The
  pressure was also fixed at the first node, which changed the flow without an error
- `"pcg"` with `"ic0"`, the default of the Euler-Bernoulli beam, converges in a few iterations on evenly spaced beams.
  The factorization left out the zeros between the deflection and the rotation of a node: 200 elements took 1,305
  iterations instead of 2, and 1,000 elements fell back to `"lusolve"`. `"ilu0"` of `"gmres"` keeps these zeros too
- With units set, a conductivity or viscosity that is not given is 1 in the unit set for it. It was 1 in SI
- `setMesh` with a mesh built by hand or loaded from JSON:
  - Elements that run clockwise (or towards smaller x in 1D) are turned, in a copy. A mesh with elements in both
    directions gave a wrong solution without an error
  - A coordinate that is not a finite number, a node in no element and an element without area are named. A `null`,
    which is how JSON writes `NaN`, was taken as 0
- A boundary condition on a boundary without element sides is an error; it did nothing
- `.inp` files: a `*SURFACE` with an empty entry is the whole outer boundary, a surface without members is in the
  import report, and the name of an instance is found in capitals and small letters
- Gmsh meshes with clockwise elements. Gmsh writes the elements of a surface clockwise when its curve loop runs that
  way, and they entered the system with the wrong sign: a mesh with surfaces in both directions gave a wrong solution
  without an error. The reader now turns these elements and lists them in `mesh.importReport.changes`
- `transformSolverOutputToMLBuffers` works for a 1D result, with y as 0, and reads the coordinates from `mesh.nodes`; a 1D result threw a `TypeError`.
- A boundary condition value that is not a finite number is named in full: "The parameter temperature of boundary condition "constantTemperature" on boundary left must be a finite number", not "Value 1 (temperature)".
- A formula written as `2x` or `x**2` gets a hint to write `2*x` or `x^2`.
- Clearer messages: a unit in the wrong case gets the units it could be (`"MM"`: did you mean "Mm" or "mm"?), with
  the position before the list of known units; a unit of `null` says "got null", not "got null null"; an
  iterative solver that does not converge counts "1 iteration" in the singular and says what to try next (PCG
  for a symmetric system instead of Jacobi, GMRES or LU when PCG fails); and `.` multiplies in a unit, as in
  `N.m` or `W/(m.K)`, like `*` and `·`.
- `FEAScriptWorker`, and so the threads of a `solveBatch` in the browser, log at the level of the page: at `"none"`
  they print nothing, where each worker printed its `[INFO]` lines and the license notice. The page shows the notice
  once. A worker takes the level that `logSystem` set when it starts, and its errors, which reach the caller,
  show in the console only at `"debug"`.
- The workers of a Node.js `solveBatch` start without printing the license notice and "FEAScriptModel instance
  created", so a batch at the log level `"none"` prints nothing. A batch from a script run with
  `node --input-type=module -e` no longer stops its workers, which took that option.
- A config object, and so a run of `solveBatch`, takes `units: null` for no units, as `setUnits(null)` does. It was
  refused with "Units must be an object", so a run could not remove the units of the model.
- `setModelConfig` accepts numbers for the coefficients of the beam (`EI`, `c0`, `q`) and of the general-form PDE
  (`A`, `B`, `C`, `D`, `dDdu`), as `setConfig` already did and as the other models do: `EI: 2e6` is the same as
  `EI: (x) => 2e6`. A number was refused with "needs the coefficient function". `toConfig` keeps the numbers.
- `generateTriangleMesh` and `generateQuadrilateralMesh` refuse an option they do not take, and options that are not
  an object, with `INVALID_INPUT`, e.g. "Unknown option maxArea. Options of generateTriangleMesh: size, minAngle,
  elementOrder, maxNodes. Give the element side as size.". Such an option was ignored without a word, so `maxArea`
  gave the default mesh; `null` gave a raw `TypeError`. The `elements` setting of a `meshConfig` is accepted when
  it matches the function, so a `meshConfig` can be passed as it is.
- The license notice ("FEAScript is provided “as is” …") is shown once, with the first model of a page, process
  or worker, not with every new model; a batch of runs printed it once per run.
- `resultToCsv` and `downloadResultCsv` read the node coordinates from `mesh.nodes`, not from the deprecated
  `nodesCoordinates`, which a result will lose when it is removed. A result built by hand with only
  `nodesCoordinates` is still accepted. Both functions are now in the docs, under Visualization, Export.
- A conductivity, a viscosity of creeping flow or a beam `EI` that is not positive, and a negative `h` of a
  convection condition, are refused with `INVALID_INPUT`. They solved without a word, to results with no meaning
  (e.g. temperatures below the ambient temperature with `h: -5`); a zero value gave only "The system matrix is
  singular". A constant is checked with the input; a function or formula is checked where it is used, and the
  message names the point in the user's length unit. `h: 0` (an insulated boundary) and a negative heat source (a
  sink) are still allowed.
- A triangle mesh `size` function, or formula, that gives NaN, zero, a negative number, Infinity or a value that is
  not a number at some point throws `INVALID_INPUT`, which names the point and the value. NaN refined nothing and
  a negative size was squared into an area, so both gave a coarse mesh without a word; zero refined until
  `maxNodes`. A `size` of `Infinity` is refused too. Messages show NaN and Infinity as such, not as `null`, e.g.
  "divisions must be a positive integer; got NaN".
- The timings of a solve follow `logSystem`. They were printed with `console.time` at every level, also at
  `"none"`, and a solve that threw left its timers running, so every later solve printed "Label 'totalSolvingTime'
  already exists" warnings in Node.js. The time of the whole solve is now in the last progress message, "Solving
  process completed in ... ms" (`"basic"`), and the times of the linear solve and of the plots are debug messages.
- `importGmshMesh` also takes the text of the `.msh` file, e.g. `importGmshMesh(fs.readFileSync(path, "utf8"))` in
  Node.js. Given a string, it threw a raw `TypeError` ("text is not a function"). Anything that is not a `File`,
  a `Blob`, a string or an object with a `text()` method throws `INVALID_INPUT`, and a path given in place of the
  text is named as such.
- `importGmshMesh` refuses a file that is incomplete, for example cut off by an upload that stopped, with
  `INVALID_INPUT` ("The Gmsh file is incomplete: ..."). Such a file was read as a smaller mesh: a file cut off
  inside `$Elements` gave only the elements before the cut, with no error. A section that is not closed, a missing
  `$Nodes` or `$Elements` section, and a section with fewer nodes or elements than it declares are found.
- In the lite build, a model built from a config object (`new FEAScriptModel(config)` or `setConfig`) with no
  `solver` now uses the lite default, `"frontal"`. It used `"lusolve"`, which lite does not have, so `solve()` threw
  `UNSUPPORTED_SOLVER`.
- A unit of the wrong dimension no longer names a base unit twice: "expected K", not "expected K (K)". The
  dimension is still given when it says more than the unit, as in "expected W/(m*K) (kg*m*s^-3*K^-1)".
- `generateTriangleMesh` refuses at once, with `MESH_TOO_FINE`, an element `size` that gives clearly more nodes than
  `maxNodes`, instead of refining for seconds before stopping. Its too-fine message names `size`, an option it takes,
  in place of the internal `maxArea`.
- A shape or hole that crosses itself or another one is named in the message, as in
  `holes[0] ("a") and holes[1] ("b") cross or touch near (0.435, 0.343497)`, once for each pair of polygons and
  not once for each pair of edges. Coordinates in the geometry messages are given to 6 significant digits.
- The triangle mesh generator no longer leaves a triangle with two sides on the boundary, as it did in some corners
  of a domain ([#147](https://github.com/FEAScript/FEAScript-core/issues/147)). With velocity set on both walls,
  five of the six velocity nodes of such a quadratic triangle were fixed, and the creeping flow near the corner
  was wrong: in the lid-driven cavity with `size` 0.35, 0.3 or 0.15, the strongest return flow moved into a lid
  corner. A vertex in the middle of the triangle's inner side now splits it, and the halves are refined to
  `minAngle` again. A triangle with three sides on the boundary is split at its centroid. A corner of less than
  twice `minAngle` keeps its triangle, since its halves would have smaller angles. Meshes that had such triangles
  get a few more elements
- An Euler-Bernoulli beam whose supports leave it free to move as a rigid body, and creeping flow with no
  `"constantVelocity"` condition, throw `FEAScriptError` `"SINGULAR_MATRIX"` before assembly, for every solver
  method the model supports ([#137](https://github.com/FEAScript/FEAScript-core/issues/137)). A beam with a
  single `"pinned"` support returned deflections around 1e13, and creeping flow with only `"stressFree"` or no
  conditions returned zeros. A beam needs its deflection held at two nodes (`"pinned"`, `"deflection"` or a
  `"spring"` with non-zero stiffness), or at one node together with a held rotation (`"rotationFixed"`,
  `"rotation"`); a `"fixed"` support holds both. A beam with an elastic foundation (`c0` non-zero at a Gauss
  point of an element) is not checked, since the foundation can hold it. The message says which supports are
  missing
- A linear general form PDE with no `"constantValue"` condition and C = 0 everywhere throws `FEAScriptError`
  `"SINGULAR_MATRIX"` before assembly, for every solver method
  ([#269](https://github.com/FEAScript/FEAScript-core/issues/269)). Its solution is determined only up to a
  constant, and the solvers could return values around 1e14
- A boundary line of a Gmsh 4.1 mesh goes into every physical group of its curve
  ([#215](https://github.com/FEAScript/FEAScript-core/issues/215)). It was put only in the first, so a condition on
  another group of the same curve had no effect
- A point, curve or surface of a Gmsh 4.1 mesh that is reversed in its physical group, such as
  `Physical Line("left") = {-4};`, belongs to that group
  ([#217](https://github.com/FEAScript/FEAScript-core/issues/217)). The group came out empty with no warning
- The type declarations import `ModelConfig` and `ToConfigOptions`. A TypeScript project that checks library
  declarations (the default) got `TS2304` errors in `FEAScript.d.ts`, and the constructor, `setConfig` and
  `toConfig` lost their types
- The npm package includes `NOTICE.md`, with the notices of the bundled third-party code
- A wrong value in a message is shown as written: an array with its brackets, an object as JSON. It read
  `got constantTemperature,1` or `[object Object]`
- `transformSolverOutputToVTP` works in Node.js
  ([#266](https://github.com/FEAScript/FEAScript-core/issues/266)). It loaded vtk.js, which needs a browser, and
  stopped with `window is not defined`, although the VTP text never used it

### Deprecated

- The mesh properties of 0.4: `nodesXCoordinates`, `nodesYCoordinates`, `nodalNumbering` (from 1),
  `boundaryElements`, `meshDimension`, `elementOrder` and `elementShape`. Every mesh still has them; use `nodes`,
  `elementBlocks` and `boundaries`. Removed in 0.7.0 at the earliest, together with the properties of 0.4 of
  `importGmshMesh`
- `result.nodesCoordinates`: use `result.mesh.nodes`. It stays in every result, without a warning, so that
  results sent from a worker keep it. Removed in 0.7.0 at the earliest
- `solveAsync(computeEngine, options)`, the form of 0.4: use `solveAsync({ computeEngine, ...options })`. It warns
  once. Removed in 0.7.0 at the earliest

## [0.4.3] - 2026-12-02

### Fixed

- The lite build (`feascript-lite.umd.min.js`, `feascript-lite.esm.min.js`) no longer contains the unused code of
  the WebGPU compute engine: a `new Worker()` call and the path `../src/workers/webgpuWorker.js`. Lite refuses
  `"jacobi-gpu"` before that code runs, but sites that check embedded files for workers or for paths outside
  their folder refused the file. The build now fails if a worker or a `../` path gets into lite, and the lite
  files are about 4 KB smaller (143.5 KB). The full build does not change

## [0.4.2] - 2026-12-02

### Added

- FEAScript lite, a small build with no dependencies for pages that embed a model:
  `dist/feascript-lite.umd.min.js` (the `FEAScript` global, for a classic script tag) and
  `dist/feascript-lite.esm.min.js` (`import { FEAScriptModel } from "feascript/lite"`), about 147 KB each
  (45 KB gzipped). It has the same API as the full build and covers every model that runs on the frontal solver:
  heat conduction, the general-form PDE and front propagation, with the frontal (the default in lite) and Jacobi
  solvers. It leaves out mathjs and the `"lusolve"` solver, with them creeping flow and the Euler-Bernoulli beam,
  and also `"jacobi-gpu"`, `FEAScriptWorker` and the vtk.js plots. Each of these stops with `FEAScriptError`
  `"UNSUPPORTED_SOLVER"`, saying that it is not in lite. Lite makes no network requests and starts no workers,
  so it runs on pages with a strict Content Security Policy. Its files have no `http://` or `https://` links,
  for sites that check for links. Built with `npm run build:lite`, which `npm run build` runs too. Tested in
  Node.js against the full build (`tests/lite/`) and in Chromium and Firefox on a page with a strict Content
  Security Policy (`tests/umd/lite.test.html`)

## [0.4.1] - 2026-11-20

### Added

- `evaluateSolution(model, result, points, { field })` gives the solution of a 2D model at given points, as a
  `Float64Array` with one value per `[x, y]` point, NaN for a point outside the mesh (outside the domain or inside
  a hole). Each point is located in the mesh and the nodal values of its element are interpolated with the element
  basis functions, for linear and quadratic triangles and quadrilaterals, including quadratic elements with curved
  edges. It is the point location of `plotInterpolatedSolution`, which now uses it, so the two give the same
  values. For sampling a solution on the grid of another program, or along a line

### Fixed

- Heat conduction with zero heat flux on every boundary (`"symmetry"`, no condition, or convection with `h: 0`)
  throws `FEAScriptError` `"SINGULAR_MATRIX"`, for every solver method, instead of returning meaningless values
  (around 1e14). The temperature is then determined only up to a constant, and with a heat source there is no
  steady solution; the message asks for a `"constantTemperature"` or `"convection"` condition on at least one
  boundary

## [0.4.0] - 2026-11-13

### Added

- One way to set up a domain, whatever its mesh:
  `setGeometry()` takes the geometry, `{ line: length }`, `{ rectangle: [width, height] }` or
  `{ shape, holes, points }`, where a polygon is a path `{ start, boundaries: [{ name, to }] }` (each boundary runs
  from where the previous one ended to `to`, a point or a polyline, and the last may leave out `to` to close the
  shape), a polygon `{ name, points }` with one name, or a plain list of points; `setMeshConfig()` then takes how to mesh it, `{ elements, elementOrder,
size, divisions, minAngle, maxNodes }`, with `elements: "quadrilaterals"` (a rectangle or a convex four-sided
  shape, mapped from a grid) or `"triangles"` (any shape with holes). The `size` is the length of an element side,
  for triangles also a function of position for a graded mesh; `divisions` is the number of elements of a line or
  `[nx, ny]` of a quadrilateral, for an exact element count. The boundary conditions are keyed by the boundary
  names: `"left"` and `"right"` for a line, `"bottom"`, `"right"`, `"top"` and `"left"` for a rectangle, the
  names given for a polygon, and the names of the physical groups for a Gmsh mesh
- `setMesh(mesh)` takes a mesh directly: one imported with `importGmshMesh`, or generated with
  `generateTriangleMesh(geometry, options)` or `generateQuadrilateralMesh(geometry, options)`, which are exported
  and return the same mesh object (nodes, elements, boundary element sides by name, aliases). The geometry
  checks (a polygon that is not simple, a hole outside the shape or inside another hole, a point outside the
  domain, a path that does not close) throw `FEAScriptError` `"INVALID_INPUT"` listing every problem
- `generateTriangleMesh()`, a mesh generator for a polygon with holes
  ([#135](https://github.com/FEAScript/FEAScript-core/issues/135)): a constrained Delaunay triangulation of the
  polygon (Delaunator and Constrainautor), refined by Ruppert's algorithm with off-centers until every triangle has
  angles of at least `minAngle` (default 20°) and an area of at most that of the equilateral triangle of side
  `size`, a number or a function of position for a graded mesh. Points inside the domain can be made nodes. Small
  input angles are handled with concentric shell splitting, so the refinement always stops. Linear or quadratic
  triangles. A refinement that passes `maxNodes` throws `FEAScriptError` `"MESH_TOO_FINE"`
- `generateQuadrilateralMesh()`: the structured mesh of 0.3, generalized to any convex four-sided shape by a
  bilinear map of the grid (a rectangle and the former skewed trapezoid are special cases), with linear or
  quadratic elements and the same node numbering as before
- `FEAScriptWorker` has `setGeometry()` and `setMesh()`, and its `setMeshConfig()` accepts a `size` function

- Benchmark tests for 2D heat conduction from the Code_Aster validation manual: TPLP302 (strip with a
  Fourier series solution) and TPLP01 (L-shaped domain with a re-entrant corner, on Gmsh triangle and
  quadrilateral meshes)

- `FEAScriptError`, with a `code`, is exported, and stops a solve that would otherwise return an empty or a wrong
  result ([#125](https://github.com/FEAScript/FEAScript-core/issues/125)). Its `details` list every problem found
  by one check, so that all the input mistakes are reported at once, like a compiler does. A `FEAScriptError`
  thrown in `FEAScriptWorker` keeps its `code` and `details`
- Input checks that were missing, so far ignored or left to fail later with a `TypeError` or a wrong result: a
  misspelled or unset model, a boundary condition on a boundary (or beam node) that is not in the mesh, a missing
  condition value or one that is not a number (e.g. `["constantTemperature"]` or `["constantTemperature", "5"]`), a
  missing coefficient function (`A`–`D` of the general form PDE, `dDdu` when nonlinear, `EI` of the beam), and a
  number of elements that is not a positive integer or a length that is not positive, and a coefficient that the
  model does not use, e.g. a misspelled `thermalConductivty` that would leave the default value in place
- A NaN or infinite value in the assembled system or in the solution throws `"NON_FINITE_VALUES"`. The sparse LU
  solver took a NaN on the right-hand side for a zero, so a coefficient function that returns NaN somewhere gave a
  finite but wrong solution
- The frontal solver runs the nonlinear general form PDE (`nonlinear: true`) inside Newton–Raphson
  ([#101](https://github.com/FEAScript/FEAScript-core/issues/101)), as it does front propagation. It stopped with
  `"UNSUPPORTED_SOLVER"` before
- Boundary conditions as objects with named parameters
  ([#123](https://github.com/FEAScript/FEAScript-core/issues/123)), e.g.
  `addBoundaryCondition("top", { type: "convection", h: 1, ambientTemperature: 20 })` instead of
  `["convection", 1, 20]`. The parameters of each type:

  - Heat conduction: `{ type: "constantTemperature", temperature }`,
    `{ type: "convection", h, ambientTemperature }` and `{ type: "symmetry" }`
  - General form PDE and front propagation: `{ type: "constantValue", value }` and `{ type: "zeroGradient" }`
  - Creeping flow: `{ type: "constantVelocity", u, v }` and `{ type: "stressFree" }`
  - Euler-Bernoulli beam, one object or a list of them per node: `{ type: "fixed" }`, `{ type: "pinned" }`,
    `{ type: "rotationFixed" }`, `{ type: "deflection", deflection }`, `{ type: "rotation", rotation }`,
    `{ type: "force", force }`, `{ type: "moment", moment }` and
    `{ type: "spring", stiffness, referenceDeflection }`. The deflection, the rotation and the reference
    deflection default to 0

  A condition object with no type, an unknown type, or a missing or unknown (e.g. misspelled) parameter throws
  `FEAScriptError` `"INVALID_INPUT"` when it is added, listing every problem. A value that is not a number is
  reported with the name of its parameter

- Solver options in `setModelConfig` ([#122](https://github.com/FEAScript/FEAScript-core/issues/122)):
  `setModelConfig("heatConduction", { solver: { method: "jacobi", maxIterations: 20000, tolerance: 1e-10 } })`.
  The `method` is `"lusolve"` (the default), `"jacobi"`, `"frontal"` or `"jacobi-gpu"` (with `solveAsync()`), and
  `maxIterations` and `tolerance` apply to the iterative linear solvers, also inside Newton-Raphson. The
  top-level `maxIterations` and `tolerance` of `setModelConfig` keep setting Newton-Raphson, and the linear solver
  when `solver` does not set them. An unknown method or option, or an iteration limit or tolerance that is not
  positive, throws `FEAScriptError` `"INVALID_INPUT"`. Preconditioners will be added as solver options with the
  PCG solver ([#115](https://github.com/FEAScript/FEAScript-core/issues/115),
  [#116](https://github.com/FEAScript/FEAScript-core/issues/116))
- `version`, the version of FEAScript as in its npm package, e.g. `"0.4.0"`
  ([#128](https://github.com/FEAScript/FEAScript-core/issues/128))
- A run report, `result.info`, from `solve()`, `solveAsync()` and `FEAScriptWorker.solve()`
  ([#127](https://github.com/FEAScript/FEAScript-core/issues/127)): `{ method, converged, iterations, residual,
newton, solveTime }`, with the same properties for every model and solver method. `iterations` are those of the
  linear solver (`null` for the direct solvers), `residual` is ‖R − J u‖₂ / ‖R‖₂ of the linear system computed
  in 64-bit floats for every method (`null` for `"frontal"`, which assembles no system matrix, and for nonlinear
  models), `newton` is `{ iterations, increment }` for the nonlinear models, and `solveTime` is the time of the
  whole solve in milliseconds
- TypeScript declarations in the npm package ([#126](https://github.com/FEAScript/FEAScript-core/issues/126)),
  generated from the JSDoc of the source into `dist/types/` (`npm run build:types`, part of `npm run build`) and
  named by `types` in `package.json`. TypeScript projects are type-checked against the API, and editors complete
  the model names, solver methods, geometry and mesh settings, boundary condition types with their parameters,
  and the result with its run report. The types of the inputs and results (`Geometry`, `MeshConfig`,
  `BoundaryCondition`, `SolveResult`, `RunReport`, ...) are exported for `import type`. A test type-checks a
  TypeScript use of the package against the declarations, and checks that they catch common mistakes
- Loading from a classic `<script>` tag: the UMD bundle, `dist/feascript.umd.js`, defines the global `FEAScript`
  with every export, e.g. `const { FEAScriptModel, plotSolution } = FEAScript;`. It reads its own script URL, so
  `FEAScriptWorker` and the WebGPU worker find their files next to the bundle, also when it is loaded from a CDN,
  instead of next to the page. `tests/umd/umd.test.html` checks the script-tag build in headless Chromium and
  Firefox (`npm run test:browser`, not part of `npm test`)

### Changed

- Model names without the `Script` suffix ([#124](https://github.com/FEAScript/FEAScript-core/issues/124)):
  `"heatConduction"`, `"generalFormPDE"`, `"frontPropagation"`, `"creepingFlow"` and `"eulerBernoulliBeam"`.
  `model.solverConfig`, and the `solverConfig` of a worker result, hold the new name also when the old one is
  given
- The example folders are named after the models, e.g. `examples/heatConduction/` instead of
  `examples/heatConductionScript/`. Links to the old folders on `main` no longer work; links to a release tag,
  such as `tree/0.3.1/examples/heatConductionScript`, still do

- A mesh imported with `importGmshMesh` is converted to the mesh object once, with its boundaries keyed by the
  names of the physical groups, and the boundary lines are matched to element sides through a lookup table
  instead of a search over all elements for each line
- A solve that cannot succeed now throws a `FEAScriptError` instead of logging an error and returning a result:
  `"UNSUPPORTED_SOLVER"` for a solver method the model does not support, such as the frontal solver for creeping
  flow or beams, and for anything `solveAsync()` cannot run, and `"NOT_CONVERGED"` for a Jacobi solve, a front
  propagation or a nonlinear general form PDE that does not converge, and `"SINGULAR_MATRIX"` for a singular system,
  where the frontal solver returned zeros and the LU solver failed with a `TypeError`. Code that read a partial
  result after such a failure must now catch the error
- The other input checks also throw a `FEAScriptError` instead of logging an error and going on
  ([#125](https://github.com/FEAScript/FEAScript-core/issues/125)): `"INVALID_INPUT"` for an unknown boundary
  condition type (it was ignored), a condition that is not an array, a mesh dimension other than 1D or 2D, and a
  negative creeping flow viscosity; `"UNSUPPORTED_MESH"` for a mesh the model or the Gmsh reader cannot use yet
  (creeping flow without quadratic 2D elements, a beam that is not on a linear 1D mesh, a 2D general form PDE, a
  Gmsh mesh that is not 2D or that mixes element orders or shapes); and `"INTERNAL_ERROR"` for a frontal solver
  step that fails, which returned a wrong solution. A condition on an imported Gmsh boundary with a node pair that
  is not on an element side throws `"INVALID_INPUT"`, as it would apply to only part of the boundary; such a
  boundary without a condition only gives a warning. Plots throw `"INVALID_INPUT"` for an unknown field and for a
  field requested from a result without named fields (they plotted another field), for a plot type they cannot
  draw (they drew nothing) and for a plot container that does not exist. A mesh setting that conflicts with an
  imported Gmsh mesh is a warning instead of an error, as the mesh value is used, and so is a vtk.js plot outside a
  browser
- Dirichlet conditions (constant temperature, value and velocity, beam supports) are applied symmetrically
  ([#117](https://github.com/FEAScript/FEAScript-core/issues/117)): the known values move to the right-hand side and
  the columns of the prescribed nodes are eliminated as well as their rows, so a symmetric system matrix stays
  symmetric. The solution is the same, and the frontal solver is not affected
- The Jacobi solver (`"jacobi"`) stops on the residual relative to the right-hand side, ‖R − J u‖ / ‖R‖, instead
  of on the size of the update, and its default `tolerance` is `1e-8`. The update size could be small while the
  solution was still about 1e-3 away, so the method reported convergence too early
- The WebGPU Jacobi solver (`"jacobi-gpu"`) stops on the same relative residual, ‖R − J u‖ / ‖R‖, as `"jacobi"`
  ([#113](https://github.com/FEAScript/FEAScript-core/issues/113)), instead of on the largest absolute residual,
  which depended on the scale of the problem (e.g. on fixed temperatures of 200 °C). Its default `tolerance` stays
  `1e-4`: the GPU works in 32-bit floats, where the relative residual stops falling at about 1e-7 to 1e-5,
  depending on the size of the system
- A WebGPU compute engine reused for systems of different sizes (`solveAsync(computeEngine)`) kept running its
  kernels on the fields of the first system, and returned a wrong solution as converged. The kernels are now
  compiled again when the system size changes
- The sparse LU solver imports only the math.js functions it uses (`slu`, `lusolve`, `flatten`, `SparseMatrix`)
  instead of the whole library. This makes the bundles in `dist/` about 60% smaller, e.g. `feascript.esm.js`
  goes from 730 KB to 308 KB
- The system matrix is assembled directly into compressed sparse row (CSR) storage with typed arrays
  ([#120](https://github.com/FEAScript/FEAScript-core/issues/120)). The sparsity pattern is computed once from the
  element connectivity, and element contributions are added at fixed positions, instead of growing a `Map` per
  row. Assembly of the 2D fin on a 320×160 mesh (51,681 nodes) takes about 0.1 s, and the peak memory of a
  `"lusolve"` solve falls from 375 MB to 355 MB (one core of an AMD Ryzen 5 9600X). `SparseMatrix` keeps its
  methods; entries outside the pattern are still accepted
- `"lusolve"` uses a fill-reducing ordering suited to each model
  ([#132](https://github.com/FEAScript/FEAScript-core/issues/132)). Creeping flow, whose saddle-point matrix has
  zeros on the diagonal of its pressure rows, is now factorized with an approximate minimum degree ordering of
  JᵀJ and a pivoting threshold of 0.001, which halves the fill-in of the LU decomposition. The other models keep
  the ordering of J + Jᵀ with partial pivoting, which is the faster one for them. On one core of an AMD Ryzen 5
  9600X, together with the CSR assembly, the lid-driven cavity on a 64×64 mesh (16,641 nodes) solves in 10 s
  instead of 145 s, with a peak memory of 0.73 GB instead of 1.26 GB. The ordering and the threshold can be
  passed to `mathjsLUSolver` (`ordering`, `pivotThreshold`)

### Deprecated

- `setMeshConfig({ meshDimension, numElementsX, maxX, numElementsY, maxY, angleLeft, angleRight })`: use
  `setGeometry()` with `{ line }`, `{ rectangle }` or a four-point shape, and `setMeshConfig({ elements,
elementOrder, divisions })`. The old form keeps working with a warning, and is removed in 0.7.0 at the earliest
- `setMeshConfig({ parsedMesh })`: use `setMesh(mesh)`
- The numeric boundary keys: `"0"` to `"3"` of the structured meshes (bottom, left, top, right), `"0"` and `"1"`
  of 1D meshes (left, right), and the Gmsh physical tag minus one. They keep working as aliases of the boundary
  names, with a warning
- The model names with the `Script` suffix, e.g. `"heatConductionScript"`: use `"heatConduction"`
  ([#124](https://github.com/FEAScript/FEAScript-core/issues/124)). They keep working with a warning
- The array form of boundary conditions, e.g. `["convection", 1, 20]`, and conditions given as a plain string, e.g.
  `"zeroGradient"`: use the condition objects ([#123](https://github.com/FEAScript/FEAScript-core/issues/123)). They
  keep working, with a warning that gives the object form of the condition
- `setSolverMethod(method)` of `FEAScriptModel` and `FEAScriptWorker`: use
  `setModelConfig(model, { solver: { method } })` ([#122](https://github.com/FEAScript/FEAScript-core/issues/122)).
  It keeps working with a warning
- Model information in the form of 0.3 passed to the plot functions, with the mesh settings (`meshDimension`,
  `numElementsX`, ...) or an imported mesh (`parsedMesh`) in `meshConfig`: pass the model itself, the information
  of `FEAScriptWorker.getModelInfo()`, or `{ solverConfig, mesh }`. It keeps working with a warning
- `printVersion`: use `version` ([#128](https://github.com/FEAScript/FEAScript-core/issues/128)). `printVersion`
  is a string, so reading it cannot log a warning; it is marked `@deprecated` for editors, and holds the version
  as text, `"0.4.0"`, until it is removed

### Removed

- The `"constantTemp"` boundary condition, deprecated in 0.3.0
  ([#129](https://github.com/FEAScript/FEAScript-core/issues/129)): use
  `{ type: "constantTemperature", temperature }`. It now throws `FEAScriptError` `"INVALID_INPUT"`, with a message
  that names its replacement
- The NAFEMS T4 Node.js example: the benchmark is covered by its test
  (`tests/verification/benchmark/heatConduction2DNafemsT4`) and by the verification pages of the documentation

### Fixed

- `FEAScriptWorker` starts its first call as soon as the worker is ready. It checked once a second, so every new
  worker added up to a second before the first result. A worker that fails to start now reports the failure to the
  waiting call straight away, instead of after the 50 s timeout
- `"jacobi-gpu"` where WebGPU is missing: it checks for `navigator.gpu` and a GPU adapter, in the page and in the
  worker, and throws `FEAScriptError` `"UNSUPPORTED_SOLVER"` with the reason, instead of hanging. A WebGPU worker
  whose initialisation fails is terminated
- Frontal solver memory and run time on medium-sized problems
  ([#121](https://github.com/FEAScript/FEAScript-core/issues/121)):
  - The front was allocated with the size of the whole system (N × N), and the solver eliminated at most one node
    per assembled element, so the front kept growing. It now eliminates every fully summed node before assembling
    the next element. It sizes the front from its maximum width, computed in a prefront pass, and stores it in
    typed arrays.
  - The unused determinant bookkeeping, which cost O(N) per pivot, is removed.
  - The elements are assembled in the order that keeps the front narrowest: the solver compares the order of
    the mesh, sweeps along x and y, and a breadth-first order through neighboring elements, and keeps the one
    with the smallest maximum front width. On one core of an AMD Ryzen 5 9600X, a 32×320 quadratic strip solves
    in 0.5 s instead of 16.7 s, with a third of the memory, and the L-shaped Gmsh mesh of the TPLP01 test 2.4×
    faster. Structured meshes numbered across their short side are unchanged.
  - Results on one core of an Intel N100:
    - 80×40 quadratic mesh (13k nodes): previously ran out of memory, now solves in 0.9 s.
    - 160×80 linear mesh (13k nodes): 31 s → 1.1 s.
- Creeping flow with velocity conditions on every boundary: at a node shared by a moving wall and a fixed wall,
  the condition applied last won, so one corner of a moving lid leaked fluid through a side wall. With the
  pressure fixed at one node, this gave a spurious flow near that node. Zero-velocity (no-slip) conditions now
  take precedence at shared nodes, and the lid-driven cavity is now mirror-symmetric
- Sparse LU (`lusolve`) speed ([#136](https://github.com/FEAScript/FEAScript-core/issues/136)). The inner loop of
  the mathjs sparse LU called mathjs's generic divide, multiply and subtract functions for every entry. The bundles
  now use plain arithmetic there, with the same solution bit for bit:

  - In Node.js and Chromium, every solve after the first in a process, including every Newton-Raphson iteration
    after the first, ran 2 to 3 times slower than the first, because V8 stopped inlining those functions. Every
    solve now runs at the speed of the first.
  - In Firefox, every solve was slow. It is now 3 to 12 times faster.
  - On one core of an AMD Ryzen 5 9600X:

    | Case                                                              | Before  | After  |
    | ----------------------------------------------------------------- | ------- | ------ |
    | Lid-driven cavity 64×64, repeated solve in Node.js                | 26.4 s  | 8.7 s  |
    | Lid-driven cavity 64×64, repeated solve in Chromium               | 21.9 s  | 7.4 s  |
    | Lid-driven cavity 64×64, first solve in Firefox                   | 217.6 s | 18.1 s |
    | Heat conduction, 51,681 nodes, first solve in Firefox             | 21.0 s  | 3.9 s  |
    | Heat conduction, Gmsh quadratic triangles, first solve in Firefox | 60.3 s  | 6.9 s  |

    First solves in Node.js and Chromium are unchanged or slightly faster.

  - Loading FEAScript from `src/` with mathjs from npm keeps the old speed until mathjs fixes it
    ([josdejong/mathjs#3792](https://github.com/josdejong/mathjs/issues/3792))

- Contour plot values in quadratic elements with curved edges, such as the elements along the hole of the homepage
  fin example ([#134](https://github.com/FEAScript/FEAScript-core/issues/134)). `plotInterpolatedSolution` and the
  VTK plot located a grid point in a 9-node quadrilateral by inverting the bilinear map of its four corners, and in
  a 6-node triangle by the barycentric coordinates of its three vertices, then evaluated the quadratic basis
  functions at that point. Where the edges are curved, the two maps differ, and the plotted values were off by up
  to 0.25 for a field of range about 10. Quadratic elements are now located by inverting their full isoparametric
  map with Newton's method; linear elements are unchanged. The solution itself was not affected

## [0.3.1] - 2026-10-30

### Fixed

- The FEAScript icon at the start of the README showed at full size on npmjs.com, which ignores the
  `style` attribute; it now has a fixed width and height

## [0.3.0] - 2026-10-30

### Added

- Triangular elements (linear and quadratic), including triangular meshes imported from Gmsh ([#97](https://github.com/FEAScript/FEAScript-core/issues/97))
- Euler–Bernoulli beam model (`eulerBernoulliBeamScript`) with cubic Hermite elements and fixed, pinned,
  spring, force and moment conditions ([#86](https://github.com/FEAScript/FEAScript-core/issues/86))
- Viscosity in the creeping flow model: `coefficientFunctions: { viscosity }`, a number or a function of
  (x, y) ([#102](https://github.com/FEAScript/FEAScript-core/issues/102))
- Named result fields for models with several unknowns per node: `solve()` returns `fields`
  (`velocityMagnitude`, `u`, `v`, `p` for creeping flow; `w`, `theta` for the beam), and the plotting
  functions take a `{ field }` option ([#106](https://github.com/FEAScript/FEAScript-core/issues/106))
- Nonlinear 1D problems with the Newton–Raphson method in the general form PDE ([#90](https://github.com/FEAScript/FEAScript-core/issues/90))
- Spatially varying coefficients: `thermalConductivity` and `heatSource` as functions of position ([#92](https://github.com/FEAScript/FEAScript-core/issues/92))
- 1D front propagation
- Frontal solver for every model that supports it, including the linear general form PDE ([#100](https://github.com/FEAScript/FEAScript-core/issues/100))
- vtk.js visualization (`plotSolutionVtk`, `plotInterpolatedSolutionVtk`) and VTK/VTP export ([#73](https://github.com/FEAScript/FEAScript-core/issues/73), [#79](https://github.com/FEAScript/FEAScript-core/issues/79))
- `FEAScriptWorker` takes the same model options as `FEAScriptModel`, so every model can run in a web
  worker ([#107](https://github.com/FEAScript/FEAScript-core/issues/107))
- Gmsh import detects the mesh dimension and element order
- Input validation for solvers and boundary conditions ([#83](https://github.com/FEAScript/FEAScript-core/issues/83))
- Regression, analytical and benchmark tests (including NAFEMS T4), run with `npm test` on Node.js 18
  and later
- Node.js examples for the NAFEMS T4 benchmark, Couette flow and a cantilever beam

### Changed

- Sparse matrix format during assembly ([#99](https://github.com/FEAScript/FEAScript-core/issues/99))
- BLAS routines from stdlib ([#81](https://github.com/FEAScript/FEAScript-core/issues/81))
- Linear elements use a 2-point Gauss rule per direction (2 × 2 on quadrilaterals) instead of 1 point,
  so linear quadrilaterals no longer under-integrate the stiffness matrix; results on linear elements
  change slightly ([#105](https://github.com/FEAScript/FEAScript-core/issues/105))
- Every solver returns the solution vector as a `Float64Array`
- The CommonJS build is `dist/feascript.cjs` (was `dist/feascript.cjs.js`), so `require("feascript")`
  works ([#112](https://github.com/FEAScript/FEAScript-core/issues/112))
- Source files are reorganized and lose the `Script` suffix ([#80](https://github.com/FEAScript/FEAScript-core/issues/80), [#94](https://github.com/FEAScript/FEAScript-core/issues/94))

### Deprecated

- The `"constantTemp"` boundary condition; use `"constantTemperature"`

### Removed

- `setSolverConfig`; use `setModelConfig` ([#73](https://github.com/FEAScript/FEAScript-core/issues/73))
- `importGmshQuadTri`; use `importGmshMesh` ([#80](https://github.com/FEAScript/FEAScript-core/issues/80))
- The private `_creepingFlowMetadata` and `_eulerBernoulliBeamMetadata` properties; use `result.fields`
  ([#106](https://github.com/FEAScript/FEAScript-core/issues/106))

### Fixed

- 1D convection and nonzero front values
- Non-contiguous node tags in the Gmsh reader ([#96](https://github.com/FEAScript/FEAScript-core/issues/96))

## [0.2.0] - 2026-02-25

### Added

- Creeping (Stokes) flow model (`creepingFlowScript`) with Taylor–Hood elements ([#63](https://github.com/FEAScript/FEAScript-core/issues/63))
- WebGPU Jacobi solver ([#53](https://github.com/FEAScript/FEAScript-core/issues/53))
- Arbitrary geometries from Gmsh meshes ([#58](https://github.com/FEAScript/FEAScript-core/issues/58), [#59](https://github.com/FEAScript/FEAScript-core/issues/59))
- Skewed structured 2D meshes (`angleLeft`, `angleRight`) ([#60](https://github.com/FEAScript/FEAScript-core/issues/60))
- `plotInterpolatedSolution`

### Changed

- Solvers consolidated behind a single interface ([#56](https://github.com/FEAScript/FEAScript-core/issues/56))
- `setModelConfig` replaces `setSolverConfig`, which is deprecated

## [0.1.3] - 2025-10-08

### Added

- General form PDE model (`generalFormPDEScript`) ([#48](https://github.com/FEAScript/FEAScript-core/issues/48))
- Frontal solver ([#40](https://github.com/FEAScript/FEAScript-core/issues/40), [#43](https://github.com/FEAScript/FEAScript-core/issues/43))
- 1D PDE solver ([#42](https://github.com/FEAScript/FEAScript-core/issues/42))
- `printVersion` ([#45](https://github.com/FEAScript/FEAScript-core/issues/45))
- Automated tests on pull requests ([#44](https://github.com/FEAScript/FEAScript-core/issues/44))

### Changed

- `solidHeatTransferScript` is renamed to `heatConductionScript` ([#47](https://github.com/FEAScript/FEAScript-core/issues/47))

### Fixed

- Signs of the advection and reaction terms in the general form PDE

## [0.1.2] - 2025-07-31

### Added

- Front propagation model (`frontPropagationScript`) for the eikonal equation ([#29](https://github.com/FEAScript/FEAScript-core/issues/29))
- Solidification front example ([#30](https://github.com/FEAScript/FEAScript-core/issues/30))

## [0.1.1] - 2025-05-22

### Added

- First build published to npm ([#25](https://github.com/FEAScript/FEAScript-core/issues/25))

## [0.1.0] - 2025-05-15

- Initial release: steady heat conduction in 1D and 2D (`solidHeatTransferScript`), structured meshes and
  Gmsh import, Jacobi and LU solvers, Plotly plotting, and a web worker (`FEAScriptWorker`)

[0.4.3]: https://github.com/FEAScript/FEAScript-core/compare/0.4.2...0.4.3
[0.4.2]: https://github.com/FEAScript/FEAScript-core/compare/0.4.1...0.4.2
[0.4.1]: https://github.com/FEAScript/FEAScript-core/compare/0.4.0...0.4.1
[0.4.0]: https://github.com/FEAScript/FEAScript-core/compare/0.3.1...0.4.0
[0.3.1]: https://github.com/FEAScript/FEAScript-core/compare/0.3.0...0.3.1
[0.3.0]: https://github.com/FEAScript/FEAScript-core/compare/0.2.0...0.3.0
[0.2.0]: https://github.com/FEAScript/FEAScript-core/compare/0.1.3...0.2.0
[0.1.3]: https://github.com/FEAScript/FEAScript-core/compare/0.1.2...0.1.3
[0.1.2]: https://github.com/FEAScript/FEAScript-core/compare/0.1.1...0.1.2
[0.1.1]: https://github.com/FEAScript/FEAScript-core/compare/0.1.0...0.1.1
[0.1.0]: https://github.com/FEAScript/FEAScript-core/releases/tag/0.1.0
