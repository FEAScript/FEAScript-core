/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2027 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

// External imports
import { orient2d } from "robust-predicates";

// Internal imports
import { FEAScriptError } from "../utilities/errors.js";

/**
 * The geometry of a model, set with `model.setGeometry(geometry)` and meshed by `setMeshConfig`:
 *  - `{ line: length }`: a 1D domain from x = 0 to x = length, with the boundaries "left" and "right"
 *  - `{ rectangle: [width, height] }`: a 2D rectangle from (0, 0) to (width, height), with the boundaries
 *    "bottom", "right", "top" and "left"
 *  - `{ shape, holes: [polygon, ...], points: [[x, y], ...] }`: a 2D polygon, with or without holes and with
 *    points that must become nodes. A polygon (the shape or a hole) is written in one of three forms:
 *     - a path: `{ start: [x, y], boundaries: [{ name, to }, ...] }`. Each boundary runs from where the previous
 *       one ended (the first from `start`) to `to`, a point or a list of points (a polyline). The last boundary
 *       may leave out `to`: it then closes the polygon back to `start`. Boundaries with the same name form one
 *       boundary of the model. A boundary takes only `name` and `to` in this version; other segment kinds (arcs,
 *       for example) can be added as other keys later
 *     - `{ name, points: [[x, y], ...] }`: a closed polygon whose edges all have one name
 *     - `[[x, y], ...]`: a closed polygon whose edges are in the boundary "boundary" (a shape) or "hole" (a hole)
 *  - `{ blocks: [polygon, ...] }`: a 2D domain made of convex quadrilaterals that meet edge to edge, for a
 *    quadrilateral mesh of a domain that is not one four-sided shape (an L-shape, a T, a ring of blocks). Each block
 *    is a polygon of four points in any of the three forms; in a path, a boundary may leave out its name. The edges
 *    two blocks share are inside the domain and have no name; an outer edge without a name is in the boundary
 *    "boundary" (see readBlocks)
 * The boundary conditions are keyed by these names. The line and the rectangle also accept the numeric keys of
 * the structured meshes of FEAScript 0.3 ("0" to "3", in the order bottom, left, top, right) as aliases, with a
 * deprecation warning
 */

export const isPoint = (point) =>
  Array.isArray(point) && point.length === 2 && Number.isFinite(point[0]) && Number.isFinite(point[1]);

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
export function checkOptions(functionName, options, known, elements) {
  if (options === undefined) return;
  if (options === null || typeof options !== "object" || Array.isArray(options)) {
    throw new FEAScriptError(
      "INVALID_INPUT",
      `The options of ${functionName} must be an object, e.g. { ${known[0]}: ... }; got ${shown(options)}.`,
    );
  }
  if (options.elements !== undefined && options.elements !== elements) {
    throw new FEAScriptError(
      "INVALID_INPUT",
      `${functionName} makes ${elements}; got elements: ${shown(options.elements)}. For ${
        elements === "triangles"
          ? "quadrilaterals, use generateQuadrilateralMesh"
          : "triangles, use generateTriangleMesh"
      }.`,
    );
  }
  const unknown = Object.keys(options).filter((key) => key !== "elements" && !known.includes(key));
  if (unknown.length === 0) return;
  const hint = unknown.includes("maxArea") && known.includes("size") ? " Give the element side as size." : "";
  throw new FEAScriptError(
    "INVALID_INPUT",
    `Unknown option${unknown.length > 1 ? "s" : ""} ${unknown.join(
      ", ",
    )}. Options of ${functionName}: ${known.join(", ")}.${hint}`,
  );
}

export const shown = (value) => {
  if (typeof value === "function") return "a function";
  if (value === undefined) return "undefined";
  if (typeof value === "number" && !Number.isFinite(value)) return String(value);
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
};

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
export function readPolygon(value, label, defaultName, problems, { allowUnnamed = false } = {}) {
  let form = "points";
  const isPointList = (list) => Array.isArray(list) && list.length > 0 && list.every(isPoint);
  const points = [];
  const names = [];

  if (Array.isArray(value)) {
    // A plain list of points
    if (!isPointList(value)) {
      problems.push(`${label} must be a list of [x, y] points of finite numbers; got ${shown(value)}`);
      return null;
    }
    value.forEach((point) => {
      points.push(point);
      names.push(defaultName);
    });
  } else if (value && typeof value === "object" && value.points !== undefined) {
    // { name, points }: one name for every edge
    const unknown = Object.keys(value).filter((key) => key !== "name" && key !== "points");
    unknown.forEach((key) =>
      problems.push(`${label}: unknown setting ${key}; this form takes name and points`),
    );
    const name = value.name ?? defaultName;
    if (typeof name !== "string" || name === "") {
      problems.push(`${label}.name must be a word, the name of the boundary; got ${shown(value.name)}`);
      return null;
    }
    if (!isPointList(value.points)) {
      problems.push(
        `${label}.points must be a list of [x, y] points of finite numbers; got ${shown(value.points)}`,
      );
      return null;
    }
    if (unknown.length > 0) return null;
    form = "named";
    value.points.forEach((point) => {
      points.push(point);
      names.push(name);
    });
  } else if (value && typeof value === "object" && value.start !== undefined) {
    // A path: { start, boundaries: [{ name, to }, ...] }
    const unknown = Object.keys(value).filter((key) => key !== "start" && key !== "boundaries");
    unknown.forEach((key) =>
      problems.push(`${label}: unknown setting ${key}; a path takes start and boundaries`),
    );
    if (!isPoint(value.start)) {
      problems.push(`${label}.start must be an [x, y] point of finite numbers; got ${shown(value.start)}`);
      return null;
    }
    const boundaries = value.boundaries;
    if (!Array.isArray(boundaries) || boundaries.length === 0) {
      problems.push(
        `${label}.boundaries must be a list of boundaries { name, to }; got ${shown(boundaries)}`,
      );
      return null;
    }
    let ok = unknown.length === 0;
    points.push(value.start);
    boundaries.forEach((boundary, index) => {
      const where = `${label}.boundaries[${index}]`;
      if (!boundary || typeof boundary !== "object" || Array.isArray(boundary)) {
        problems.push(`${where} must be a boundary { name, to }; got ${shown(boundary)}`);
        ok = false;
        return;
      }
      Object.keys(boundary)
        .filter((key) => key !== "name" && key !== "to")
        .forEach((key) => {
          problems.push(`${where}: unknown setting ${key}; a boundary takes name and to in this version`);
          ok = false;
        });
      const name = allowUnnamed && boundary.name === undefined ? null : boundary.name;
      if (name !== null && (typeof name !== "string" || name === "")) {
        problems.push(`${where}.name must be a word, the name of the boundary; got ${shown(name)}`);
        ok = false;
      }
      const last = index === boundaries.length - 1;
      let to = boundary.to;
      if (to === undefined) {
        if (!last) {
          problems.push(
            `${where}${
              name === null ? "" : ` ("${name}")`
            } has no "to"; only the last boundary may leave it out, to close the shape`,
          );
          ok = false;
          return;
        }
        to = [value.start];
      } else if (isPoint(to)) {
        to = [to];
      } else if (!isPointList(to)) {
        problems.push(`${where}.to must be an [x, y] point or a list of points; got ${shown(boundary.to)}`);
        ok = false;
        return;
      }
      to.forEach((point) => {
        points.push(point);
        names.push(name);
      });
    });
    if (!ok) return null;
    const first = points[0];
    const end = points[points.length - 1];
    if (first[0] !== end[0] || first[1] !== end[1]) {
      problems.push(
        `${label}: the last boundary ends at (${end[0]}, ${end[1]}), not at the start (${first[0]}, ${first[1]}); end it at the start, or leave out its "to" to close the shape`,
      );
      return null;
    }
    points.pop();
    form = "path";
  } else {
    problems.push(
      `${label} must be a path { start, boundaries: [{ name, to }] }, a polygon { name, points } or a list of [x, y] points; got ${shown(
        value,
      )}`,
    );
    return null;
  }

  // A plain polygon given closed, with its first point repeated at the end
  if (points.length > 1 && names.length === points.length) {
    const first = points[0];
    const end = points[points.length - 1];
    if (first[0] === end[0] && first[1] === end[1]) {
      points.pop();
      names.pop();
    }
  }
  if (points.length < 3) {
    problems.push(`${label} needs at least 3 points; got ${points.length}`);
    return null;
  }
  return { label, points, names, form };
}

/**
 * Function to test whether two segments meet, including at a point of one of them
 */
export function segmentsMeet(ax, ay, bx, by, cx, cy, dx, dy) {
  const d1 = orient2d(cx, cy, dx, dy, ax, ay);
  const d2 = orient2d(cx, cy, dx, dy, bx, by);
  const d3 = orient2d(ax, ay, bx, by, cx, cy);
  const d4 = orient2d(ax, ay, bx, by, dx, dy);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return true;
  const between = (px, py, qx, qy, rx, ry) =>
    Math.min(px, qx) <= rx && rx <= Math.max(px, qx) && Math.min(py, qy) <= ry && ry <= Math.max(py, qy);
  if (d1 === 0 && between(cx, cy, dx, dy, ax, ay)) return true;
  if (d2 === 0 && between(cx, cy, dx, dy, bx, by)) return true;
  if (d3 === 0 && between(ax, ay, bx, by, cx, cy)) return true;
  if (d4 === 0 && between(ax, ay, bx, by, dx, dy)) return true;
  return false;
}

/**
 * Function to locate a point against one polygon: 1 inside, 0 on its boundary, -1 outside (even-odd rule)
 */
export function locateInPolygon(points, x, y) {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [xi, yi] = points[i];
    const [xj, yj] = points[j];
    if (
      orient2d(xi, yi, xj, yj, x, y) === 0 &&
      Math.min(xi, xj) <= x &&
      x <= Math.max(xi, xj) &&
      Math.min(yi, yj) <= y &&
      y <= Math.max(yi, yj)
    ) {
      return 0;
    }
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside ? 1 : -1;
}

/**
 * Function to test whether a point is inside the domain (even-odd rule over the outer polygon and the holes)
 */
export function insideLoops(loops, X, Y, x, y) {
  let inside = false;
  for (const ids of loops) {
    for (let i = 0, j = ids.length - 1; i < ids.length; j = i++) {
      const xi = X[ids[i]];
      const yi = Y[ids[i]];
      const xj = X[ids[j]];
      const yj = Y[ids[j]];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
  }
  return inside;
}

// A coordinate in a message, to 6 significant digits: the full 17 digits of a computed point read as noise
const coordinateText = (value) => String(Number(value.toPrecision(6)));
const pointText = ([x, y]) => `(${coordinateText(x)}, ${coordinateText(y)})`;

// A polygon in a message: its place in the input, with its name when all its edges have one name, e.g.
// holes[1] ("hole B")
const polygonText = ({ label, names, form }) =>
  form !== "points" && names.length > 0 && names.every((name) => name === names[0])
    ? `${label} ("${names[0]}")`
    : label;

// Where two segments that meet cross: their intersection, or a shared end when they are parallel
function meetingPoint(s, t) {
  const [dx, dy] = [s.b[0] - s.a[0], s.b[1] - s.a[1]];
  const [ex, ey] = [t.b[0] - t.a[0], t.b[1] - t.a[1]];
  const denominator = dx * ey - dy * ex;
  if (denominator === 0) return s.a;
  const along = ((t.a[0] - s.a[0]) * ey - (t.a[1] - s.a[1]) * ex) / denominator;
  return [s.a[0] + along * dx, s.a[1] + along * dy];
}

/**
 * Function to check that the polygons of a 2D geometry are simple, that the holes lie inside the shape and not
 * inside each other, and that the points lie inside the domain
 * @param {object} geometry - A normalized geometry (see readGeometry)
 * @returns {string[]} The problems found
 */
function findShapeProblems(geometry) {
  const problems = [];
  const polygons = [...geometry.shapes, ...geometry.holes];

  // Every edge of every polygon
  const edges = [];
  polygons.forEach((polygon, index) => {
    const { label, points } = polygon;
    points.forEach((a, i) => {
      const b = points[(i + 1) % points.length];
      if (a[0] === b[0] && a[1] === b[1]) {
        problems.push(`${label}: points ${i} and ${(i + 1) % points.length} coincide`);
      } else {
        edges.push({ a, b, label, polygon: index });
      }
    });
  });
  if (problems.length > 0) return problems;

  // The polygons must be simple: no two edges cross, touch or overlap, apart from meeting at a shared point
  const edgeText = ({ a, b }) => `from ${pointText(a)} to ${pointText(b)}`;
  const samePoint = (p, q) => p[0] === q[0] && p[1] === q[1];
  // Crossings are reported once for each polygon, or pair of polygons, by name: a circle of many edges would
  // otherwise give a line for each pair of edges
  const crossed = new Set();
  for (let i = 0; i < edges.length; i++) {
    const s = edges[i];
    for (let j = i + 1; j < edges.length; j++) {
      const t = edges[j];
      if ((samePoint(s.a, t.a) && samePoint(s.b, t.b)) || (samePoint(s.a, t.b) && samePoint(s.b, t.a))) {
        problems.push(`the boundary edge ${edgeText(s)} is given twice`);
        continue;
      }
      const shared = [s.a, s.b].find((p) => samePoint(p, t.a) || samePoint(p, t.b));
      if (shared === undefined) {
        const pair = `${s.polygon},${t.polygon}`;
        if (
          !crossed.has(pair) &&
          segmentsMeet(s.a[0], s.a[1], s.b[0], s.b[1], t.a[0], t.a[1], t.b[0], t.b[1])
        ) {
          crossed.add(pair);
          const near = pointText(meetingPoint(s, t));
          problems.push(
            s.polygon === t.polygon
              ? `${polygonText(polygons[s.polygon])} crosses or touches itself near ${near}`
              : `${polygonText(polygons[s.polygon])} and ${polygonText(
                  polygons[t.polygon],
                )} cross or touch near ${near}`,
          );
        }
      } else {
        const p = samePoint(s.a, shared) ? s.b : s.a;
        const q = samePoint(t.a, shared) ? t.b : t.a;
        const collinear = orient2d(shared[0], shared[1], p[0], p[1], q[0], q[1]) === 0;
        const sameWay = (p[0] - shared[0]) * (q[0] - shared[0]) + (p[1] - shared[1]) * (q[1] - shared[1]) > 0;
        if (collinear && sameWay) {
          problems.push(`the boundary edges ${edgeText(s)} and ${edgeText(t)} overlap`);
        }
      }
    }
  }
  if (problems.length > 0) return problems;

  // Every hole lies inside the shape (its points inside or on the shape, with no edge crossing, checked
  // above) and not inside another hole
  const shape = geometry.shapes[0];
  geometry.holes.forEach((hole) => {
    const outsidePoint = hole.points.find((point) => locateInPolygon(shape.points, point[0], point[1]) < 0);
    if (outsidePoint) {
      problems.push(
        `${polygonText(hole)} is not inside the shape: its point ${pointText(outsidePoint)} is outside`,
      );
      return;
    }
    geometry.holes.forEach((other) => {
      if (other === hole) return;
      if (hole.points.every((point) => locateInPolygon(other.points, point[0], point[1]) >= 0)) {
        problems.push(`${polygonText(hole)} is inside ${polygonText(other)}`);
      }
    });
  });
  if (problems.length > 0) return problems;

  // Every point lies inside the domain, or on its boundary
  geometry.points.forEach((point, index) => {
    const inShape = locateInPolygon(shape.points, point[0], point[1]);
    const inHole = geometry.holes.some((hole) => locateInPolygon(hole.points, point[0], point[1]) > 0);
    if (inShape < 0 || inHole) {
      problems.push(`points[${index}] = ${pointText(point)} is outside the domain`);
    }
  });
  return problems;
}

/**
 * Function to read and check the blocks of a geometry `{ blocks }`: quadrilaterals that meet edge to edge, each
 * meshed with the structured mesher and joined into one mesh (see structuredMesh.js)
 *
 * Each block is a polygon of exactly four points, in any of the three forms of a polygon; in the path form a
 * boundary may leave out its name. The blocks must be convex, must not overlap, and must meet corner to corner:
 * an edge of one block either is an edge of another block (a shared, inner edge) or touches no other block
 * except at its corners. The blocks must be connected through their shared edges. An inner edge has no name: a
 * name given to it in the path form is an error, while the one name of the `{ name, points }` form goes to the
 * outer edges of the block only. An outer edge without a name is in the boundary "boundary"
 * @param {Array} blocks - The blocks as given
 * @param {string[]} problems - The problems found, to add to
 * @returns {object[]|null} One `{ label, corners, names }` per block, with the corners counter-clockwise and
 *  `names[i]` the boundary name of the edge from corner i to corner i + 1 (null for a shared edge), and the
 *  shared edges as `neighbours[i] = { block, edge }`; or null when a problem was found
 */
function readBlocks(blocks, problems) {
  if (!Array.isArray(blocks) || blocks.length === 0) {
    problems.push(`blocks must be a list of quadrilaterals; got ${shown(blocks)}.`);
    return null;
  }

  // Each block: four points, counter-clockwise, convex
  const read = [];
  blocks.forEach((value, index) => {
    const label = `blocks[${index}]`;
    const polygon = readPolygon(value, label, null, problems, { allowUnnamed: true });
    if (!polygon) return;
    if (polygon.points.length !== 4) {
      problems.push(`${label} must have exactly 4 corners; it has ${polygon.points.length}.`);
      return;
    }
    let corners = polygon.points.map((point) => point.slice());
    let names = polygon.names.slice();
    // A name given to one edge (the path form), not to the block as a whole
    let explicit = names.map((name) => polygon.form === "path" && name !== null);
    for (let i = 0; i < 4; i++) {
      const next = corners[(i + 1) % 4];
      if (corners[i][0] === next[0] && corners[i][1] === next[1]) {
        problems.push(`${label}: corners ${i} and ${(i + 1) % 4} coincide.`);
        return;
      }
    }
    const signedArea = corners.reduce((sum, [x, y], i) => {
      const [nx, ny] = corners[(i + 1) % 4];
      return sum + x * ny - nx * y;
    }, 0);
    if (signedArea < 0) {
      // Clockwise input: reverse it, starting from the second point, so that the first edge of the block stays
      // the first edge of the input (the one divisions[0] counts), run the other way
      corners = [corners[1], corners[0], corners[3], corners[2]];
      names = [names[0], names[3], names[2], names[1]];
      explicit = [explicit[0], explicit[3], explicit[2], explicit[1]];
    }
    for (let i = 0; i < 4; i++) {
      const [ax, ay] = corners[i];
      const [bx, by] = corners[(i + 1) % 4];
      const [cx, cy] = corners[(i + 2) % 4];
      // orient2d of robust-predicates is negative for a counter-clockwise turn
      if (orient2d(ax, ay, bx, by, cx, cy) >= 0) {
        problems.push(`${label} must be convex; its corner (${bx}, ${by}) turns inwards or is straight.`);
        return;
      }
    }
    const clockwise = signedArea < 0;
    read.push({ label, corners, names, explicit, clockwise, neighbours: [null, null, null, null] });
  });
  if (problems.length > 0) return null;

  const samePoint = (p, q) => p[0] === q[0] && p[1] === q[1];
  const edgeText = (block, i) =>
    `the edge of ${block.label} from ${pointText(block.corners[i])} to ${pointText(
      block.corners[(i + 1) % 4],
    )}`;

  // Pairs of blocks: shared edges, and edges that cross, touch or overlap in any other way
  for (let m = 0; m < read.length; m++) {
    for (let n = m + 1; n < read.length; n++) {
      const A = read[m];
      const B = read[n];
      // One problem for each pair of blocks, the first found
      let reported = false;
      const report = (text) => {
        if (!reported) problems.push(text);
        reported = true;
      };
      for (let i = 0; i < 4; i++) {
        const a = A.corners[i];
        const b = A.corners[(i + 1) % 4];
        for (let j = 0; j < 4; j++) {
          const c = B.corners[j];
          const d = B.corners[(j + 1) % 4];
          if ((samePoint(a, d) && samePoint(b, c)) || (samePoint(a, c) && samePoint(b, d))) {
            // A shared edge (both blocks are counter-clockwise, so it runs the other way in the second)
            A.neighbours[i] = { block: n, edge: j };
            B.neighbours[j] = { block: m, edge: i };
            continue;
          }
          const shared = [a, b].find((p) => samePoint(p, c) || samePoint(p, d));
          if (shared === undefined) {
            if (segmentsMeet(a[0], a[1], b[0], b[1], c[0], c[1], d[0], d[1])) {
              report(
                `${edgeText(A, i)} crosses or touches ${edgeText(
                  B,
                  j,
                )}; blocks must meet corner to corner, along whole edges.`,
              );
            }
          } else {
            const p = samePoint(a, shared) ? b : a;
            const q = samePoint(c, shared) ? d : c;
            const collinear = orient2d(shared[0], shared[1], p[0], p[1], q[0], q[1]) === 0;
            const sameWay =
              (p[0] - shared[0]) * (q[0] - shared[0]) + (p[1] - shared[1]) * (q[1] - shared[1]) > 0;
            if (collinear && sameWay) {
              report(
                `${edgeText(A, i)} and ${edgeText(
                  B,
                  j,
                )} overlap without being the same edge; blocks must meet corner to corner, along whole edges.`,
              );
            }
          }
        }
      }
      // A block inside another, or the same block twice (no edges cross then)
      const centre = (block) => [
        block.corners.reduce((sum, [x]) => sum + x, 0) / 4,
        block.corners.reduce((sum, [, y]) => sum + y, 0) / 4,
      ];
      const [ax, ay] = centre(A);
      const [bx, by] = centre(B);
      if (locateInPolygon(B.corners, ax, ay) >= 0 || locateInPolygon(A.corners, bx, by) >= 0) {
        report(`${A.label} and ${B.label} overlap.`);
      }
    }
  }
  if (problems.length > 0) return null;

  // Connected through shared edges
  const reached = new Set([0]);
  const queue = [0];
  while (queue.length > 0) {
    read[queue.shift()].neighbours.forEach((neighbour) => {
      if (neighbour && !reached.has(neighbour.block)) {
        reached.add(neighbour.block);
        queue.push(neighbour.block);
      }
    });
  }
  read.forEach((block, index) => {
    if (!reached.has(index)) {
      problems.push(
        `${block.label} shares no edge with blocks[0] or the blocks joined to it; the blocks must form one domain, joined along whole edges.`,
      );
    }
  });

  // Names: none on a shared edge, "boundary" on an unnamed outer edge
  read.forEach((block) => {
    for (let i = 0; i < 4; i++) {
      if (block.neighbours[i]) {
        if (block.explicit[i]) {
          problems.push(
            `${edgeText(block, i)} is named "${block.names[i]}", but it is shared with ${
              read[block.neighbours[i].block].label
            }, so it is inside the domain; leave out its name.`,
          );
        }
        block.names[i] = null;
      } else {
        block.names[i] ??= "boundary";
      }
    }
    delete block.explicit;
  });
  if (problems.length > 0) return null;
  return read;
}

/**
 * Function to read and check the geometry given to setGeometry, and to turn it into one form: the dimension,
 * the length of a line, or the shape (one polygon, with its edge names), the holes and the points of a 2D
 * domain, with the aliases of the boundary names
 * @param {object} geometry - `{ line }`, `{ rectangle }` or `{ shape, holes, points }` (see above)
 * @returns {object} `{ meshDimension, length, shapes, holes, points, aliases, kind }`, with `kind` one of
 *  "line", "rectangle" and "polygon"
 * @throws {FEAScriptError} "INVALID_INPUT", listing every problem found
 */
export function readGeometry(geometry) {
  const problems = [];
  if (!geometry || typeof geometry !== "object" || Array.isArray(geometry)) {
    throw new FEAScriptError(
      "INVALID_INPUT",
      `The geometry must be an object: { line: length }, { rectangle: [width, height] } or { shape, holes, points }; got ${shown(
        geometry,
      )}.`,
    );
  }
  const { line, rectangle, shape, blocks, holes = [], points = [] } = geometry;
  const forms = [
    line !== undefined,
    rectangle !== undefined,
    shape !== undefined,
    blocks !== undefined,
  ].filter(Boolean).length;
  if (geometry.shapes !== undefined) {
    throw new FEAScriptError(
      "INVALID_INPUT",
      'The domain is one shape { shape, holes, points }, or quadrilateral blocks that meet edge to edge { blocks }; "shapes" is not a geometry setting.',
    );
  }
  if (forms !== 1) {
    throw new FEAScriptError(
      "INVALID_INPUT",
      `The geometry must be one of { line: length }, { rectangle: [width, height] }, { shape, holes, points } and { blocks }; got ${shown(
        geometry,
      )}.`,
    );
  }
  const unknown = Object.keys(geometry).filter(
    (key) => !["line", "rectangle", "shape", "blocks", "holes", "points"].includes(key),
  );
  unknown.forEach((key) =>
    problems.push(
      `Unknown geometry setting ${key}. Settings: line, rectangle, shape, blocks, holes, points.`,
    ),
  );

  if (blocks !== undefined) {
    if (geometry.holes !== undefined || geometry.points !== undefined) {
      problems.push(
        'Blocks take no holes or points; leave a hole out of the blocks around it, or use a shape with elements: "triangles".',
      );
    }
    const read = readBlocks(blocks, problems);
    FEAScriptError.throwIfAny("INVALID_INPUT", problems);
    const boundaryNames = [];
    read.forEach(({ names }) =>
      names.forEach((name) => {
        if (name !== null && !boundaryNames.includes(name)) boundaryNames.push(name);
      }),
    );
    return {
      kind: "blocks",
      meshDimension: "2D",
      shapes: [],
      holes: [],
      points: [],
      blocks: read,
      boundaryNames,
      aliases: {},
    };
  }

  if (line !== undefined) {
    if (!(Number.isFinite(line) && line > 0)) {
      problems.push(`line must be a positive number, the length of the domain; got ${shown(line)}.`);
    }
    if (holes.length > 0 || points.length > 0) problems.push("A line has no holes or points.");
    FEAScriptError.throwIfAny("INVALID_INPUT", problems);
    return {
      kind: "line",
      meshDimension: "1D",
      length: line,
      shapes: [],
      holes: [],
      points: [],
      boundaryNames: ["left", "right"],
      aliases: { 0: "left", 1: "right" },
    };
  }

  let shapeValue;
  let aliases = {};
  let kind = "polygon";
  if (rectangle !== undefined) {
    const valid =
      Array.isArray(rectangle) &&
      rectangle.length === 2 &&
      rectangle.every((side) => Number.isFinite(side) && side > 0);
    if (!valid) {
      problems.push(`rectangle must be [width, height], two positive numbers; got ${shown(rectangle)}.`);
    }
    FEAScriptError.throwIfAny("INVALID_INPUT", problems);
    const [width, height] = rectangle;
    shapeValue = {
      start: [0, 0],
      boundaries: [
        { name: "bottom", to: [width, 0] },
        { name: "right", to: [width, height] },
        { name: "top", to: [0, height] },
        { name: "left" },
      ],
    };
    // The keys of the structured meshes of FEAScript 0.3, in their order: bottom, left, top, right
    aliases = { 0: "bottom", 1: "left", 2: "top", 3: "right" };
    kind = "rectangle";
  } else {
    shapeValue = shape;
  }
  FEAScriptError.throwIfAny("INVALID_INPUT", problems);

  const normalized = { kind, meshDimension: "2D", shapes: [], holes: [], points: [], aliases };
  const outline = readPolygon(shapeValue, "shape", "boundary", problems);
  if (outline) normalized.shapes.push(outline);
  if (!Array.isArray(holes)) {
    problems.push(`holes must be an array of polygons; got ${shown(holes)}`);
  } else {
    holes.forEach((hole, index) => {
      const loop = readPolygon(hole, `holes[${index}]`, "hole", problems);
      if (loop) normalized.holes.push(loop);
    });
  }
  if (!Array.isArray(points)) {
    problems.push(`points must be an array of [x, y] pairs; got ${shown(points)}`);
  } else {
    points.forEach((point, index) => {
      if (!isPoint(point)) {
        problems.push(`points[${index}] must be an [x, y] pair of finite numbers; got ${shown(point)}`);
      } else {
        normalized.points.push(point);
      }
    });
  }
  FEAScriptError.throwIfAny("INVALID_INPUT", problems);
  FEAScriptError.throwIfAny("INVALID_INPUT", findShapeProblems(normalized));

  // The boundary names, in the order they first appear: the shape first, then the holes
  const boundaryNames = [];
  [...normalized.shapes, ...normalized.holes].forEach(({ names }) => {
    names.forEach((name) => {
      if (!boundaryNames.includes(name)) boundaryNames.push(name);
    });
  });
  normalized.boundaryNames = boundaryNames;
  const nameAliases = Object.values(aliases);
  const clash = boundaryNames.find((name) => aliases[name] !== undefined && !nameAliases.includes(name));
  if (clash) {
    throw new FEAScriptError(
      "INVALID_INPUT",
      `The boundary name "${clash}" is a numeric key kept for the meshes of FEAScript 0.3; use a word as the name.`,
    );
  }
  return normalized;
}

/**
 * Function to turn the mesh settings of FEAScript 0.3 (meshDimension, numElementsX, maxX, numElementsY, maxY,
 * angleLeft, angleRight) into a geometry and a mesh configuration of this version
 * @param {object} meshConfig - The old mesh configuration
 * @returns {object} `{ geometry, meshConfig }` in the new form
 */
export function translateOldMeshConfig(meshConfig) {
  const {
    meshDimension,
    numElementsX,
    numElementsY,
    maxX,
    maxY,
    angleLeft = 90,
    angleRight = 90,
  } = meshConfig;
  const elementOrder = meshConfig.elementOrder ?? "linear";
  const problems = [];
  const checkCount = (name, value) => {
    if (!(Number.isInteger(value) && value > 0)) {
      problems.push(`${name} must be a positive integer; got ${shown(value)}.`);
    }
  };
  const checkLength = (name, value) => {
    if (!(Number.isFinite(value) && value > 0)) {
      problems.push(`${name} must be a positive number; got ${shown(value)}.`);
    }
  };
  if (meshDimension === "1D") {
    checkCount("numElementsX", numElementsX);
    checkLength("maxX", maxX);
    FEAScriptError.throwIfAny("INVALID_INPUT", problems);
    return { geometry: { line: maxX }, meshConfig: { elementOrder, divisions: numElementsX } };
  }
  if (meshDimension === "2D") {
    checkCount("numElementsX", numElementsX);
    checkCount("numElementsY", numElementsY);
    checkLength("maxX", maxX);
    checkLength("maxY", maxY);
    FEAScriptError.throwIfAny("INVALID_INPUT", problems);
    const newMeshConfig = {
      elements: "quadrilaterals",
      elementOrder,
      divisions: [numElementsX, numElementsY],
    };
    if (angleLeft === 90 && angleRight === 90) {
      return { geometry: { rectangle: [maxX, maxY] }, meshConfig: newMeshConfig };
    }
    // The trapezoid of the skewed structured mesh: angles measured inside the domain from the bottom side
    const degToRad = Math.PI / 180;
    const sideX = (angle, start, direction) => {
      const tangent = Math.tan(angle * degToRad);
      return Math.abs(tangent) < 1e-12 ? start : start + (direction * maxY) / tangent;
    };
    const P2 = [sideX(angleRight, maxX, -1), maxY];
    const P3 = [sideX(angleLeft, 0, 1), maxY];
    const geometry = {
      shape: {
        start: [0, 0],
        boundaries: [
          { name: "bottom", to: [maxX, 0] },
          { name: "right", to: P2 },
          { name: "top", to: P3 },
          { name: "left" },
        ],
      },
    };
    return { geometry, meshConfig: newMeshConfig, aliases: { 0: "bottom", 1: "left", 2: "top", 3: "right" } };
  }
  throw new FEAScriptError(
    "INVALID_INPUT",
    `Mesh dimension must be either "1D" or "2D"; got ${shown(meshDimension)}.`,
  );
}
