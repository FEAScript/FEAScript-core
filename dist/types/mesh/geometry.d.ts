/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2026 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

/**
 * Function to show a value in a message
 */
/**
 * Function to refuse options that a mesh generator does not take, which would otherwise be ignored without a word
 * (e.g. maxArea instead of size)
 * @param {string} functionName - The name of the generator, for the message
 * @param {unknown} options - The options as given
 * @param {string[]} known - The options the generator takes
 * @param {string} elements - The elements the generator makes: the elements setting of a meshConfig is accepted
 *   when it matches, so a meshConfig can be passed as it is
 * @throws {FEAScriptError} INVALID_INPUT, naming each unknown option and the options of the generator
 */
export function checkOptions(functionName: string, options: unknown, known: string[], elements: string): void;
/**
 * Function to read one polygon of the input, in one of its three forms (see above), into its points and one
 * boundary name per edge (the edge i goes from point i to point i + 1, and the last edge closes the polygon)
 * @param {*} value - The polygon as given
 * @param {string} label - Where it is, for the messages, e.g. "shape" or "holes[0]"
 * @param {string} defaultName - The name of the edges of a plain list of points
 * @param {string[]} problems - The problems found, to add to
 * @param {object} [options] - `allowUnnamed`: a boundary of a path may leave out its name (the name is then
 *  null), as the inner edges of blocks do
 * @returns {object|null} `{ label, points, names, form }`, with `form` "points", "named" or "path", or null
 *  (with the problem recorded)
 */
export function readPolygon(value: any, label: string, defaultName: string, problems: string[], { allowUnnamed }?: object): object | null;
/**
 * Function to test whether two segments meet, including at a point of one of them
 */
export function segmentsMeet(ax: any, ay: any, bx: any, by: any, cx: any, cy: any, dx: any, dy: any): boolean;
/**
 * Function to locate a point against one polygon: 1 inside, 0 on its boundary, -1 outside (even-odd rule)
 */
export function locateInPolygon(points: any, x: any, y: any): 1 | 0 | -1;
/**
 * Function to test whether a point is inside the domain (even-odd rule over the outer polygon and the holes)
 */
export function insideLoops(loops: any, X: any, Y: any, x: any, y: any): boolean;
/**
 * Function to read and check the geometry given to setGeometry, and to turn it into one form: the dimension,
 * the length of a line, or the shape (one polygon, with its edge names), the holes and the points of a 2D
 * domain, with the aliases of the boundary names
 * @param {object} geometry - `{ line }`, `{ rectangle }` or `{ shape, holes, points }` (see above)
 * @returns {object} `{ meshDimension, length, shapes, holes, points, aliases, kind }`, with `kind` one of
 *  "line", "rectangle" and "polygon"
 * @throws {FEAScriptError} "INVALID_INPUT", listing every problem found
 */
export function readGeometry(geometry: object): object;
/**
 * Function to turn the mesh settings of FEAScript 0.3 (meshDimension, numElementsX, maxX, numElementsY, maxY,
 * angleLeft, angleRight) into a geometry and a mesh configuration of this version
 * @param {object} meshConfig - The old mesh configuration
 * @returns {object} `{ geometry, meshConfig }` in the new form
 */
export function translateOldMeshConfig(meshConfig: object): object;
export function isPoint(point: any): boolean;
export function shown(value: any): string;
