/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2026 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

/**
 * Function to tell whether a mesh object has the common structure
 * @param {object} mesh - A mesh object
 * @returns {boolean} True when it has elementBlocks and nodes
 */
export function hasCommonStructure(mesh: object): boolean;
/**
 * Function to add the common structure to a mesh object with the fields of FEAScript 0.4. The fields of 0.4 are
 * kept as they are; the coordinate arrays are shared, not copied
 * @param {object} mesh - The mesh object, with nodesXCoordinates, nodalNumbering (from 1), boundaryElements,
 *  meshDimension, elementOrder and elementShape
 * @param {object} [sets] - Named sets of the mesh
 * @param {Record<string, number[]>} [sets.nodeSets] - Nodes by set name (0-based)
 * @param {Record<string, number[]>} [sets.elementSets] - Elements by set name (0-based)
 * @returns {object} The same mesh object, with the common structure added
 */
export function addCommonStructure(mesh: object, { nodeSets, elementSets }?: {
    nodeSets?: Record<string, number[]> | undefined;
    elementSets?: Record<string, number[]> | undefined;
}): object;
/**
 * Function to get twice the area of an element from its corners: positive when they run counter-clockwise
 * @param {number[]} corners - The corner nodes, in turn (from 0)
 * @param {ArrayLike<number>} x - The x coordinates of the nodes
 * @param {ArrayLike<number>} y - The y coordinates of the nodes
 * @returns {number} Twice the signed area
 */
export function cornerArea(corners: number[], x: ArrayLike<number>, y: ArrayLike<number>): number;
/**
 * Function to turn the elements of a mesh built by hand that run the wrong way: clockwise in 2D, or towards smaller x
 * in 1D. They would enter the system with the wrong sign, and give a wrong solution without an error
 * @param {string} type - The element type
 * @param {ArrayLike<number>} x - The x coordinates of the nodes
 * @param {ArrayLike<number> | null} y - The y coordinates, in 2D
 * @param {number[][]} connectivity - The element nodes (0-based)
 * @param {Record<string, Array<[number, number]>>} sides - The [element, side] pairs of each boundary
 * @returns {{ connectivity: number[][], sides: Record<string, Array<[number, number]>>, flat: number }} The nodes and
 *  sides, new arrays where an element was turned, and the first element without area or length (-1 for none)
 */
export function turnElements(type: string, x: ArrayLike<number>, y: ArrayLike<number> | null, connectivity: number[][], sides: Record<string, Array<[number, number]>>): {
    connectivity: number[][];
    sides: Record<string, Array<[number, number]>>;
    flat: number;
};
/**
 * Function to turn the elements of a mesh object in the form of FEAScript 0.4, see turnElements
 * @param {object} mesh - The mesh object, which is changed
 * @returns {object} The same mesh object
 */
export function turnOldMesh(mesh: object): object;
/**
 * Function to check a mesh in the common structure, e.g. one built by hand or loaded from JSON, and to add the
 * fields of FEAScript 0.4 that the solvers use
 * @param {object} mesh - The mesh object, with version, dimension, nodes, elementBlocks and boundaries
 * @returns {object} The same mesh object, checked, with the fields of 0.4 added
 * @throws {FEAScriptError} "INVALID_INPUT" listing every problem found, or "UNSUPPORTED_MESH" for a mesh this
 *  version cannot solve
 */
export function completeCommonStructure(mesh: object): object;
/**
 * The common mesh structure, returned by every mesher and reader and taken by `model.setMesh(mesh)`:
 *
 *  {
 *    version: 1,
 *    dimension: 2,                                  // 1 or 2 (3 is reserved; 0.5.0 solves 1D and 2D)
 *    nodes: { x: [...], y: [...], z: null },         // y is null in 1D, z is null in 1D and 2D
 *    elementBlocks: [                               // the domain elements, one block per element type
 *      { type: "triangle", order: "quadratic", dimension: 2, connectivity: [[n0, n1, ...], ...] },
 *    ],
 *    boundaries: {                                  // keyed by name, e.g. "inlet"
 *      inlet: { dimension: 1, sides: [[element, side], ...], nodes: [n, ...] },
 *    },
 *    nodeSets: { name: [n, ...] },
 *    elementSets: { name: [element, ...] },
 *  }
 *
 * Every index is 0-based: a node is its position in nodes.x, an element its position in the element blocks
 * taken one after another. A boundary has the dimension of an element side: edges (1) of 2D elements, points (0)
 * of 1D elements, and later faces (2) of 3D elements. Its `sides` are the element sides on it, its `nodes` the
 * nodes of those sides, in increasing order.
 *
 * The element types, with the local node order of `connectivity` and the sides of the reference element (the
 * reference coordinates are (ksi) or (ksi, eta), from 0 to 1):
 *
 *  line, linear (2 nodes)       0 --- 1                       sides: 0 = node 0, 1 = node 1
 *  line, quadratic (3 nodes)    0 -- 1 -- 2                   sides: 0 = node 0, 1 = node 2
 *
 *  quadrilateral, linear        1 --- 3       quadratic       2 -- 5 -- 8
 *  (4 nodes)                    |     |       (9 nodes)       |         |
 *                               0 --- 2                       1    4    7
 *                                                             |         |
 *                                                             0 -- 3 -- 6
 *   sides: 0 bottom (eta = 0), 1 left (ksi = 0), 2 top (eta = 1), 3 right (ksi = 1)
 *
 *  triangle, linear             1             quadratic       2
 *  (3 nodes)                    | \           (6 nodes)       | \
 *                               |   \                         1   4
 *                               0 --- 2                       |     \
 *                                                             0--3--5
 *   sides: 0 bottom (eta = 0), 1 left (ksi = 0), 2 the hypotenuse
 *
 * Tetrahedra and hexahedra will follow with 3D. Readers leave out elements of other types.
 *
 * The fields of FEAScript 0.4 (nodesXCoordinates, nodesYCoordinates, nodalNumbering with nodes numbered from 1,
 * boundaryElements, meshDimension, elementOrder, elementShape) stay on the mesh object, made from the common
 * structure, so code written for 0.4 keeps working. They are deprecated and will be removed in 0.7.0 at the
 * earliest.
 */
/** The version of the mesh format, kept in saved meshes so that they can be read by later versions */
export const MESH_FORMAT_VERSION: 1;
export namespace ELEMENT_TYPES {
    namespace line {
        let dimension: number;
        namespace nodeCount {
            let linear: number;
            let quadratic: number;
        }
        let shape: string;
    }
    namespace triangle {
        let dimension_1: number;
        export { dimension_1 as dimension };
        export namespace nodeCount_1 {
            let linear_1: number;
            export { linear_1 as linear };
            let quadratic_1: number;
            export { quadratic_1 as quadratic };
        }
        export { nodeCount_1 as nodeCount };
        let shape_1: string;
        export { shape_1 as shape };
    }
    namespace quadrilateral {
        let dimension_2: number;
        export { dimension_2 as dimension };
        export namespace nodeCount_2 {
            let linear_2: number;
            export { linear_2 as linear };
            let quadratic_2: number;
            export { quadratic_2 as quadratic };
        }
        export { nodeCount_2 as nodeCount };
        let shape_2: string;
        export { shape_2 as shape };
    }
}
