/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2027 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

/**
 * Types of the public API, written as JSDoc so that the TypeScript declarations (dist/types/) are generated from
 * the source (npm run build:types). This module has no runtime code: index.js re-exports it, so the types can be
 * imported from the package, e.g. `import type { SolveResult } from "feascript"`
 */

// ─── Models ───────────────────────────────────────────────────────

/**
 * The name of a physical model. The names of FEAScript 0.3, with the "Script" suffix, still work with a warning
 * @typedef {"heatConduction" | "generalFormPDE" | "frontPropagation" | "creepingFlow" | "eulerBernoulliBeam"
 *  | "structuralPlate" | "heatConductionScript" | "generalFormPDEScript" | "frontPropagationScript"
 *  | "creepingFlowScript" | "eulerBernoulliBeamScript"} ModelName
 */

/**
 * A coefficient of the equation: a constant, or a function of the position evaluated at every integration point,
 * `(x) => ...` in 1D and `(x, y) => ...` in 2D. The nonlinear general form PDE also passes the solution,
 * `(x, u) => ...`. Which coefficients may be constants is said on each model page
 * @typedef {number | ((...values: number[]) => number)} Coefficient
 */

/**
 * The coefficients of a model, by name: thermalConductivity and heatSource (heat conduction), A, B, C, D and dDdu
 * (general form PDE), viscosity (creeping flow), EI, c0 and q (Euler-Bernoulli beam), E, nu and thickness
 * (structural plate)
 * @typedef {Record<string, Coefficient>} CoefficientFunctions
 */

/**
 * A linear solver method. "pcg" (preconditioned conjugate gradient) needs a symmetric positive definite system;
 * "gmres" (restarted generalized minimal residual) also solves non-symmetric systems, such as advection; "jacobi-gpu"
 * runs with solveAsync()
 * @typedef {"lusolve" | "jacobi" | "frontal" | "pcg" | "gmres" | "jacobi-gpu"} SolverMethod
 */

/**
 * The linear solver options, the `solver` option of setModelConfig
 * @typedef {object} SolverOptions
 * @property {SolverMethod} [method] - The linear solver method. Without it, "pcg" for heat conduction, the
 *  Euler-Bernoulli beam, the structural plate and the linear general form PDE (falling back to "lusolve" if PCG
 *  cannot solve the system, e.g. a PDE with advection), and "lusolve" for the other models
 * @property {number} [maxIterations] - Iteration limit of the iterative linear solvers
 * @property {number} [tolerance] - Tolerance of the iterative linear solvers, on the residual relative to the
 *  right-hand side, and on the same with each equation divided by its diagonal entry, so that small coefficients do
 *  not stop them early
 * @property {PcgPreconditioner | GmresPreconditioner} [preconditioner] - The preconditioner of "pcg" (default
 *  "ic0"; "jacobi" runs on several threads) or "gmres" (default "ilu0"); only with those methods
 */

/**
 * A preconditioner of the "pcg" solver: "jacobi" (the diagonal), "ssor" (symmetric Gauss-Seidel), "ic0"
 * (incomplete Cholesky with no fill-in) or "amg" (algebraic multigrid, whose iterations hardly grow with the mesh; not
 * for the Euler-Bernoulli beam)
 * @typedef {"jacobi" | "ssor" | "ic0" | "amg"} PcgPreconditioner
 */

/**
 * A preconditioner of the "gmres" solver: "ilu0" (incomplete LU with no fill-in) or "jacobi" (the diagonal)
 * @typedef {"ilu0" | "jacobi"} GmresPreconditioner
 */

/**
 * The options of setModelConfig
 * @typedef {object} ModelOptions
 * @property {CoefficientFunctions} [coefficientFunctions] - The coefficients of the equation
 * @property {boolean} [nonlinear] - Solve the general form PDE with the Newton-Raphson method (default false)
 * @property {SolverOptions} [solver] - The linear solver
 * @property {number} [maxIterations] - Iteration limit of Newton-Raphson, and of the linear solver when `solver`
 *  does not set it
 * @property {number} [tolerance] - Tolerance of Newton-Raphson, and of the linear solver when `solver` does not
 *  set it
 */

// ─── Geometry and mesh ────────────────────────────────────────────

/**
 * A point [x, y]
 * @typedef {[number, number]} Point
 */

/**
 * One boundary of a path: it runs from where the previous one ended to `to`, a point or a polyline. The last
 * boundary may leave out `to`, to close the shape back to the start
 * @typedef {object} PathBoundary
 * @property {string} name - The name of the boundary, used as the key of its boundary condition
 * @property {Point | Point[]} [to] - The end point, or the points of a polyline
 */

/**
 * A polygon: a path of named boundaries, a polygon with one name, or a plain list of points
 * @typedef {{ start: Point, boundaries: PathBoundary[] } | { name: string, points: Point[] } | Point[]} Polygon
 */

/**
 * One boundary of the path of a block: as a PathBoundary, but the name may be left out (an edge shared with
 * another block has none, and an outer edge without a name is in "boundary")
 * @typedef {object} BlockPathBoundary
 * @property {string} [name] - The name of the boundary, used as the key of its boundary condition
 * @property {Point | Point[]} [to] - The end point
 */

/**
 * A block of a multi-block geometry: a convex quadrilateral, as a path, a polygon with one name (given to its
 * outer edges) or a plain list of its four corners
 * @typedef {{ start: Point, boundaries: BlockPathBoundary[] } | { name: string, points: Point[] } | Point[]} Block
 */

/**
 * The domain of setGeometry: a line, a rectangle, a polygon with holes, or quadrilateral blocks that meet edge
 * to edge
 * @typedef {{ line: number }
 *  | { rectangle: [number, number], holes?: Polygon[], points?: Point[] }
 *  | { shape: Polygon, holes?: Polygon[], points?: Point[] }
 *  | { blocks: Block[] }} Geometry
 */

/**
 * The elements along an edge: their number, or graded elements, whose lengths form a geometric series. ratio is the
 * length of the last element over that of the first (default 1, from 1e-6 to 1e6). With symmetric, the elements
 * mirror each other about the middle of the edge, and ratio is the length of the middle element over that of the
 * first and the last: above 1 for small elements at both ends, below 1 for small elements in the middle
 * @typedef {number | { count: number, ratio?: number, symmetric?: boolean }} Division
 */

/**
 * How setMeshConfig meshes the geometry
 * @typedef {object} MeshConfig
 * @property {"quadrilaterals" | "triangles"} [elements] - The element shape (default "quadrilaterals")
 * @property {"linear" | "quadratic"} [elementOrder] - The element order (default "linear")
 * @property {number | ((x: number, y: number) => number)} [size] - The length of an element side; for triangles
 *  also a function of position
 * @property {Division | [Division, Division] | [Division, Division][]} [divisions] - Instead of size: the number
 *  of elements of a line, [nx, ny] of a quadrilateral, or for blocks one [nx, ny] for every block or a list of one
 *  per block (nx along the first edge of the block, ny along its last). Each number can be
 *  { count, ratio, symmetric } for graded elements, from the first corner
 * @property {number} [minAngle] - Triangles: the smallest angle of the elements, in degrees (default 20)
 * @property {number} [maxNodes] - Triangles: the limit on the number of vertices (default 100000)
 * @property {"1D" | "2D"} [meshDimension] - Deprecated mesh setting of FEAScript 0.3; use setGeometry
 * @property {number} [numElementsX] - Deprecated mesh setting of FEAScript 0.3; use divisions
 * @property {number} [maxX] - Deprecated mesh setting of FEAScript 0.3; use setGeometry
 * @property {number} [numElementsY] - Deprecated mesh setting of FEAScript 0.3; use divisions
 * @property {number} [maxY] - Deprecated mesh setting of FEAScript 0.3; use setGeometry
 * @property {number} [angleLeft] - Deprecated mesh setting of FEAScript 0.3; use a shape
 * @property {number} [angleRight] - Deprecated mesh setting of FEAScript 0.3; use a shape
 * @property {Mesh} [parsedMesh] - Deprecated mesh setting of FEAScript 0.3; use setMesh
 */

/**
 * An element type. Tetrahedra and hexahedra will follow with 3D
 * @typedef {"line" | "triangle" | "quadrilateral"} ElementType
 */

/**
 * The coordinates of the nodes: y is null in 1D, z is null in 1D and 2D
 * @typedef {object} MeshNodes
 * @property {ArrayLike<number>} x - The x coordinates
 * @property {ArrayLike<number> | null} y - The y coordinates
 * @property {ArrayLike<number> | null} z - The z coordinates
 */

/**
 * A block of elements of one type and order. The local node orders and side numbers of each type are listed in
 * the docs (and in src/mesh/meshFormat.js)
 * @typedef {object} ElementBlock
 * @property {ElementType} type - The element type
 * @property {"linear" | "quadratic"} order - The element order
 * @property {1 | 2} dimension - The dimension of the elements
 * @property {number[][]} connectivity - For each element, its nodes (from 0)
 */

/**
 * A named boundary: the element sides on it, and their nodes
 * @typedef {object} MeshBoundary
 * @property {0 | 1 | 2} dimension - The dimension of a side: 0 (points of 1D elements), 1 (edges of 2D
 *  elements), later 2 (faces of 3D elements)
 * @property {Array<[number, number]>} sides - The [element, side] pairs (elements from 0)
 * @property {number[]} nodes - The nodes of the sides (from 0), in increasing order
 */

/**
 * A mesh, as returned by generateQuadrilateralMesh and getMesh, and taken by setMesh: the common mesh structure
 * of every mesher and reader. All indices start at 0, and an element is its position in the element blocks taken
 * one after another. The fields of FEAScript 0.4 (nodesXCoordinates, nodesYCoordinates, nodalNumbering numbered
 * from 1, boundaryElements, meshDimension, elementOrder, elementShape) are still there and deprecated, until
 * 0.7.0 at the earliest
 * @typedef {object} Mesh
 * @property {number} version - The version of the mesh format (1), kept in saved meshes
 * @property {1 | 2} dimension - The dimension of the mesh
 * @property {MeshNodes} nodes - The coordinates of the nodes
 * @property {ElementBlock[]} elementBlocks - The elements, one block per type (one block in this version)
 * @property {Record<string, MeshBoundary>} boundaries - The boundaries by name, the keys of the boundary
 *  conditions
 * @property {Record<string, number[]>} nodeSets - Named sets of nodes (from 0)
 * @property {Record<string, number[]>} elementSets - Named sets of elements (from 0)
 * @property {MeshImportReport} [importReport] - Imported meshes: what of the file was left out, and what was
 *  changed
 * @property {Record<string, MeshField>} [pointFields] - Meshes of a VTU file: its point arrays, one entry per node
 * @property {Record<string, MeshField>} [cellFields] - Meshes of a VTU file: its cell arrays, one entry per element
 * @property {ArrayLike<number>} nodesXCoordinates - Deprecated: use nodes.x
 * @property {ArrayLike<number>} [nodesYCoordinates] - Deprecated: use nodes.y
 * @property {"1D" | "2D"} [meshDimension] - Deprecated: use dimension
 * @property {"linear" | "quadratic"} [elementOrder] - Deprecated: use elementBlocks[0].order
 * @property {string} [elementShape] - Deprecated: use elementBlocks[0].type
 */

/**
 * A field read with a mesh
 * @typedef {object} MeshField
 * @property {number} components - The number of values per node or element: 1 for a scalar, 3 for a vector of VTK
 * @property {number[]} values - The values, those of one node or element after another
 */

/**
 * What importMesh left out of a file, and what it changed. Plain data, kept with the mesh
 * @typedef {object} MeshImportReport
 * @property {"msh" | "inp" | "vtu"} format - The format of the file
 * @property {Array<{ name: string, count: number, line: number | null }>} skippedKeywords - The keywords, sections
 *  or arrays of the file that are not read, how many times each comes, and the line of the first (null when it is
 *  not known)
 * @property {Array<{ name: string, dimension: number | null, count: number, line: number | null,
 *  gmshType?: number }>} skippedElements - The elements of types that this version cannot use
 * @property {Array<{ name: string, kind: string, reason: string, count: number, line: number | null }>}
 *  skippedSets - The sets, surfaces and groups left out, whole or in part: why, and how many members (0 when the
 *  number is not known)
 * @property {Array<{ type: string, count: number, message: string }>} changes - What was changed: "renumberedNodes",
 *  "removedNodes", "movedNodes", "reversedElements", "addedCenterNodes" or "linesAsBoundaries"
 * @property {Array<{ type: string, count: number, message: string }>} warnings - What to check before a solve:
 *  "incompleteBoundary", "coincidentNodes" or "axisymmetricElements"
 */

/**
 * Options of importMesh
 * @typedef {object} ImportMeshOptions
 * @property {"msh" | "inp" | "vtu"} [format] - The format of the file. Without it, the extension of the file name
 *  tells it
 */

/**
 * A mesh to give setMesh: a mesh in the common structure (built by hand, or loaded from JSON), a mesh of a
 * mesher or importMesh, or a mesh object of FEAScript 0.4
 * @typedef {Mesh | Pick<Mesh, "dimension" | "nodes" | "elementBlocks"> & {
 *  version?: number,
 *  boundaries?: Record<string, Partial<MeshBoundary> & Pick<MeshBoundary, "sides">>,
 *  nodeSets?: Record<string, number[]>,
 *  elementSets?: Record<string, number[]>,
 * } | object} MeshInput
 */

// ─── Boundary conditions ──────────────────────────────────────────

/**
 * A boundary condition, as a type and its named parameters
 * @typedef {{ type: "constantTemperature", temperature: number }
 *  | { type: "convection", h: number, ambientTemperature: number }
 *  | { type: "symmetry" }
 *  | { type: "constantValue", value: number }
 *  | { type: "zeroGradient" }
 *  | { type: "constantVelocity", u: number, v: number }
 *  | { type: "stressFree" }
 *  | { type: "fixed" }
 *  | { type: "pinned" }
 *  | { type: "rotationFixed" }
 *  | { type: "deflection", deflection?: number }
 *  | { type: "rotation", rotation?: number }
 *  | { type: "force", force: number }
 *  | { type: "moment", moment: number }
 *  | { type: "spring", stiffness: number, referenceDeflection?: number }
 *  | { type: "constantDisplacement", u: number, v: number }
 *  | { type: "edgeLoad", px: number, py: number }} BoundaryCondition
 */

/**
 * A boundary condition in the array form of FEAScript 0.3, e.g. ["convection", 1, 20]. Deprecated: use a
 * BoundaryCondition object
 * @typedef {[string, ...number[]]} ArrayBoundaryCondition
 */

// ─── Units ────────────────────────────────────────────────────────

/**
 * A unit as text, e.g. "mm", "kN", "W/(m*K)", "N*m^2" or "C". Units take SI prefixes (k, M, m, u, ...), multiply
 * with *, divide with /, take powers with ^ and group with parentheses. Temperatures are K, C (also degC, °C)
 * and F (also degF, °F); there are no electrical quantities, so C is never coulomb and F never farad
 * @typedef {string} Unit
 */

/**
 * The units of a model, for setUnits() and the `units` key of a config: one unit for each physical quantity,
 * checked against the dimension of that quantity. A quantity not named stays in SI, the default given here.
 * Inputs are read in these units and results are given back in them; the solve itself runs in SI. Only the
 * quantities of the selected model may be named, and the general form PDE and front propagation, whose
 * coefficients have no fixed physical meaning, take no units
 * @typedef {object} Units
 * @property {Unit} [length] - Coordinates, the geometry, the mesh size, the beam deflection and `w`, and the plate's
 *  `thickness` and displacements (default "m")
 * @property {Unit} [temperature] - Boundary temperatures and the result `temperature` (default "K"). A temperature
 *  in C or F converts with its offset; inside another unit, e.g. "W/(m*C)", C and F are temperature differences
 * @property {Unit} [thermalConductivity] - Thermal conductivity (default "W/(m*K)")
 * @property {Unit} [heatTransferCoefficient] - The `h` of a convection condition (default "W/(m^2*K)")
 * @property {Unit} [heatSource] - Volumetric heat source (default "W/m^3")
 * @property {Unit} [velocity] - Boundary velocities and the results `u`, `v` and `velocityMagnitude` of creeping
 *  flow (default "m/s")
 * @property {Unit} [viscosity] - Dynamic viscosity (default "Pa*s")
 * @property {Unit} [pressure] - The creeping flow pressure `p` (default "Pa")
 * @property {Unit} [bendingStiffness] - The beam's `EI` (default "N*m^2")
 * @property {Unit} [distributedLoad] - The beam's `q`, and the `px` and `py` of a plate's edge load (default
 *  "N/m")
 * @property {Unit} [foundationStiffness] - The beam's `c0` (default "N/m^2")
 * @property {Unit} [force] - Nodal forces (default "N")
 * @property {Unit} [moment] - Nodal moments (default "N*m")
 * @property {Unit} [springStiffness] - The `stiffness` of a spring condition (default "N/m")
 * @property {Unit} [angle] - The beam's `rotation` condition and the result `theta` (default "rad")
 * @property {Unit} [youngsModulus] - The plate's `E` (default "Pa")
 * @property {Unit} [stress] - The stresses of the plate (default "Pa")
 */

/**
 * The name of a physical quantity of Units, e.g. "thermalConductivity"
 * @typedef {keyof Units} Quantity
 */

// ─── Config object ────────────────────────────────────────────────

/**
 * A formula as text, e.g. "1 + 0.1 * x" or "if(x < 2, 10, 1)". It may use + - * / ^, the comparisons < > <= >=,
 * if(condition, a, b), the functions sin, cos, tan, asin, acos, atan, sinh, cosh, tanh, exp, log, sqrt, abs,
 * floor, ceil, pow, min and max, the constants pi and e, and the variables x and y (and u where the model allows
 * it). It is parsed by FEAScript, never run as JavaScript
 * @typedef {string} Formula
 */

/**
 * A coefficient in a config object: a constant, a formula, or a JavaScript function. Only constants and
 * formulas can be saved as JSON
 * @typedef {number | Formula | ((...values: number[]) => number)} ConfigCoefficient
 */

/**
 * The mesh settings of a config object: those of setMeshConfig, without the deprecated settings of FEAScript 0.3
 * @typedef {Pick<MeshConfig, "elements" | "elementOrder" | "divisions" | "minAngle" | "maxNodes"> & {
 *  size?: number | Formula | ((x: number, y: number) => number),
 * }} ConfigMeshConfig
 */

/**
 * The settings of the Newton-Raphson method, for the nonlinear models
 * @typedef {object} NewtonOptions
 * @property {number} [maxIterations] - Iteration limit
 * @property {number} [tolerance] - Tolerance on the norm of the increment, relative to that of the solution when the
 *  solution is smaller than 1
 */

/**
 * The parts of a config object common to every model
 * @typedef {object} ModelConfigBase
 * @property {1} [formatVersion] - The version of the config format (1); toConfig() always writes it
 * @property {string} [coreVersion] - The FEAScript version that wrote the config, for information only
 * @property {Exclude<ModelName, `${string}Script`>} model - The model
 * @property {Record<string, ConfigCoefficient>} [coefficients] - The coefficients of the model, by name
 * @property {boolean} [nonlinear] - Solve the general form PDE with the Newton-Raphson method (default false)
 * @property {Record<string, BoundaryCondition | BoundaryCondition[]>} [boundaryConditions] - The boundary
 *  conditions by boundary name (for the Euler-Bernoulli beam, by 1-based node number, one condition or a list)
 * @property {SolverOptions} [solver] - The linear solver
 * @property {NewtonOptions} [newton] - The Newton-Raphson method, for the nonlinear models
 * @property {Units | null} [units] - The units of the inputs and results, as setUnits() takes them; without it, or
 *  with null, every number is used as given and no unit is reported
 */

/**
 * A whole model as one object, for new FEAScriptModel(config) and setConfig(), and returned by toConfig(). The
 * domain is a geometry with its mesh settings, or a mesh. Unknown keys are refused
 * @typedef {ModelConfigBase & (
 *  | { geometry: Geometry, meshConfig: ConfigMeshConfig, mesh?: never }
 *  | { mesh: MeshInput, geometry?: never, meshConfig?: never }
 * )} ModelConfig
 */

/**
 * The options of toConfig()
 * @typedef {object} ToConfigOptions
 * @property {boolean} [json] - Throw INVALID_INPUT, naming each coefficient or mesh size that is a JavaScript
 *  function, instead of returning it: JSON.stringify would drop it without a word (default false)
 */

/**
 * The changes of one run of solveBatch(), in the form of a config object, applied to the config object of the
 * model. Coefficients, meshConfig, boundaryConditions, solver, newton and units change entry by entry (each entry
 * replaced whole); every other key is replaced whole. A geometry drops the mesh of the model, and a mesh drops its
 * geometry and mesh settings
 * @typedef {Partial<ModelConfigBase> & { geometry?: Geometry, meshConfig?: ConfigMeshConfig, mesh?: MeshInput }}
 *  BatchRun
 */

/**
 * The options of solveBatch()
 * @typedef {object} SolveBatchOptions
 * @property {"auto" | number} [threads] - The number of workers: "auto" (default) for one per logical processor,
 *  at most one per run; 1 solves the runs one after another in the calling thread, as the lite build always does
 * @property {AbortSignal} [signal] - Stops the batch and its workers; the promise then rejects with its reason
 * @property {(index: number, result: SolveResult | Error) => void} [onResult] - Called as each run finishes, with
 *  the index of the run and its result, or its error when it fails
 * @property {string | URL} [workerUrl] - In the browser, the URL of feascript-worker.esm.js, for a page built with
 *  a bundler such as Vite or webpack, which does not keep it beside feascript.esm.js
 */

/**
 * The options of new FEAScriptWorker()
 * @typedef {object} FEAScriptWorkerOptions
 * @property {string | URL} [workerUrl] - The URL of feascript-worker.esm.js, for a page built with a bundler such
 *  as Vite or webpack, which does not keep it beside feascript.esm.js
 */

// ─── Results ──────────────────────────────────────────────────────

/**
 * The options of solve() and solveAsync(), which take precedence over those of setModelConfig for one solve
 * @typedef {object} SolveOptions
 * @property {number} [maxIterations] - Iteration limit of the iterative method in use
 * @property {number} [tolerance] - Tolerance of the iterative method in use
 */

/**
 * The options of solveAsync()
 * @typedef {object} SolveAsyncOptions
 * @property {"auto" | number} [threads] - The threads of the iterative solvers ("pcg" and "gmres" with the "jacobi"
 *  preconditioner, and "jacobi"), which give the result of solve() bit for bit on any number of threads. "auto"
 *  uses one thread below 10,000 unknowns and otherwise up to 4. One thread where SharedArrayBuffer is missing (a
 *  page that is not cross-origin isolated) or the workers cannot start; result.info.threads gives the number used
 * @property {object | null} [computeEngine] - For "jacobi-gpu": an initialized WebGPU compute engine to reuse
 *  across solves; when omitted, a temporary one is created for the solve
 * @property {number} [maxIterations] - Iteration limit of the iterative method in use
 * @property {number} [tolerance] - Tolerance of the iterative method in use
 */

/**
 * The run report of a solve, `result.info`, with the same properties for every model and solver method
 * @typedef {object} RunReport
 * @property {SolverMethod} method - The linear solver method used
 * @property {boolean} converged - Always true: a solve that does not converge throws NOT_CONVERGED
 * @property {number | null} iterations - Iterations of the linear solver, summed over the Newton-Raphson
 *  iterations; null for the direct solvers
 * @property {number | null} residual - ‖R − J u‖₂ / ‖R‖₂ of the linear system; null for the frontal solver and
 *  for nonlinear models
 * @property {{ iterations: number, increment: number } | null} newton - The Newton-Raphson iterations and the
 *  norm of the last increment, for nonlinear models; null otherwise
 * @property {{ unknowns: number[] } | null} multigrid - The number of unknowns on each level of the "amg"
 *  preconditioner, from the finest (of the last linear system, for nonlinear models); null without it
 * @property {string | null} preconditioner - The preconditioner of "pcg" ("ic0", "jacobi", "ssor" or "amg") or "gmres"
 *  ("ilu0" or "jacobi"), the one set or the default of the method; null for the other methods
 * @property {number} threads - The threads of the linear solver: 1 for solve(), and the number used by
 *  solveAsync({ threads })
 * @property {number} solveTime - The time of the whole solve, in milliseconds
 */

/**
 * Where the values of a field live. Every field of this version has one value per mesh node
 * @typedef {"nodes"} FieldLocation
 */

/**
 * What a field of a result holds, `result.fieldInfo[name]`
 * @typedef {object} FieldInfo
 * @property {FieldLocation} location - Where the values live
 * @property {string | null} unit - The unit of the values, as set with setUnits() or the SI default of the
 *  quantity, e.g. "C" or "m/s"; null when the model has no units set
 * @property {string} description - The meaning of the field in plain words, e.g. "x-velocity", for labels.
 *  Mentions values that are interpolated rather than solved, such as the creeping flow pressure at the
 *  midside nodes
 */

/**
 * The coordinates of the mesh nodes, as returned by FEAScript 0.4
 * @typedef {{ nodesXCoordinates: ArrayLike<number>, nodesYCoordinates?: ArrayLike<number> }} NodesCoordinates
 */

/**
 * The stresses of a structural plate at the centre of each element, `result.elementStresses`, one value per
 * element in the order of the mesh. They are not averaged between elements, unlike the stresses in `fields`.
 * A positive normal stress is tension. With units set, they are in the units of `length` and `stress`
 * @typedef {object} ElementStresses
 * @property {Float64Array} x - The x coordinate of the centre
 * @property {Float64Array} y - The y coordinate of the centre
 * @property {Float64Array} sigmaX - The normal stress along x
 * @property {Float64Array} sigmaY - The normal stress along y
 * @property {Float64Array} sigmaXY - The shear stress
 */

/**
 * The result of solve() and solveAsync(), the same shape for every model and solver method
 * @typedef {object} SolveResult
 * @property {Exclude<ModelName, `${string}Script`>} model - The model that was solved
 * @property {Mesh} mesh - The mesh that was solved on, in the common mesh structure (as getMesh() returns it)
 * @property {Record<string, Float64Array>} fields - The named fields, one value per mesh node, for every model:
 *  heat conduction `temperature`; general form PDE and front propagation `u`; creeping flow `u`, `v`, `p` and
 *  `velocityMagnitude`; Euler-Bernoulli beam `w` and `theta`; structural plate `displacementMagnitude`, `u`,
 *  `v` and the stresses `sigmaX`, `sigmaY` and `sigmaXY`
 * @property {Record<string, FieldInfo>} fieldInfo - What each field holds, with the same keys as `fields`
 * @property {Partial<Record<Quantity, string>> | null} units - With units set, the unit of every quantity of the
 *  model: the unit set, or the SI unit. The fields, the mesh and the coordinates are in these units. Null
 *  without units
 * @property {RunReport} info - The run report
 * @property {ElementStresses} [elementStresses] - The stresses at the centre of each element, for the
 *  structural plate only
 * @property {Float64Array} solutionVector - The raw unknowns of the linear system, in solver order: one value
 *  per node for heat conduction, the general form PDE and front propagation; `[u, v, p]` with `p` at the corner
 *  nodes only for creeping flow; `[w₀, θ₀, w₁, θ₁, …]` for the beam; `[u₀, v₀, u₁, v₁, …]` for the structural
 *  plate. With units set, they are in SI, as solved. Use `fields` for values per node
 * @property {NodesCoordinates} nodesCoordinates - Deprecated: use `mesh.nodes`. Kept until 0.7.0 at the earliest
 */

/**
 * The result of FEAScriptWorker.solve(): the result of solve(), with the model name and the mesh dimension
 * @typedef {SolveResult & { solverConfig: string, meshDimension: "1D" | "2D" | null }} WorkerSolveResult
 */

/**
 * The model information of FEAScriptWorker.getModelInfo(), which the plot functions take in place of the model
 * @typedef {object} ModelInfo
 * @property {string} solverConfig - The model name
 * @property {Geometry | null} [geometry] - The geometry
 * @property {MeshConfig | null} [meshConfig] - The mesh configuration
 * @property {Mesh | null} [mesh] - The mesh (null before a solve, unless set with setMesh)
 * @property {"1D" | "2D" | null} [meshDimension] - The mesh dimension
 * @property {object} [boundaryConditions] - The boundary conditions
 * @property {SolverMethod} [solverMethod] - The linear solver method
 */

/**
 * A model to plot: the model itself, or its information from a worker
 * @typedef {import("./FEAScript.js").FEAScriptModel | ModelInfo} PlotModel
 */

/**
 * A result to plot: the result of solve(), solveAsync() or FEAScriptWorker.solve(), or an object with its
 * solution vector and node coordinates
 * @typedef {Pick<SolveResult, "solutionVector" | "nodesCoordinates"> & {
 *  fields?: Record<string, Float64Array>,
 *  fieldInfo?: Record<string, FieldInfo>,
 *  units?: SolveResult["units"],
 * }} PlotResult
 */

/**
 * The code of a FEAScriptError
 * @typedef {"INVALID_INPUT" | "UNSUPPORTED_MESH" | "MESH_TOO_FINE" | "UNSUPPORTED_SOLVER" | "NOT_CONVERGED"
 *  | "SINGULAR_MATRIX" | "NON_FINITE_VALUES" | "WORKER_UNAVAILABLE" | "INTERNAL_ERROR"} ErrorCode
 */

export {};
