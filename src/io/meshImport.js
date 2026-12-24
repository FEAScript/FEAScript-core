/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2026 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

// Internal imports
import { readFileSource } from "./fileSource.js";
import { readGmshMesh } from "./gmshReader.js";
import { readInpMesh } from "./inpReader.js";
import { readVtuMesh } from "./vtuReader.js";
import { describeValue, FEAScriptError } from "../utilities/errors.js";

/** @import { ImportMeshOptions, Mesh } from "../types.js" */
/** @import { FileSource } from "./fileSource.js" */

/**
 * The mesh readers by format, which is also the file extension. A reader takes the file (a FileSource) and returns
 * a promise of the mesh in the common structure (mesh/meshFormat.js), with its `importReport`: everything of the
 * file that is not in the mesh, and everything the reader changed
 * @type {Record<string, (source: FileSource) => Promise<Mesh>>}
 */
const readers = { msh: readGmshMesh, inp: readInpMesh, vtu: readVtuMesh };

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
export async function importMesh(file, options = {}) {
  const formats = Object.keys(readers);
  const listed = formats.map((name) => `"${name}"`).join(", ");
  if (options === null || typeof options !== "object" || Array.isArray(options)) {
    throw new FEAScriptError(
      "INVALID_INPUT",
      `The options of importMesh must be an object, e.g. { format: "inp" }; got ${describeValue(options)}.`,
    );
  }
  const unknown = Object.keys(options).filter((key) => key !== "format");
  if (unknown.length > 0) {
    throw new FEAScriptError(
      "INVALID_INPUT",
      `Unknown importMesh option ${unknown.join(", ")}. Options: format.`,
    );
  }
  if (options.format !== undefined && !Object.hasOwn(readers, options.format)) {
    throw new FEAScriptError(
      "INVALID_INPUT",
      `Unknown mesh format ${describeValue(options.format)}. Formats: ${listed}.`,
    );
  }
  const source = readFileSource(file, { name: "importMesh", extensions: formats });
  const extension = /\.([^./\\]+)$/.exec(source.name)?.[1].toLowerCase();
  const format = options.format ?? extension;
  if (format === undefined || !Object.hasOwn(readers, format)) {
    throw new FEAScriptError(
      "INVALID_INPUT",
      source.name
        ? `The name "${source.name}" does not tell the mesh format. Give it: importMesh(file, { format }), one of ${listed}.`
        : `importMesh needs the format of a file without a name: importMesh(file, { format }), one of ${listed}.`,
    );
  }
  return readers[format](source);
}
