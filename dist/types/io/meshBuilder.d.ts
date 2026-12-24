/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2026 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

/**
 * Function to start the import report of a file
 * @param {string} format - The format of the file
 * @returns {MeshImportReport} An empty report
 */
export function createImportReport(format: string): MeshImportReport;
/**
 * Function to count an item in a list of the report, adding it the first time
 * @param {object[]} list - A list of the report
 * @param {object} item - The item, with its name and the line where it was found
 * @param {number} [count] - How many to add
 */
export function countSkipped(list: object[], item: object, count?: number): void;
/**
 * Function to get twice the area of an element from its corners: positive when they run counter-clockwise
 * @param {number[]} corners - The corner nodes, in turn (from 0)
 * @param {ArrayLike<number>} x - The x coordinates of the nodes
 * @param {ArrayLike<number>} y - The y coordinates of the nodes
 * @returns {number} Twice the signed area
 */
export function cornerArea(corners: number[], x: ArrayLike<number>, y: ArrayLike<number>): number;
/**
 * Function to run an element the other way round, from the same first corner
 * @param {number[]} nodes - The nodes: the corners in turn, the middle nodes, the center
 * @returns {number[]} The same nodes in the other direction
 */
export function reverseElement(nodes: number[]): number[];
/**
 * Function to add the elements that were turned to the import report
 * @param {MeshImportReport} report - The report
 * @param {number} count - How many elements were turned
 */
export function reportReversed(report: MeshImportReport, count: number): void;
/**
 * Function to say in the console, in one line, what an import left out
 * @param {MeshImportReport} report - The report
 */
export function logImportReport(report: MeshImportReport): void;
/**
 * Function to build the mesh of a reader. Everything counts from 0, in the order of the file
 * @param {object} input - What the reader found
 * @param {string} input.label - The kind of file, for the messages, e.g. ".inp file"
 * @param {number[]} input.x - The x coordinates of the nodes
 * @param {number[]} input.y - The y coordinates
 * @param {number[]} input.z - The z coordinates
 * @param {Array<{ shape: string, nodes: number[] }>} input.elements - The 2D elements
 * @param {number[][]} [input.lines] - The nodes of the line elements, which mark boundaries
 * @param {Map<string, number[]>} [input.lineSets] - The lines of each boundary
 * @param {Map<string, Array<[number, number]>>} [input.sideSets] - The [element, side] pairs of each boundary
 * @param {Map<string, number[]>} [input.nodeSurfaces] - Boundaries given by their nodes: the outer sides with all
 *  their nodes in the list
 * @param {Map<string, number[]>} [input.nodeSets] - The nodes of each node set
 * @param {Map<string, number[]>} [input.elementSets] - The elements of each element set
 * @param {Map<string, { components: number, values: ArrayLike<number> }>} [input.pointFields] - The point fields
 * @param {Map<string, { components: number, values: ArrayLike<number> }>} [input.cellFields] - The fields of the
 *  elements
 * @param {MeshImportReport} input.report - The import report, completed here
 * @returns {Mesh} The mesh
 * @throws {FEAScriptError} "UNSUPPORTED_MESH" for a mesh that this version cannot solve, "INVALID_INPUT" for a
 *  mesh with an element without area
 */
export function buildMesh(input: {
    label: string;
    x: number[];
    y: number[];
    z: number[];
    elements: Array<{
        shape: string;
        nodes: number[];
    }>;
    lines?: number[][] | undefined;
    lineSets?: Map<string, number[]> | undefined;
    sideSets?: Map<string, [number, number][]> | undefined;
    nodeSurfaces?: Map<string, number[]> | undefined;
    nodeSets?: Map<string, number[]> | undefined;
    elementSets?: Map<string, number[]> | undefined;
    pointFields?: Map<string, {
        components: number;
        values: ArrayLike<number>;
    }> | undefined;
    cellFields?: Map<string, {
        components: number;
        values: ArrayLike<number>;
    }> | undefined;
    report: MeshImportReport;
}): Mesh;
import type { MeshImportReport } from "../types.js";
import type { Mesh } from "../types.js";
