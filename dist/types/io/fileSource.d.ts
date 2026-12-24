/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2026 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

/**
 * The file given to an importer, however it was given
 * @typedef {object} FileSource
 * @property {string} name - The file name, or "" when it is not known
 * @property {boolean} isText - True when only the text is known, so binary data in it is already lost
 * @property {() => Promise<string>} text - The content as text (UTF-8)
 * @property {() => Promise<Uint8Array>} bytes - The content as bytes
 */
/**
 * Function to read the file that importMesh or importGmshMesh is given
 * @param {*} file - The text itself, its bytes (an ArrayBuffer or a typed array, such as a Buffer of Node.js), a
 *  File or Blob, or any object with a text() method
 * @param {object} caller - Who asks, for the messages
 * @param {string} caller.name - The function, e.g. "importMesh"
 * @param {string[]} caller.extensions - The file extensions it reads, without the dot
 * @returns {FileSource} The file
 * @throws {FEAScriptError} "INVALID_INPUT" for anything else, and for a path given in place of the text
 */
export function readFileSource(file: any, { name: caller, extensions }: {
    name: string;
    extensions: string[];
}): FileSource;
/**
 * The file given to an importer, however it was given
 */
export type FileSource = {
    /**
     * - The file name, or "" when it is not known
     */
    name: string;
    /**
     * - True when only the text is known, so binary data in it is already lost
     */
    isText: boolean;
    /**
     * - The content as text (UTF-8)
     */
    text: () => Promise<string>;
    /**
     * - The content as bytes
     */
    bytes: () => Promise<Uint8Array>;
};
