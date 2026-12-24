/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2027 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

/**
 * Function to import a 2D mesh of another tool, for `model.setMesh(mesh)`. The formats:
 *  - "msh": Gmsh MSH 2.2 and 4.1, ASCII. The boundaries are the 1D physical groups
 *  - "inp": Abaqus and CalculiX input files. The boundaries are the surfaces (*SURFACE) and the sets of line
 *    elements
 *  - "vtu": VTK XML unstructured grids. The boundaries are the groups of line cells that the integer cell arrays
 *    mark; the point and cell arrays are in `mesh.pointFields` and `mesh.cellFields`
 *
 * `mesh.importReport` lists what was left out and what was changed
 * @param {string | Blob | ArrayBuffer | ArrayBufferView | { name?: string, text(): Promise<string> }} file - The file: a File or Blob, its
 *  text, its bytes, or any object with a text() method that resolves to the text
 * @param {ImportMeshOptions} [options] - The format; without it, the extension of the file name tells it
 * @returns {Promise<Mesh>} The mesh
 * @throws {FEAScriptError} "INVALID_INPUT" for an unknown format or a damaged file, "UNSUPPORTED_MESH" for a mesh
 *  that this version cannot use
 */
export function importMesh(file: string | Blob | ArrayBuffer | ArrayBufferView | {
    name?: string;
    text(): Promise<string>;
}, options?: ImportMeshOptions): Promise<Mesh>;
import type { ImportMeshOptions } from "../types.js";
import type { Mesh } from "../types.js";
