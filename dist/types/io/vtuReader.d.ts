/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2027 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

/**
 * Function to read a VTK XML unstructured grid (.vtu) into the common mesh structure, with its point and cell
 * fields. The data can be ASCII, base64 or raw, inside the arrays or appended, plain or compressed with zlib.
 *
 * VTU has no named boundaries. Line cells mark them, with the integer cell arrays: an array of only 0 and 1 names
 * the boundary of the lines with 1, and any other array gives one boundary per value, "<array> <value>". The same
 * arrays give the element sets, and the integer point arrays of 0 and 1 the node sets
 * @param {FileSource} source - The file
 * @returns {Promise<Mesh>} The mesh
 */
export function readVtuMesh(source: FileSource): Promise<Mesh>;
import type { FileSource } from "./fileSource.js";
import type { Mesh } from "../types.js";
