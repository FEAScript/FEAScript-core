/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2027 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

/**
 * The name of a physical model. The names of FEAScript 0.3, with the "Script" suffix, still work with a warning
 */
export type ModelName = "heatConduction" | "generalFormPDE" | "frontPropagation" | "creepingFlow" | "eulerBernoulliBeam" | "heatConductionScript" | "generalFormPDEScript" | "frontPropagationScript" | "creepingFlowScript" | "eulerBernoulliBeamScript";
/**
 * A coefficient of the equation: a constant, or a function of the position evaluated at every integration point,
 * `(x) => ...` in 1D and `(x, y) => ...` in 2D. The nonlinear general form PDE also passes the solution,
 * `(x, u) => ...`. Which coefficients may be constants is said on each model page
 */
export type Coefficient = number | ((...values: number[]) => number);
/**
 * The coefficients of a model, by name: thermalConductivity and heatSource (heat conduction), A, B, C, D and dDdu
 * (general form PDE), viscosity (creeping flow), EI, c0 and q (Euler-Bernoulli beam)
 */
export type CoefficientFunctions = Record<string, Coefficient>;
/**
 * A linear solver method. "pcg" (preconditioned conjugate gradient) needs a symmetric positive definite system;
 * "gmres" (restarted generalized minimal residual) also solves non-symmetric systems, such as advection; "jacobi-gpu"
 * runs with solveAsync()
 */
export type SolverMethod = "lusolve" | "jacobi" | "frontal" | "pcg" | "gmres" | "jacobi-gpu";
/**
 * The linear solver options, the `solver` option of setModelConfig
 */
export type SolverOptions = {
    /**
     * - The linear solver method. Without it, "pcg" for heat conduction, the
     * Euler-Bernoulli beam and the linear general form PDE (falling back to "lusolve" if PCG cannot solve the system,
     * e.g. a PDE with advection), and "lusolve" for the other models
     */
    method?: SolverMethod | undefined;
    /**
     * - Iteration limit of the iterative linear solvers
     */
    maxIterations?: number | undefined;
    /**
     * - Tolerance of the iterative linear solvers, on the residual relative to the
     * right-hand side, and on the same with each equation divided by its diagonal entry, so that small coefficients do
     * not stop them early
     */
    tolerance?: number | undefined;
    /**
     * - The preconditioner of "pcg" (default
     * "ic0"; "jacobi" runs on several threads) or "gmres" (default "ilu0"); only with those methods
     */
    preconditioner?: "jacobi" | "ssor" | "ic0" | "amg" | "ilu0" | undefined;
};
/**
 * A preconditioner of the "pcg" solver: "jacobi" (the diagonal), "ssor" (symmetric Gauss-Seidel), "ic0"
 * (incomplete Cholesky with no fill-in) or "amg" (algebraic multigrid, whose iterations hardly grow with the mesh; not
 * for the Euler-Bernoulli beam)
 */
export type PcgPreconditioner = "jacobi" | "ssor" | "ic0" | "amg";
/**
 * A preconditioner of the "gmres" solver: "ilu0" (incomplete LU with no fill-in) or "jacobi" (the diagonal)
 */
export type GmresPreconditioner = "ilu0" | "jacobi";
/**
 * The options of setModelConfig
 */
export type ModelOptions = {
    /**
     * - The coefficients of the equation
     */
    coefficientFunctions?: CoefficientFunctions | undefined;
    /**
     * - Solve the general form PDE with the Newton-Raphson method (default false)
     */
    nonlinear?: boolean | undefined;
    /**
     * - The linear solver
     */
    solver?: SolverOptions | undefined;
    /**
     * - Iteration limit of Newton-Raphson, and of the linear solver when `solver`
     * does not set it
     */
    maxIterations?: number | undefined;
    /**
     * - Tolerance of Newton-Raphson, and of the linear solver when `solver` does not
     * set it
     */
    tolerance?: number | undefined;
};
/**
 * A point [x, y]
 */
export type Point = [number, number];
/**
 * One boundary of a path: it runs from where the previous one ended to `to`, a point or a polyline. The last
 * boundary may leave out `to`, to close the shape back to the start
 */
export type PathBoundary = {
    /**
     * - The name of the boundary, used as the key of its boundary condition
     */
    name: string;
    /**
     * - The end point, or the points of a polyline
     */
    to?: Point | Point[] | undefined;
};
/**
 * A polygon: a path of named boundaries, a polygon with one name, or a plain list of points
 */
export type Polygon = {
    start: Point;
    boundaries: PathBoundary[];
} | {
    name: string;
    points: Point[];
} | Point[];
/**
 * One boundary of the path of a block: as a PathBoundary, but the name may be left out (an edge shared with
 * another block has none, and an outer edge without a name is in "boundary")
 */
export type BlockPathBoundary = {
    /**
     * - The name of the boundary, used as the key of its boundary condition
     */
    name?: string | undefined;
    /**
     * - The end point
     */
    to?: Point | Point[] | undefined;
};
/**
 * A block of a multi-block geometry: a convex quadrilateral, as a path, a polygon with one name (given to its
 * outer edges) or a plain list of its four corners
 */
export type Block = {
    start: Point;
    boundaries: BlockPathBoundary[];
} | {
    name: string;
    points: Point[];
} | Point[];
/**
 * The domain of setGeometry: a line, a rectangle, a polygon with holes, or quadrilateral blocks that meet edge
 * to edge
 */
export type Geometry = {
    line: number;
} | {
    rectangle: [number, number];
    holes?: Polygon[];
    points?: Point[];
} | {
    shape: Polygon;
    holes?: Polygon[];
    points?: Point[];
} | {
    blocks: Block[];
};
/**
 * The elements along an edge: their number, or graded elements, whose lengths form a geometric series. ratio is the
 * length of the last element over that of the first (default 1, from 1e-6 to 1e6). With symmetric, the elements
 * mirror each other about the middle of the edge, and ratio is the length of the middle element over that of the
 * first and the last: above 1 for small elements at both ends, below 1 for small elements in the middle
 */
export type Division = number | {
    count: number;
    ratio?: number;
    symmetric?: boolean;
};
/**
 * How setMeshConfig meshes the geometry
 */
export type MeshConfig = {
    /**
     * - The element shape (default "quadrilaterals")
     */
    elements?: "quadrilaterals" | "triangles" | undefined;
    /**
     * - The element order (default "linear")
     */
    elementOrder?: "linear" | "quadratic" | undefined;
    /**
     * - The length of an element side; for triangles
     * also a function of position
     */
    size?: number | ((x: number, y: number) => number) | undefined;
    /**
     * - Instead of size: the number
     * of elements of a line, [nx, ny] of a quadrilateral, or for blocks one [nx, ny] for every block or a list of one
     * per block (nx along the first edge of the block, ny along its last). Each number can be
     * { count, ratio, symmetric } for graded elements, from the first corner
     */
    divisions?: Division | [Division, Division] | [Division, Division][] | undefined;
    /**
     * - Triangles: the smallest angle of the elements, in degrees (default 20)
     */
    minAngle?: number | undefined;
    /**
     * - Triangles: the limit on the number of vertices (default 100000)
     */
    maxNodes?: number | undefined;
    /**
     * - Deprecated mesh setting of FEAScript 0.3; use setGeometry
     */
    meshDimension?: "1D" | "2D" | undefined;
    /**
     * - Deprecated mesh setting of FEAScript 0.3; use divisions
     */
    numElementsX?: number | undefined;
    /**
     * - Deprecated mesh setting of FEAScript 0.3; use setGeometry
     */
    maxX?: number | undefined;
    /**
     * - Deprecated mesh setting of FEAScript 0.3; use divisions
     */
    numElementsY?: number | undefined;
    /**
     * - Deprecated mesh setting of FEAScript 0.3; use setGeometry
     */
    maxY?: number | undefined;
    /**
     * - Deprecated mesh setting of FEAScript 0.3; use a shape
     */
    angleLeft?: number | undefined;
    /**
     * - Deprecated mesh setting of FEAScript 0.3; use a shape
     */
    angleRight?: number | undefined;
    /**
     * - Deprecated mesh setting of FEAScript 0.3; use setMesh
     */
    parsedMesh?: Mesh | undefined;
};
/**
 * An element type. Tetrahedra and hexahedra will follow with 3D
 */
export type ElementType = "line" | "triangle" | "quadrilateral";
/**
 * The coordinates of the nodes: y is null in 1D, z is null in 1D and 2D
 */
export type MeshNodes = {
    /**
     * - The x coordinates
     */
    x: ArrayLike<number>;
    /**
     * - The y coordinates
     */
    y: ArrayLike<number> | null;
    /**
     * - The z coordinates
     */
    z: ArrayLike<number> | null;
};
/**
 * A block of elements of one type and order. The local node orders and side numbers of each type are listed in
 * the docs (and in src/mesh/meshFormat.js)
 */
export type ElementBlock = {
    /**
     * - The element type
     */
    type: ElementType;
    /**
     * - The element order
     */
    order: "linear" | "quadratic";
    /**
     * - The dimension of the elements
     */
    dimension: 1 | 2;
    /**
     * - For each element, its nodes (from 0)
     */
    connectivity: number[][];
};
/**
 * A named boundary: the element sides on it, and their nodes
 */
export type MeshBoundary = {
    /**
     * - The dimension of a side: 0 (points of 1D elements), 1 (edges of 2D
     * elements), later 2 (faces of 3D elements)
     */
    dimension: 0 | 1 | 2;
    /**
     * - The [element, side] pairs (elements from 0)
     */
    sides: Array<[number, number]>;
    /**
     * - The nodes of the sides (from 0), in increasing order
     */
    nodes: number[];
};
/**
 * A mesh, as returned by generateQuadrilateralMesh and getMesh, and taken by setMesh: the common mesh structure
 * of every mesher and reader. All indices start at 0, and an element is its position in the element blocks taken
 * one after another. The fields of FEAScript 0.4 (nodesXCoordinates, nodesYCoordinates, nodalNumbering numbered
 * from 1, boundaryElements, meshDimension, elementOrder, elementShape) are still there and deprecated, until
 * 0.7.0 at the earliest
 */
export type Mesh = {
    /**
     * - The version of the mesh format (1), kept in saved meshes
     */
    version: number;
    /**
     * - The dimension of the mesh
     */
    dimension: 1 | 2;
    /**
     * - The coordinates of the nodes
     */
    nodes: MeshNodes;
    /**
     * - The elements, one block per type (one block in this version)
     */
    elementBlocks: ElementBlock[];
    /**
     * - The boundaries by name, the keys of the boundary
     * conditions
     */
    boundaries: Record<string, MeshBoundary>;
    /**
     * - Named sets of nodes (from 0)
     */
    nodeSets: Record<string, number[]>;
    /**
     * - Named sets of elements (from 0)
     */
    elementSets: Record<string, number[]>;
    /**
     * - Imported meshes: what of the file was left out, and what was
     * changed
     */
    importReport?: MeshImportReport | undefined;
    /**
     * - Meshes of a VTU file: its point arrays, one entry per node
     */
    pointFields?: Record<string, MeshField> | undefined;
    /**
     * - Meshes of a VTU file: its cell arrays, one entry per element
     */
    cellFields?: Record<string, MeshField> | undefined;
    /**
     * - Deprecated: use nodes.x
     */
    nodesXCoordinates: ArrayLike<number>;
    /**
     * - Deprecated: use nodes.y
     */
    nodesYCoordinates?: ArrayLike<number> | undefined;
    /**
     * - Deprecated: use dimension
     */
    meshDimension?: "1D" | "2D" | undefined;
    /**
     * - Deprecated: use elementBlocks[0].order
     */
    elementOrder?: "linear" | "quadratic" | undefined;
    /**
     * - Deprecated: use elementBlocks[0].type
     */
    elementShape?: string | undefined;
};
/**
 * A field read with a mesh
 */
export type MeshField = {
    /**
     * - The number of values per node or element: 1 for a scalar, 3 for a vector of VTK
     */
    components: number;
    /**
     * - The values, those of one node or element after another
     */
    values: number[];
};
/**
 * What importMesh left out of a file, and what it changed. Plain data, kept with the mesh
 */
export type MeshImportReport = {
    /**
     * - The format of the file
     */
    format: "msh" | "inp" | "vtu";
    /**
     * - The keywords, sections
     * or arrays of the file that are not read, how many times each comes, and the line of the first (null when it is
     * not known)
     */
    skippedKeywords: Array<{
        name: string;
        count: number;
        line: number | null;
    }>;
    /**
     * - The elements of types that this version cannot use
     */
    skippedElements: Array<{
        name: string;
        dimension: number | null;
        count: number;
        line: number | null;
        gmshType?: number;
    }>;
    /**
     * - The sets, surfaces and groups left out, whole or in part: why, and how many members (0 when the
     * number is not known)
     */
    skippedSets: Array<{
        name: string;
        kind: string;
        reason: string;
        count: number;
        line: number | null;
    }>;
    /**
     * - What was changed: "renumberedNodes",
     * "removedNodes", "movedNodes", "reversedElements", "addedCenterNodes" or "linesAsBoundaries"
     */
    changes: Array<{
        type: string;
        count: number;
        message: string;
    }>;
    /**
     * - What to check before a solve:
     * "incompleteBoundary", "coincidentNodes" or "axisymmetricElements"
     */
    warnings: Array<{
        type: string;
        count: number;
        message: string;
    }>;
};
/**
 * Options of importMesh
 */
export type ImportMeshOptions = {
    /**
     * - The format of the file. Without it, the extension of the file name
     * tells it
     */
    format?: "msh" | "inp" | "vtu" | undefined;
};
/**
 * A mesh to give setMesh: a mesh in the common structure (built by hand, or loaded from JSON), a mesh of a
 * mesher or importMesh, or a mesh object of FEAScript 0.4
 */
export type MeshInput = Mesh | (Pick<Mesh, "dimension" | "nodes" | "elementBlocks"> & {
    version?: number;
    boundaries?: Record<string, Partial<MeshBoundary> & Pick<MeshBoundary, "sides">>;
    nodeSets?: Record<string, number[]>;
    elementSets?: Record<string, number[]>;
}) | object;
/**
 * A boundary condition, as a type and its named parameters
 */
export type BoundaryCondition = {
    type: "constantTemperature";
    temperature: number;
} | {
    type: "convection";
    h: number;
    ambientTemperature: number;
} | {
    type: "symmetry";
} | {
    type: "constantValue";
    value: number;
} | {
    type: "zeroGradient";
} | {
    type: "constantVelocity";
    u: number;
    v: number;
} | {
    type: "stressFree";
} | {
    type: "fixed";
} | {
    type: "pinned";
} | {
    type: "rotationFixed";
} | {
    type: "deflection";
    deflection?: number;
} | {
    type: "rotation";
    rotation?: number;
} | {
    type: "force";
    force: number;
} | {
    type: "moment";
    moment: number;
} | {
    type: "spring";
    stiffness: number;
    referenceDeflection?: number;
};
/**
 * A boundary condition in the array form of FEAScript 0.3, e.g. ["convection", 1, 20]. Deprecated: use a
 * BoundaryCondition object
 */
export type ArrayBoundaryCondition = [string, ...number[]];
/**
 * A unit as text, e.g. "mm", "kN", "W/(m*K)", "N*m^2" or "C". Units take SI prefixes (k, M, m, u, ...), multiply
 * with *, divide with /, take powers with ^ and group with parentheses. Temperatures are K, C (also degC, °C)
 * and F (also degF, °F); there are no electrical quantities, so C is never coulomb and F never farad
 */
export type Unit = string;
/**
 * The units of a model, for setUnits() and the `units` key of a config: one unit for each physical quantity,
 * checked against the dimension of that quantity. A quantity not named stays in SI, the default given here.
 * Inputs are read in these units and results are given back in them; the solve itself runs in SI. Only the
 * quantities of the selected model may be named, and the general form PDE and front propagation, whose
 * coefficients have no fixed physical meaning, take no units
 */
export type Units = {
    /**
     * - Coordinates, the geometry, the mesh size, the beam deflection and `w` (default "m")
     */
    length?: string | undefined;
    /**
     * - Boundary temperatures and the result `temperature` (default "K"). A temperature
     * in C or F converts with its offset; inside another unit, e.g. "W/(m*C)", C and F are temperature differences
     */
    temperature?: string | undefined;
    /**
     * - Thermal conductivity (default "W/(m*K)")
     */
    thermalConductivity?: string | undefined;
    /**
     * - The `h` of a convection condition (default "W/(m^2*K)")
     */
    heatTransferCoefficient?: string | undefined;
    /**
     * - Volumetric heat source (default "W/m^3")
     */
    heatSource?: string | undefined;
    /**
     * - Boundary velocities and the results `u`, `v` and `velocityMagnitude` of creeping
     * flow (default "m/s")
     */
    velocity?: string | undefined;
    /**
     * - Dynamic viscosity (default "Pa*s")
     */
    viscosity?: string | undefined;
    /**
     * - The creeping flow pressure `p` (default "Pa")
     */
    pressure?: string | undefined;
    /**
     * - The beam's `EI` (default "N*m^2")
     */
    bendingStiffness?: string | undefined;
    /**
     * - The beam's `q` (default "N/m")
     */
    distributedLoad?: string | undefined;
    /**
     * - The beam's `c0` (default "N/m^2")
     */
    foundationStiffness?: string | undefined;
    /**
     * - Nodal forces (default "N")
     */
    force?: string | undefined;
    /**
     * - Nodal moments (default "N*m")
     */
    moment?: string | undefined;
    /**
     * - The `stiffness` of a spring condition (default "N/m")
     */
    springStiffness?: string | undefined;
    /**
     * - The beam's `rotation` condition and the result `theta` (default "rad")
     */
    angle?: string | undefined;
};
/**
 * The name of a physical quantity of Units, e.g. "thermalConductivity"
 */
export type Quantity = keyof Units;
/**
 * A formula as text, e.g. "1 + 0.1 * x" or "if(x < 2, 10, 1)". It may use + - * / ^, the comparisons < > <= >=,
 * if(condition, a, b), the functions sin, cos, tan, asin, acos, atan, sinh, cosh, tanh, exp, log, sqrt, abs,
 * floor, ceil, pow, min and max, the constants pi and e, and the variables x and y (and u where the model allows
 * it). It is parsed by FEAScript, never run as JavaScript
 */
export type Formula = string;
/**
 * A coefficient in a config object: a constant, a formula, or a JavaScript function. Only constants and
 * formulas can be saved as JSON
 */
export type ConfigCoefficient = number | Formula | ((...values: number[]) => number);
/**
 * The mesh settings of a config object: those of setMeshConfig, without the deprecated settings of FEAScript 0.3
 */
export type ConfigMeshConfig = Pick<MeshConfig, "elements" | "elementOrder" | "divisions" | "minAngle" | "maxNodes"> & {
    size?: number | Formula | ((x: number, y: number) => number);
};
/**
 * The settings of the Newton-Raphson method, for the nonlinear models
 */
export type NewtonOptions = {
    /**
     * - Iteration limit
     */
    maxIterations?: number | undefined;
    /**
     * - Tolerance on the norm of the increment, relative to that of the solution when the
     * solution is smaller than 1
     */
    tolerance?: number | undefined;
};
/**
 * The parts of a config object common to every model
 */
export type ModelConfigBase = {
    /**
     * - The version of the config format (1); toConfig() always writes it
     */
    formatVersion?: 1 | undefined;
    /**
     * - The FEAScript version that wrote the config, for information only
     */
    coreVersion?: string | undefined;
    /**
     * - The model
     */
    model: Exclude<ModelName, `${string}Script`>;
    /**
     * - The coefficients of the model, by name
     */
    coefficients?: Record<string, ConfigCoefficient> | undefined;
    /**
     * - Solve the general form PDE with the Newton-Raphson method (default false)
     */
    nonlinear?: boolean | undefined;
    /**
     * - The boundary
     * conditions by boundary name (for the Euler-Bernoulli beam, by 1-based node number, one condition or a list)
     */
    boundaryConditions?: Record<string, BoundaryCondition | BoundaryCondition[]> | undefined;
    /**
     * - The linear solver
     */
    solver?: SolverOptions | undefined;
    /**
     * - The Newton-Raphson method, for the nonlinear models
     */
    newton?: NewtonOptions | undefined;
    /**
     * - The units of the inputs and results, as setUnits() takes them; without it, or
     * with null, every number is used as given and no unit is reported
     */
    units?: Units | null | undefined;
};
/**
 * A whole model as one object, for new FEAScriptModel(config) and setConfig(), and returned by toConfig(). The
 * domain is a geometry with its mesh settings, or a mesh. Unknown keys are refused
 */
export type ModelConfig = ModelConfigBase & ({
    geometry: Geometry;
    meshConfig: ConfigMeshConfig;
    mesh?: never;
} | {
    mesh: MeshInput;
    geometry?: never;
    meshConfig?: never;
});
/**
 * The options of toConfig()
 */
export type ToConfigOptions = {
    /**
     * - Throw INVALID_INPUT, naming each coefficient or mesh size that is a JavaScript
     * function, instead of returning it: JSON.stringify would drop it without a word (default false)
     */
    json?: boolean | undefined;
};
/**
 * The changes of one run of solveBatch(), in the form of a config object, applied to the config object of the
 * model. Coefficients, meshConfig, boundaryConditions, solver, newton and units change entry by entry (each entry
 * replaced whole); every other key is replaced whole. A geometry drops the mesh of the model, and a mesh drops its
 * geometry and mesh settings
 */
export type BatchRun = Partial<ModelConfigBase> & {
    geometry?: Geometry;
    meshConfig?: ConfigMeshConfig;
    mesh?: MeshInput;
};
/**
 * The options of solveBatch()
 */
export type SolveBatchOptions = {
    /**
     * - The number of workers: "auto" (default) for one per logical processor,
     * at most one per run; 1 solves the runs one after another in the calling thread, as the lite build always does
     */
    threads?: number | "auto" | undefined;
    /**
     * - Stops the batch and its workers; the promise then rejects with its reason
     */
    signal?: AbortSignal | undefined;
    /**
     * - Called as each run finishes, with
     * the index of the run and its result, or its error when it fails
     */
    onResult?: ((index: number, result: SolveResult | Error) => void) | undefined;
    /**
     * - In the browser, the URL of feascript-worker.esm.js, for a page built with
     * a bundler such as Vite or webpack, which does not keep it beside feascript.esm.js
     */
    workerUrl?: string | URL | undefined;
};
/**
 * The options of new FEAScriptWorker()
 */
export type FEAScriptWorkerOptions = {
    /**
     * - The URL of feascript-worker.esm.js, for a page built with a bundler such
     * as Vite or webpack, which does not keep it beside feascript.esm.js
     */
    workerUrl?: string | URL | undefined;
};
/**
 * The options of solve() and solveAsync(), which take precedence over those of setModelConfig for one solve
 */
export type SolveOptions = {
    /**
     * - Iteration limit of the iterative method in use
     */
    maxIterations?: number | undefined;
    /**
     * - Tolerance of the iterative method in use
     */
    tolerance?: number | undefined;
};
/**
 * The options of solveAsync()
 */
export type SolveAsyncOptions = {
    /**
     * - The threads of the iterative solvers ("pcg" and "gmres" with the "jacobi"
     * preconditioner, and "jacobi"), which give the result of solve() bit for bit on any number of threads. "auto"
     * uses one thread below 10,000 unknowns and otherwise up to 4. One thread where SharedArrayBuffer is missing (a
     * page that is not cross-origin isolated) or the workers cannot start; result.info.threads gives the number used
     */
    threads?: number | "auto" | undefined;
    /**
     * - For "jacobi-gpu": an initialized WebGPU compute engine to reuse
     * across solves; when omitted, a temporary one is created for the solve
     */
    computeEngine?: object | null | undefined;
    /**
     * - Iteration limit of the iterative method in use
     */
    maxIterations?: number | undefined;
    /**
     * - Tolerance of the iterative method in use
     */
    tolerance?: number | undefined;
};
/**
 * The run report of a solve, `result.info`, with the same properties for every model and solver method
 */
export type RunReport = {
    /**
     * - The linear solver method used
     */
    method: SolverMethod;
    /**
     * - Always true: a solve that does not converge throws NOT_CONVERGED
     */
    converged: boolean;
    /**
     * - Iterations of the linear solver, summed over the Newton-Raphson
     * iterations; null for the direct solvers
     */
    iterations: number | null;
    /**
     * - ‖R − J u‖₂ / ‖R‖₂ of the linear system; null for the frontal solver and
     * for nonlinear models
     */
    residual: number | null;
    /**
     * - The Newton-Raphson iterations and the
     * norm of the last increment, for nonlinear models; null otherwise
     */
    newton: {
        iterations: number;
        increment: number;
    } | null;
    /**
     * - The number of unknowns on each level of the "amg"
     * preconditioner, from the finest (of the last linear system, for nonlinear models); null without it
     */
    multigrid: {
        unknowns: number[];
    } | null;
    /**
     * - The preconditioner of "pcg" ("ic0", "jacobi", "ssor" or "amg") or "gmres"
     * ("ilu0" or "jacobi"), the one set or the default of the method; null for the other methods
     */
    preconditioner: string | null;
    /**
     * - The threads of the linear solver: 1 for solve(), and the number used by
     * solveAsync({ threads })
     */
    threads: number;
    /**
     * - The time of the whole solve, in milliseconds
     */
    solveTime: number;
};
/**
 * Where the values of a field live. Every field of this version has one value per mesh node
 */
export type FieldLocation = "nodes";
/**
 * What a field of a result holds, `result.fieldInfo[name]`
 */
export type FieldInfo = {
    /**
     * - Where the values live
     */
    location: FieldLocation;
    /**
     * - The unit of the values, as set with setUnits() or the SI default of the
     * quantity, e.g. "C" or "m/s"; null when the model has no units set
     */
    unit: string | null;
    /**
     * - The meaning of the field in plain words, e.g. "x-velocity", for labels.
     * Mentions values that are interpolated rather than solved, such as the creeping flow pressure at the
     * midside nodes
     */
    description: string;
};
/**
 * The coordinates of the mesh nodes, as returned by FEAScript 0.4
 */
export type NodesCoordinates = {
    nodesXCoordinates: ArrayLike<number>;
    nodesYCoordinates?: ArrayLike<number>;
};
/**
 * The result of solve() and solveAsync(), the same shape for every model and solver method
 */
export type SolveResult = {
    /**
     * - The model that was solved
     */
    model: Exclude<ModelName, `${string}Script`>;
    /**
     * - The mesh that was solved on, in the common mesh structure (as getMesh() returns it)
     */
    mesh: Mesh;
    /**
     * - The named fields, one value per mesh node, for every model:
     * heat conduction `temperature`; general form PDE and front propagation `u`; creeping flow `u`, `v`, `p` and
     * `velocityMagnitude`; Euler-Bernoulli beam `w` and `theta`
     */
    fields: Record<string, Float64Array>;
    /**
     * - What each field holds, with the same keys as `fields`
     */
    fieldInfo: Record<string, FieldInfo>;
    /**
     * - With units set, the unit of every quantity of the
     * model: the unit set, or the SI unit. The fields, the mesh and the coordinates are in these units. Null
     * without units
     */
    units: Partial<Record<Quantity, string>> | null;
    /**
     * - The run report
     */
    info: RunReport;
    /**
     * - The raw unknowns of the linear system, in solver order: one value
     * per node for heat conduction, the general form PDE and front propagation; `[u, v, p]` with `p` at the corner
     * nodes only for creeping flow; `[w₀, θ₀, w₁, θ₁, …]` for the beam. With units set, they are in SI, as solved.
     * Use `fields` for values per node
     */
    solutionVector: Float64Array;
    /**
     * - Deprecated: use `mesh.nodes`. Kept until 0.7.0 at the earliest
     */
    nodesCoordinates: NodesCoordinates;
};
/**
 * The result of FEAScriptWorker.solve(): the result of solve(), with the model name and the mesh dimension
 */
export type WorkerSolveResult = SolveResult & {
    solverConfig: string;
    meshDimension: "1D" | "2D" | null;
};
/**
 * The model information of FEAScriptWorker.getModelInfo(), which the plot functions take in place of the model
 */
export type ModelInfo = {
    /**
     * - The model name
     */
    solverConfig: string;
    /**
     * - The geometry
     */
    geometry?: Geometry | null | undefined;
    /**
     * - The mesh configuration
     */
    meshConfig?: MeshConfig | null | undefined;
    /**
     * - The mesh (null before a solve, unless set with setMesh)
     */
    mesh?: Mesh | null | undefined;
    /**
     * - The mesh dimension
     */
    meshDimension?: "1D" | "2D" | null | undefined;
    /**
     * - The boundary conditions
     */
    boundaryConditions?: object | undefined;
    /**
     * - The linear solver method
     */
    solverMethod?: SolverMethod | undefined;
};
/**
 * A model to plot: the model itself, or its information from a worker
 */
export type PlotModel = import("./FEAScript.js").FEAScriptModel | ModelInfo;
/**
 * A result to plot: the result of solve(), solveAsync() or FEAScriptWorker.solve(), or an object with its
 * solution vector and node coordinates
 */
export type PlotResult = Pick<SolveResult, "solutionVector" | "nodesCoordinates"> & {
    fields?: Record<string, Float64Array>;
    fieldInfo?: Record<string, FieldInfo>;
    units?: SolveResult["units"];
};
/**
 * The code of a FEAScriptError
 */
export type ErrorCode = "INVALID_INPUT" | "UNSUPPORTED_MESH" | "MESH_TOO_FINE" | "UNSUPPORTED_SOLVER" | "NOT_CONVERGED" | "SINGULAR_MATRIX" | "NON_FINITE_VALUES" | "WORKER_UNAVAILABLE" | "INTERNAL_ERROR";
