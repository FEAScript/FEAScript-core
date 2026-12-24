/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2026 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

/**
 * Function to read an Abaqus or CalculiX input file (.inp) into the common mesh structure: *NODE, *ELEMENT, *NSET,
 * *ELSET and *SURFACE, also inside one *PART. The surfaces and the sets of line elements are the boundaries. The
 * other keywords are listed in the import report
 * @param {FileSource} source - The file
 * @returns {Promise<Mesh>} The mesh
 */
export function readInpMesh(source: FileSource): Promise<Mesh>;
import type { FileSource } from "./fileSource.js";
import type { Mesh } from "../types.js";
