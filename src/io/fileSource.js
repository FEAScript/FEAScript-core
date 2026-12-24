/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2026 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

// Internal imports
import { describeValue, FEAScriptError } from "../utilities/errors.js";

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
export function readFileSource(file, { name: caller, extensions }) {
  const kind = extensions.length === 1 ? `.${extensions[0]} file` : "mesh file";
  if (typeof file === "string") {
    // A path, e.g. "mesh.msh", given in place of the text: one line that ends in the extension
    const extension = extensions.find((known) => file.trim().toLowerCase().endsWith(`.${known}`));
    if (extension && !/[\n$<*]/.test(file)) {
      // The bytes for importMesh: a VTU file can hold binary data
      const [content, options] =
        caller === "importMesh" ? ["", `, { format: "${extension}" }`] : [', "utf8"', ""];
      throw new FEAScriptError(
        "INVALID_INPUT",
        `${caller} takes the text of a ${kind}, not its path ("${file}"). In Node.js, read the file ` +
          `first: ${caller}(fs.readFileSync("${file}"${content})${options}).`,
      );
    }
    return {
      name: "",
      isText: true,
      text: async () => file,
      bytes: async () => new TextEncoder().encode(file),
    };
  }
  if (file instanceof ArrayBuffer || ArrayBuffer.isView(file)) {
    const bytes = ArrayBuffer.isView(file)
      ? new Uint8Array(file.buffer, file.byteOffset, file.byteLength)
      : new Uint8Array(file);
    return {
      name: "",
      isText: false,
      text: async () => new TextDecoder().decode(bytes),
      bytes: async () => bytes,
    };
  }
  if (typeof file?.text !== "function") {
    throw new FEAScriptError(
      "INVALID_INPUT",
      `${caller} takes the ${kind} as a File or Blob, as its text, or as an object with a text() method; got ` +
        `${file === null ? "null" : Array.isArray(file) ? "an array" : typeof file}.`,
    );
  }
  const text = async () => {
    const content = await file.text();
    if (typeof content !== "string") {
      throw new FEAScriptError(
        "INVALID_INPUT",
        `The text() method of the file given to ${caller} must return the text of the file; got ` +
          `${describeValue(content)}.`,
      );
    }
    return content;
  };
  const isText = typeof file.arrayBuffer !== "function";
  return {
    name: typeof file.name === "string" ? file.name : "",
    isText,
    text,
    bytes: async () =>
      isText ? new TextEncoder().encode(await text()) : new Uint8Array(await file.arrayBuffer()),
  };
}
