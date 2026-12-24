/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2026 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

/**
 * Function to convert a mesh imported with importGmshMesh to the FEAScript mesh object in the common structure
 * (see meshFormat.js), the form that `model.setMesh(mesh)` takes: the nodal numbering in the FEAScript node order, and the boundary lines turned
 * into element sides, keyed by the name of their physical group (and, as aliases, by their tag minus one, the
 * keys of FEAScript 0.3)
 * @param {object} parsedMesh - Mesh data returned by importGmshMesh (or by a mesh generator in that form)
 * @returns {object} The mesh object
 */
export function toMeshObject(parsedMesh: object): object;
/**
 * Function to import a Gmsh mesh (.msh v2.2 or v4.1 ASCII) of quadrilateral or triangular elements, in the common
 * mesh format (see mesh/meshFormat.js): the boundaries are keyed by the names of the 1D physical groups. It is
 * `importMesh(file, { format: "msh" })`.
 *
 * The fields of the raw import of FEAScript 0.4 (nodalNumbering.quadElements and .triangleElements in the Gmsh
 * node order, boundaryNodePairs, physicalPropMap, boundaryConditions, elementTypes, gmshV, ascii, fltBytes) can
 * still be read, with a warning, until 0.7.0 at the earliest. They are not copied with the mesh (JSON, workers).
 *
 * Elements of other types, e.g. the tetrahedra of a 3D mesh or 8-node quadrilaterals, are left out with a warning
 * and listed in `mesh.importReport`, with the groups and sections left out
 * @param {string | Blob | { text(): Promise<string> }} file - The .msh file: its text, a File or Blob, or any object with a text()
 *  method that resolves to the file contents
 * @returns {Promise<Mesh>} The mesh, for `model.setMesh(mesh)`
 */
export function importGmshMesh(file: string | Blob | {
    text(): Promise<string>;
}): Promise<Mesh>;
/**
 * Function to read a Gmsh mesh (.msh v2.2 or v4.1 ASCII) into the raw import of FEAScript 0.4: the Gmsh node order and the
 * boundary lines as node pairs by physical tag. setMesh still takes this form
 * @param {string | Blob | { text(): Promise<string> }} file - The .msh file, as for importGmshMesh
 * @returns {Promise<object>} The raw import
 */
export function parseGmshMesh(file: string | Blob | {
    text(): Promise<string>;
}): Promise<object>;
/**
 * Function to import a Gmsh mesh (.msh v2.2 or v4.1 ASCII) of quadrilateral or triangular elements, in the common
 * mesh format (see mesh/meshFormat.js): the boundaries are keyed by the names of the 1D physical groups. It is
 * `importMesh(file, { format: "msh" })`.
 *
 * The fields of the raw import of FEAScript 0.4 (nodalNumbering.quadElements and .triangleElements in the Gmsh
 * node order, boundaryNodePairs, physicalPropMap, boundaryConditions, elementTypes, gmshV, ascii, fltBytes) can
 * still be read, with a warning, until 0.7.0 at the earliest. They are not copied with the mesh (JSON, workers).
 *
 * Elements of other types, e.g. the tetrahedra of a 3D mesh or 8-node quadrilaterals, are left out with a warning
 * and listed in `mesh.importReport`, with the groups and sections left out
 * @param {string | Blob | { text(): Promise<string> }} file - The .msh file: its text, a File or Blob, or any object with a text()
 *  method that resolves to the file contents
 * @returns {Promise<Mesh>} The mesh, for `model.setMesh(mesh)`
 */
export function readGmshMesh(file: string | Blob | {
    text(): Promise<string>;
}): Promise<Mesh>;
import type { Mesh } from "../types.js";
