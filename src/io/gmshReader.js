/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2026 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

// Internal imports
import { getBoundarySides } from "../elements/basisFunctions.js";
import { addCommonStructure } from "../mesh/meshFormat.js";
import { readFileSource } from "./fileSource.js";
import {
  cornerArea,
  countSkipped,
  createImportReport,
  logImportReport,
  reportReversed,
  reverseElement,
} from "./meshBuilder.js";
import { FEAScriptError } from "../utilities/errors.js";
import { debugLog, warnLog } from "../utilities/logging.js";

/** @import { Mesh } from "../types.js" */

/**
 * The Gmsh element types that the reader uses: the boundary lines, the 2D elements and the points
 */
const usedGmshTypes = { 1: 1, 8: 1, 2: 2, 9: 2, 3: 2, 10: 2, 15: 0 };
const gmshElementDimensions = {
  1: 1,
  2: 2,
  3: 2,
  4: 3,
  5: 3,
  6: 3,
  7: 3,
  8: 1,
  9: 2,
  10: 2,
  11: 3,
  12: 3,
  13: 3,
  14: 3,
  15: 0,
  16: 2,
  17: 3,
  18: 3,
  19: 3,
  20: 2,
  21: 2,
  26: 1,
};
/**
 * The names of the other common Gmsh element types, for the import report; the others are named by number
 */
const gmshTypeNames = {
  4: "4-node tetrahedra",
  5: "8-node hexahedra",
  6: "6-node prisms",
  7: "5-node pyramids",
  11: "10-node tetrahedra",
  12: "27-node hexahedra",
  13: "18-node prisms",
  14: "14-node pyramids",
  16: "8-node quadrilaterals",
  17: "20-node hexahedra",
  18: "15-node prisms",
  19: "13-node pyramids",
  20: "9-node triangles",
  21: "10-node triangles",
  26: "4-node lines",
};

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
const importGmshMesh = async (file) => {
  const parsedMesh = await parseGmshMesh(file);
  return addDeprecatedRawFields(toMeshObject(parsedMesh), parsedMesh);
};

/**
 * Function to read a Gmsh mesh (.msh v2.2 or v4.1 ASCII) into the raw import of FEAScript 0.4: the Gmsh node order and the
 * boundary lines as node pairs by physical tag. setMesh still takes this form
 * @param {string | Blob | { text(): Promise<string> }} file - The .msh file, as for importGmshMesh
 * @returns {Promise<object>} The raw import
 */
const parseGmshMesh = async (file) => {
  let result = {
    nodesXCoordinates: [],
    nodesYCoordinates: [],
    nodalNumbering: {
      quadElements: [],
      triangleElements: [],
    },
    boundaryElements: [],
    boundaryConditions: [],
    boundaryNodePairs: {},
    gmshV: 0,
    ascii: false,
    fltBytes: "8",
    totalNodesX: 0,
    totalNodesY: 0,
    physicalPropMap: [],
    elementTypes: {},
  };

  // Entities to physical tags map
  const entityPhysicalMap = { points: {}, curves: {}, surfaces: {} };

  // The points and the 2D elements of each physical group, for the node and element sets: the nodes (0-based)
  // by tag, and the elements by tag as [kind, index] pairs, the index being in nodalNumbering[kind]
  result.physicalNodes = {};
  result.physicalElements = {};

  const content = await readFileSource(file, { name: "importGmshMesh", extensions: ["msh"] }).text();
  let lines = content
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l !== "");
  // Validate the Gmsh file format before parsing its contents
  const formatIndex = lines.indexOf("$MeshFormat");

  if (formatIndex === -1 || !lines[formatIndex + 1]) {
    throw new FEAScriptError(
      "UNSUPPORTED_MESH",
      "Missing or invalid Gmsh $MeshFormat section. Save the mesh as Gmsh MSH 4.1 ASCII: set Mesh.MshFileVersion = 4.1 and Mesh.Binary = 0 in Gmsh.",
    );
  }

  const format = lines[formatIndex + 1].split(/\s+/);
  const version = Number(format[0]);
  const isAscii = format[1] === "0";

  if (![2.2, 4.1].includes(version) || !isAscii) {
    throw new FEAScriptError(
      "UNSUPPORTED_MESH",
      `Gmsh format ${format[0]} ${
        isAscii ? "ASCII" : "binary"
      } is not supported. This reader supports Gmsh MSH 2.2 and 4.1 ASCII. Save the mesh as Gmsh MSH 4.1 ASCII: set Mesh.MshFileVersion = 4.1 and Mesh.Binary = 0 in Gmsh.`,
    );
  }

  result.gmshV = version;
  result.ascii = isAscii;
  result.fltBytes = format[2];

  let section = "";
  let lineIndex = 0;

  // Nodes
  let nodeEntityBlocks = 0;
  let totalNodes = 0;
  let nodeBlocksProcessed = 0;
  let currentNodeBlock = { numNodes: 0 };
  let nodeTags = [];
  let nodeTagsCollected = 0;
  let nodeCoordinatesCollected = 0;
  let legacyNodeCountRead = false;
  let legacyNodesProcessed = 0;
  // Node tags with gaps are mapped to compact 1-based indices (null when tags are contiguous)
  let nodeTagToIndex = null;

  // Elements
  let elementEntityBlocks = 0;
  let elementBlocksProcessed = 0;
  let currentElementBlock = { numElements: 0 };
  let elementsProcessedInBlock = 0;
  let maxElementDimension = 0;
  let legacyElementCountRead = false;
  let legacyElementCount = 0;
  let legacyElementsProcessed = 0;
  // A 2.2 file writes an element once per physical group, each time with a new element tag: the copies are
  // found by their type and nodes
  const legacyElements = new Map();
  // The elements of types that the reader does not use, by Gmsh type
  const skippedElements = {};

  let boundaryElementsByTag = {};

  // Entities helpers
  let entityCounts = null;
  let entitiesPhase = null;
  let processedPoints = 0;
  let processedCurves = 0;
  let processedSurfaces = 0;

  // The sections opened and not closed yet, and every section seen, to find a file that is cut off
  const openSections = new Set();
  const seenSections = new Set();
  const sectionMarkers = ["MeshFormat", "PhysicalNames", "Entities", "Nodes", "Elements"];
  result.importReport = createImportReport("msh");
  // A count that sizes the node arrays: a line cut off in the middle can leave it missing
  const readNodeCount = (text) => {
    const count = Number(text);
    if (!Number.isInteger(count) || count < 0) {
      throw new FEAScriptError(
        "INVALID_INPUT",
        `The Gmsh file is incomplete or damaged: the $Nodes section starts with "${lines[lineIndex]}", which ` +
          "has no valid node count. It may be cut off; save or download it again.",
      );
    }
    return count;
  };

  while (lineIndex < lines.length) {
    const line = lines[lineIndex];

    const marker = sectionMarkers.find((name) => line === `$${name}` || line === `$End${name}`);
    if (marker) {
      if (line.startsWith("$End")) openSections.delete(marker);
      else {
        openSections.add(marker);
        seenSections.add(marker);
      }
    } else if (section === "" && /^\$(?!End)[A-Za-z]/.test(line)) {
      // A section the reader does not use, e.g. $Periodic or $NodeData
      countSkipped(result.importReport.skippedKeywords, { name: line });
    }

    // Section switches
    if (line === "$MeshFormat") {
      section = "meshFormat";
      lineIndex++;
      continue;
    }
    if (line === "$EndMeshFormat") {
      section = "";
      lineIndex++;
      continue;
    }
    if (line === "$PhysicalNames") {
      section = "physicalNames";
      lineIndex++;
      continue;
    }
    if (line === "$EndPhysicalNames") {
      section = "";
      lineIndex++;
      continue;
    }
    if (line === "$Entities") {
      section = "entities";
      entitiesPhase = "counts";
      lineIndex++;
      continue;
    }
    if (line === "$EndEntities") {
      section = "";
      entityCounts = null;
      entitiesPhase = null;
      lineIndex++;
      continue;
    }
    if (line === "$Nodes") {
      section = "nodes";
      lineIndex++;
      continue;
    }
    if (line === "$EndNodes") {
      section = "";
      lineIndex++;
      continue;
    }
    if (line === "$Elements") {
      section = "elements";
      lineIndex++;
      continue;
    }
    if (line === "$EndElements") {
      section = "";
      lineIndex++;
      continue;
    }

    const parts = line.split(/\s+/);

    // Physical names
    if (section === "physicalNames") {
      const dimension = parseInt(parts[0], 10);
      const tag = parseInt(parts[1], 10);
      let name = parts.slice(2).join(" ").replace(/^"|"$/g, "");

      result.physicalPropMap.push({ tag, dimension, name });
    }

    // Entities
    else if (section === "entities") {
      if (entitiesPhase === "counts") {
        entityCounts = {
          points: parseInt(parts[0], 10),
          curves: parseInt(parts[1], 10),
          surfaces: parseInt(parts[2], 10),
          volumes: parseInt(parts[3], 10),
        };
        entitiesPhase = "points";
      } else if (entitiesPhase === "points") {
        const numPhysical = parseInt(parts[4], 10);
        entityPhysicalMap.points[parseInt(parts[0], 10)] = readPhysicalTags(parts, 5, numPhysical);
        processedPoints++;
        if (processedPoints === entityCounts.points) entitiesPhase = "curves";
      } else if (entitiesPhase === "curves") {
        const tag = parseInt(parts[0], 10);
        const numPhysical = parseInt(parts[7], 10);
        entityPhysicalMap.curves[tag] = readPhysicalTags(parts, 8, numPhysical);
        processedCurves++;
        if (processedCurves === entityCounts.curves) entitiesPhase = "surfaces";
      } else if (entitiesPhase === "surfaces") {
        const numPhysical = parseInt(parts[7], 10);
        entityPhysicalMap.surfaces[parseInt(parts[0], 10)] = readPhysicalTags(parts, 8, numPhysical);
        processedSurfaces++;
        if (processedSurfaces === entityCounts.surfaces) entitiesPhase = "volumes";
      }
    }

    // Nodes
    else if (section === "nodes") {
      if (version === 2.2) {
        if (!legacyNodeCountRead) {
          totalNodes = readNodeCount(parts[0]);

          result.nodesXCoordinates = new Array(totalNodes).fill(0);
          result.nodesYCoordinates = new Array(totalNodes).fill(0);
          result.nodesZCoordinates = new Array(totalNodes).fill(0);

          nodeTagToIndex = new Map();
          legacyNodeCountRead = true;
        } else if (legacyNodesProcessed < totalNodes) {
          const nodeTag = Number(parts[0]);
          const nodeIndex = legacyNodesProcessed;

          nodeTagToIndex.set(nodeTag, nodeIndex + 1);

          result.nodesXCoordinates[nodeIndex] = Number(parts[1]);
          result.nodesYCoordinates[nodeIndex] = Number(parts[2]);
          result.nodesZCoordinates[nodeIndex] = Number(parts[3]) || 0;

          result.totalNodesX++;
          result.totalNodesY++;
          legacyNodesProcessed++;
        }
      } else if (nodeEntityBlocks === 0) {
        nodeEntityBlocks = parseInt(parts[0], 10);
        totalNodes = readNodeCount(parts[1]);
        const maxNodeTag = parseInt(parts[3], 10);
        if (maxNodeTag !== totalNodes) {
          nodeTagToIndex = new Map();
          debugLog(
            `Gmsh node tags are not contiguous (max tag ${maxNodeTag}, ${totalNodes} nodes); renumbering`,
          );
        }
        result.nodesXCoordinates = new Array(totalNodes).fill(0);
        result.nodesYCoordinates = new Array(totalNodes).fill(0);
        result.nodesZCoordinates = new Array(totalNodes).fill(0);
      } else if (nodeBlocksProcessed < nodeEntityBlocks && currentNodeBlock.numNodes === 0) {
        currentNodeBlock = {
          dim: parseInt(parts[0], 10),
          tag: parseInt(parts[1], 10),
          parametric: parseInt(parts[2], 10),
          numNodes: parseInt(parts[3], 10),
        };
        nodeTags = [];
        nodeTagsCollected = 0;
        nodeCoordinatesCollected = 0;
      } else if (nodeTagsCollected < currentNodeBlock.numNodes) {
        for (let p of parts) {
          nodeTags.push(parseInt(p, 10));
          nodeTagsCollected++;
          if (nodeTagsCollected === currentNodeBlock.numNodes) break;
        }
      } else if (nodeCoordinatesCollected < currentNodeBlock.numNodes) {
        let nodeIndex = nodeTags[nodeCoordinatesCollected] - 1;
        if (nodeTagToIndex) {
          nodeIndex = nodeTagToIndex.size;
          nodeTagToIndex.set(nodeTags[nodeCoordinatesCollected], nodeIndex + 1);
        }
        result.nodesXCoordinates[nodeIndex] = parseFloat(parts[0]);
        result.nodesYCoordinates[nodeIndex] = parseFloat(parts[1]);
        result.nodesZCoordinates[nodeIndex] = parseFloat(parts[2]) || 0;
        result.totalNodesX++;
        result.totalNodesY++;
        nodeCoordinatesCollected++;
        if (nodeCoordinatesCollected === currentNodeBlock.numNodes) {
          nodeBlocksProcessed++;
          currentNodeBlock = { numNodes: 0 };
        }
      }
    }

    // Elements
    else if (section === "elements") {
      if (version === 2.2) {
        if (!legacyElementCountRead) {
          legacyElementCount = Number(parts[0]);
          legacyElementCountRead = true;
        } else if (legacyElementsProcessed < legacyElementCount) {
          const elementType = Number(parts[1]);
          const numTags = Number(parts[2]);
          const physicalTag = numTags > 0 ? Number(parts[3]) : 0;

          const nodeTags = parts.slice(3 + numTags).map(Number);
          const nodeIndices = nodeTags.map((tag) => nodeTagToIndex.get(tag));

          const elementKey = `${elementType} ${nodeTags.join(" ")}`;
          let elementData = legacyElements.get(elementKey);

          if (!elementData) {
            result.elementTypes[elementType] = (result.elementTypes[elementType] || 0) + 1;

            if (elementType in usedGmshTypes) {
              maxElementDimension = Math.max(maxElementDimension, usedGmshTypes[elementType]);
            } else {
              skippedElements[elementType] ??= {
                dimension: gmshElementDimensions[elementType] ?? 0,
                count: 0,
              };
              skippedElements[elementType].count++;
            }

            elementData = {
              elementType,
              nodeIndices,
              kind: null,
              index: null,
            };

            if ([2, 9, 3, 10].includes(elementType)) {
              const kind = [2, 9].includes(elementType) ? "triangleElements" : "quadElements";

              elementData.kind = kind;
              elementData.index = result.nodalNumbering[kind].length;

              result.nodalNumbering[kind].push(nodeIndices);
            }

            legacyElements.set(elementKey, elementData);
          }

          const { kind, index } = elementData;
          const connectivity = elementData.nodeIndices;

          if (elementType === 1 || elementType === 8) {
            (boundaryElementsByTag[physicalTag] ??= []).push(connectivity);
            (result.boundaryNodePairs[physicalTag] ??= []).push(connectivity);
          } else if (elementType === 15) {
            (result.physicalNodes[physicalTag] ??= []).push(connectivity[0] - 1);
          } else if (kind) {
            (result.physicalElements[physicalTag] ??= []).push([kind, index]);
          }

          legacyElementsProcessed++;
        }
      } else {
        if (elementEntityBlocks === 0) {
          elementEntityBlocks = parseInt(parts[0], 10);
        } else if (elementBlocksProcessed < elementEntityBlocks && currentElementBlock.numElements === 0) {
          currentElementBlock = {
            dim: parseInt(parts[0], 10),
            tag: parseInt(parts[1], 10), // entity tag
            elementType: parseInt(parts[2], 10),
            numElements: parseInt(parts[3], 10),
          };

          result.elementTypes[currentElementBlock.elementType] =
            (result.elementTypes[currentElementBlock.elementType] || 0) + currentElementBlock.numElements;
          if (currentElementBlock.elementType in usedGmshTypes) {
            maxElementDimension = Math.max(
              maxElementDimension,
              usedGmshTypes[currentElementBlock.elementType],
            );
          } else {
            skippedElements[currentElementBlock.elementType] ??= {
              dimension: currentElementBlock.dim,
              count: 0,
            };
            skippedElements[currentElementBlock.elementType].count += currentElementBlock.numElements;
          }

          elementsProcessedInBlock = 0;
        } else if (elementsProcessedInBlock < currentElementBlock.numElements) {
          let nodeIndices = parts.slice(1).map((n) => parseInt(n, 10));
          if (nodeTagToIndex) nodeIndices = nodeIndices.map((tag) => nodeTagToIndex.get(tag));

          if (currentElementBlock.elementType === 1 || currentElementBlock.elementType === 8) {
            const physicalTags =
              currentElementBlock.dim === 1
                ? entityPhysicalMap.curves[currentElementBlock.tag] ?? [currentElementBlock.tag]
                : [currentElementBlock.tag];

            physicalTags.forEach((physicalTag) => {
              if (!boundaryElementsByTag[physicalTag]) boundaryElementsByTag[physicalTag] = [];
              boundaryElementsByTag[physicalTag].push(nodeIndices);

              if (!result.boundaryNodePairs[physicalTag]) result.boundaryNodePairs[physicalTag] = [];
              result.boundaryNodePairs[physicalTag].push(nodeIndices);
            });
          } else if (currentElementBlock.elementType === 15) {
            // A point element: its node belongs to the physical groups of its point entity
            (entityPhysicalMap.points[currentElementBlock.tag] ?? []).forEach((tag) => {
              (result.physicalNodes[tag] ??= []).push(nodeIndices[0] - 1);
            });
          } else if ([2, 9, 3, 10].includes(currentElementBlock.elementType)) {
            const kind = [2, 9].includes(currentElementBlock.elementType)
              ? "triangleElements"
              : "quadElements";
            (entityPhysicalMap.surfaces[currentElementBlock.tag] ?? []).forEach((tag) => {
              (result.physicalElements[tag] ??= []).push([kind, result.nodalNumbering[kind].length]);
            });
            result.nodalNumbering[kind].push(nodeIndices);
          }

          elementsProcessedInBlock++;
          if (elementsProcessedInBlock === currentElementBlock.numElements) {
            elementBlocksProcessed++;
            currentElementBlock = { numElements: 0 };
          }
        }
      }
    }
    lineIndex++;
  }

  // A file that is cut off, e.g. by an upload that stopped, must not be read as a smaller mesh
  const cutOff = (what) =>
    new FEAScriptError(
      "INVALID_INPUT",
      `The Gmsh file is incomplete: ${what}. It may be cut off; save or download it again.`,
    );
  if (openSections.size > 0) {
    const open = [...openSections].at(-1);
    throw cutOff(`it ends inside its $${open} section, before $End${open}`);
  }
  const missing = ["Nodes", "Elements"].find((name) => !seenSections.has(name));
  if (missing) throw cutOff(`it has no $${missing} section`);
  if (version === 2.2) {
    if (legacyNodeCountRead && legacyNodesProcessed < totalNodes) {
      throw cutOff(`its $Nodes section declares ${totalNodes} nodes but has ${legacyNodesProcessed}`);
    }
    if (legacyElementCountRead && legacyElementsProcessed < legacyElementCount) {
      throw cutOff(
        `its $Elements section declares ${legacyElementCount} elements but has ${legacyElementsProcessed}`,
      );
    }
  } else {
    if (nodeBlocksProcessed < nodeEntityBlocks) {
      throw cutOff(
        `its $Nodes section declares ${nodeEntityBlocks} blocks but has ${nodeBlocksProcessed} complete`,
      );
    }
    if (elementBlocksProcessed < elementEntityBlocks) {
      throw cutOff(
        `its $Elements section declares ${elementEntityBlocks} blocks but has ${elementBlocksProcessed} complete`,
      );
    }
  }

  // Boundary conditions
  result.physicalPropMap.forEach((prop) => {
    if (prop.dimension === 1) {
      const nodes = boundaryElementsByTag[prop.tag] || [];
      if (nodes.length > 0) {
        result.boundaryConditions.push({
          name: prop.name,
          tag: prop.tag,
          nodes,
        });
      }
    }
  });

  debugLog(`Parsed boundary node pairs by physical tag: ${JSON.stringify(result.boundaryNodePairs)}`);

  if (nodeTagToIndex && [...nodeTagToIndex].some(([tag, index]) => tag !== index)) {
    result.importReport.changes.push({
      type: "renumberedNodes",
      count: nodeTagToIndex.size,
      message:
        "The node tags of the file have gaps or another order. The nodes are numbered from 0, as they come in the file.",
    });
  }

  // Keep only the nodes of the 2D elements, e.g. not those of left-out tetrahedra, which would leave rows of the
  // system matrix empty
  compactNodes(result);

  // What was left out, for the import report
  result.importReport.skippedElements = Object.entries(skippedElements).map(
    ([gmshType, { dimension, count }]) => ({
      gmshType: Number(gmshType),
      name: gmshTypeNames[gmshType] ?? `Gmsh type ${gmshType}`,
      dimension,
      count,
      line: null,
    }),
  );
  const skippedText = result.importReport.skippedElements
    .map(({ name, count }) => `${count} ${name}`)
    .join(", ");
  reportSkippedGroups(result);
  logImportReport(result.importReport);

  // Detect the mesh dimension from the highest-dimensional elements used (lower-dimensional ones are boundaries)
  result.meshDimension = `${maxElementDimension}D`;
  if (result.meshDimension !== "2D") {
    throw new FEAScriptError(
      "UNSUPPORTED_MESH",
      `The Gmsh mesh has no triangles or quadrilaterals of 3, 4, 6 or 9 nodes${
        skippedText ? ` (left out: ${skippedText})` : ""
      }; this version solves 2D meshes of these elements.${
        skippedText ? "" : " In Gmsh, keep a Physical Surface for the domain, or set Mesh.SaveAll = 1."
      }`,
    );
  }

  // Without the 3D elements, the 2D elements of a 3D mesh are faces of the volume: use them only if they are flat
  let [xMin, xMax, yMin, yMax, zMin, zMax] = [Infinity, -Infinity, Infinity, -Infinity, Infinity, -Infinity];
  [result.nodalNumbering.triangleElements, result.nodalNumbering.quadElements].forEach((elements) =>
    elements.forEach((element) =>
      element.forEach((node) => {
        const [x, y, z] = ["X", "Y", "Z"].map((axis) => result[`nodes${axis}Coordinates`][node - 1]);
        [xMin, xMax, yMin, yMax] = [
          Math.min(xMin, x),
          Math.max(xMax, x),
          Math.min(yMin, y),
          Math.max(yMax, y),
        ];
        [zMin, zMax] = [Math.min(zMin, z), Math.max(zMax, z)];
      }),
    ),
  );
  const extent = Math.max(xMax - xMin, yMax - yMin);
  if (zMax - zMin > 1e-9 * Math.max(extent, 1)) {
    throw new FEAScriptError(
      "UNSUPPORTED_MESH",
      `The 2D elements of the Gmsh mesh are not in a plane (z from ${zMin} to ${zMax})${
        skippedText ? `, and its 3D elements were left out (${skippedText})` : ""
      }; this version solves 2D meshes in the xy plane.`,
    );
  }
  debugLog(`Detected mesh dimension from Gmsh mesh: ${result.meshDimension}`);

  // Detect the element order from the Gmsh element types (2/3: linear, 9/10: quadratic triangles/quads)
  const hasLinearElements = Boolean(result.elementTypes[2] || result.elementTypes[3]);
  const hasQuadraticElements = Boolean(result.elementTypes[9] || result.elementTypes[10]);
  if (hasLinearElements && hasQuadraticElements) {
    throw new FEAScriptError(
      "UNSUPPORTED_MESH",
      "Mixed linear and quadratic elements in the same Gmsh mesh are not supported.",
    );
  }
  result.elementOrder = hasQuadraticElements ? "quadratic" : "linear";
  debugLog(`Detected element order from Gmsh mesh: ${result.elementOrder}`);

  return result;
};

/** The Gmsh reader of importMesh */
const readGmshMesh = importGmshMesh;

export { importGmshMesh, parseGmshMesh, readGmshMesh };

/**
 * Function to read the physical tags of an entity from its line in the $Entities section. Gmsh writes a negative
 * tag when the entity is reversed in its group, e.g. Physical Line("left") = {-4}; the sign is not part of the tag
 * @param {string[]} parts - The line, split at the spaces
 * @param {number} start - The position of the first tag
 * @param {number} count - The number of tags
 * @returns {number[]} The physical tags, each once
 */
function readPhysicalTags(parts, start, count) {
  return [...new Set(parts.slice(start, start + count).map((part) => Math.abs(parseInt(part, 10))))];
}

/**
 * Function to remove from a raw import the nodes that no 2D element uses, renumbering the elements, the boundary
 * node pairs and the point sets. Boundary lines and points on removed nodes are dropped
 * @param {object} result - The raw import, changed in place
 */
function compactNodes(result) {
  const totalNodes = result.nodesXCoordinates.length;
  const newNumber = new Int32Array(totalNodes + 1); // 1-based; 0 for a removed node
  const { triangleElements, quadElements } = result.nodalNumbering;
  [triangleElements, quadElements].forEach((elements) =>
    elements.forEach((element) => element.forEach((node) => (newNumber[node] = 1))),
  );
  let count = 0;
  for (let node = 1; node <= totalNodes; node++) if (newNumber[node]) newNumber[node] = ++count;
  if (count === totalNodes || count === 0) return;

  result.importReport.changes.push({
    type: "removedNodes",
    count: totalNodes - count,
    message: `${totalNodes - count} nodes that no 2D element uses were removed.`,
  });
  ["nodesXCoordinates", "nodesYCoordinates", "nodesZCoordinates"].forEach((key) => {
    result[key] = result[key].filter((_, index) => newNumber[index + 1]);
  });
  const renumber = (element) => element.map((node) => newNumber[node]);
  result.nodalNumbering.triangleElements = triangleElements.map(renumber);
  result.nodalNumbering.quadElements = quadElements.map(renumber);
  Object.keys(result.boundaryNodePairs).forEach((tag) => {
    result.boundaryNodePairs[tag] = result.boundaryNodePairs[tag]
      .filter((pair) => pair.every((node) => newNumber[node]))
      .map(renumber);
  });
  result.boundaryConditions.forEach((condition) => {
    condition.nodes = result.boundaryNodePairs[condition.tag] ?? [];
  });
  Object.keys(result.physicalNodes).forEach((tag) => {
    result.physicalNodes[tag] = result.physicalNodes[tag]
      .filter((node) => newNumber[node + 1])
      .map((node) => newNumber[node + 1] - 1);
  });
  result.totalNodesX = count;
  result.totalNodesY = count;
}

/**
 * Function to add to the import report the groups that are not in the mesh: physical groups of volumes, groups
 * whose elements were left out, and boundary lines without a named group
 * @param {object} result - The raw import, whose report is changed in place
 */
function reportSkippedGroups(result) {
  const { skippedSets } = result.importReport;
  const members = [result.physicalNodes, result.boundaryNodePairs, result.physicalElements];
  const kinds = ["node set", "boundary", "element set"];
  result.physicalPropMap.forEach(({ tag, dimension, name }) => {
    if (!Number.isInteger(tag)) return; // The number of names, the first line of the section
    if (dimension === 3) {
      countSkipped(skippedSets, { name, kind: "volume group", reason: "3D elements are left out" }, 0);
    } else if (!members[dimension]?.[tag]?.length) {
      countSkipped(skippedSets, { name, kind: kinds[dimension], reason: "no elements that are used" }, 0);
    }
  });
  const named = new Set(
    result.physicalPropMap.filter(({ dimension }) => dimension === 1).map(({ tag }) => String(tag)),
  );
  Object.entries(result.boundaryNodePairs).forEach(([tag, pairs]) => {
    if (named.has(tag) || pairs.length === 0) return;
    countSkipped(
      skippedSets,
      { name: tag, kind: "boundary", reason: "lines without a named physical group" },
      pairs.length,
    );
  });
}

/** The raw import fields read so far, so that each one warns once */
const warnedRawFields = new Set();

/**
 * Function to define a field of the raw import on an object, as a getter that warns once that it is deprecated.
 * It is not enumerable, so it is not copied with the mesh
 */
function defineDeprecatedField(target, name, value) {
  Object.defineProperty(target, name, {
    get() {
      if (!warnedRawFields.has(name)) {
        warnedRawFields.add(name);
        warnLog(
          `${name} of an imported mesh is deprecated and will be removed in 0.7.0 at the earliest. Use the mesh format: nodes, elementBlocks, boundaries, nodeSets and elementSets.`,
        );
      }
      return value;
    },
    enumerable: false,
    configurable: true,
  });
}

/**
 * Function to keep the fields of the raw import of FEAScript 0.4 readable on the mesh, as deprecated getters
 * @param {object} mesh - The mesh in the common format
 * @param {object} parsedMesh - The raw import
 * @returns {object} The mesh
 */
function addDeprecatedRawFields(mesh, parsedMesh) {
  // The raw nodalNumbering was { quadElements, triangleElements }; the mesh's is an array of elements
  defineDeprecatedField(mesh.nodalNumbering, "quadElements", parsedMesh.nodalNumbering.quadElements);
  defineDeprecatedField(mesh.nodalNumbering, "triangleElements", parsedMesh.nodalNumbering.triangleElements);
  [
    "boundaryNodePairs",
    "physicalPropMap",
    "boundaryConditions",
    "elementTypes",
    "gmshV",
    "ascii",
    "fltBytes",
  ].forEach((name) => defineDeprecatedField(mesh, name, parsedMesh[name]));
  return mesh;
}

/**
 * Function to convert a mesh imported with importGmshMesh to the FEAScript mesh object in the common structure
 * (see meshFormat.js), the form that `model.setMesh(mesh)` takes: the nodal numbering in the FEAScript node order, and the boundary lines turned
 * into element sides, keyed by the name of their physical group (and, as aliases, by their tag minus one, the
 * keys of FEAScript 0.3)
 * @param {object} parsedMesh - Mesh data returned by importGmshMesh (or by a mesh generator in that form)
 * @returns {object} The mesh object
 */
export function toMeshObject(parsedMesh) {
  if (!parsedMesh.nodalNumbering) {
    throw new FEAScriptError("INVALID_INPUT", "No valid nodal numbering found in the parsed mesh.");
  }
  // A mesh converted before. The import itself is left unchanged, so that it can be drawn or used again
  if (parsedMesh.meshObject) return parsedMesh.meshObject;

  // Gmsh writes the elements of a surface in the direction of its curve loop. A clockwise element would enter the
  // system with the wrong sign, so it is turned, in a copy: the import itself stays as in the file
  let reversed = 0;
  const { nodesXCoordinates: x, nodesYCoordinates: y } = parsedMesh;
  const counterClockwise = (elements, cornerCount) =>
    (elements || []).map((nodes) => {
      const corners = nodes.slice(0, cornerCount).map((node) => node - 1);
      if (!(cornerArea(corners, x, y) < 0)) return nodes;
      reversed++;
      return reverseElement(nodes);
    });
  const quadElements = counterClockwise(parsedMesh.nodalNumbering.quadElements, 4);
  const triangleElements = counterClockwise(parsedMesh.nodalNumbering.triangleElements, 3);
  if (reversed > 0 && parsedMesh.importReport) reportReversed(parsedMesh.importReport, reversed);
  debugLog(
    "Initial parsed mesh nodal numbering from Gmsh format: " + JSON.stringify(parsedMesh.nodalNumbering),
  );
  const hasQuadElements = quadElements.length > 0;
  const hasTriangleElements = triangleElements.length > 0;
  if (hasQuadElements && hasTriangleElements) {
    throw new FEAScriptError(
      "UNSUPPORTED_MESH",
      "Mixed quadrilateral and triangular meshes are not supported yet.",
    );
  }
  if (!hasQuadElements && !hasTriangleElements) {
    throw new FEAScriptError(
      "UNSUPPORTED_MESH",
      "The mesh has no 2D elements. In Gmsh, keep a Physical Surface for the domain, or set Mesh.SaveAll = 1.",
    );
  }

  let elementShape;
  const nodalNumbering = [];
  if (hasQuadElements) {
    elementShape = "quad";
    quadElements.forEach((gmshNodes) => {
      if (gmshNodes.length === 4) {
        // Linear quad elements (4 nodes)
        // Gmsh:         FEAScript:
        // 3 --- 2       1 --- 3
        // |     |  -->  |     |
        // 0 --- 1       0 --- 2
        nodalNumbering.push([gmshNodes[0], gmshNodes[3], gmshNodes[1], gmshNodes[2]]);
      } else if (gmshNodes.length === 9) {
        // Quadratic quad elements (9 nodes)
        // Gmsh:         FEAScript:
        // 3--6--2       2--5--8
        // |     |       |     |
        // 7  8  5  -->  1  4  7
        // |     |       |     |
        // 0--4--1       0--3--6
        nodalNumbering.push([
          gmshNodes[0],
          gmshNodes[7],
          gmshNodes[3],
          gmshNodes[4],
          gmshNodes[8],
          gmshNodes[6],
          gmshNodes[1],
          gmshNodes[5],
          gmshNodes[2],
        ]);
      } else {
        throw new FEAScriptError(
          "UNSUPPORTED_MESH",
          `Quadrilateral elements with ${gmshNodes.length} nodes are not supported; use 4-node or 9-node ones.`,
        );
      }
    });
  } else {
    elementShape = "triangle";
    triangleElements.forEach((gmshNodes) => {
      if (gmshNodes.length === 3) {
        // Linear triangular elements (3 nodes)
        // Gmsh:         FEAScript:
        // 2             1
        // | \           | \
        // |   \    -->  |   \
        // 0 --- 1       0 --- 2
        nodalNumbering.push([gmshNodes[0], gmshNodes[2], gmshNodes[1]]);
      } else if (gmshNodes.length === 6) {
        // Quadratic triangular elements (6 nodes)
        // Gmsh:         FEAScript:
        // 2             2
        // | \           | \
        // 5   4    -->  1   4
        // |     \       |     \
        // 0--3--1       0--3--5
        nodalNumbering.push([
          gmshNodes[0],
          gmshNodes[5],
          gmshNodes[2],
          gmshNodes[3],
          gmshNodes[4],
          gmshNodes[1],
        ]);
      } else {
        throw new FEAScriptError(
          "UNSUPPORTED_MESH",
          `Triangular elements with ${gmshNodes.length} nodes are not supported; use 3-node or 6-node ones.`,
        );
      }
    });
  }
  debugLog("Nodal numbering after mapping from Gmsh to FEAScript format: " + JSON.stringify(nodalNumbering));

  const elementOrder = parsedMesh.elementOrder ?? (nodalNumbering[0].length > 4 ? "quadratic" : "linear");

  // Every side of every element, keyed by its two end nodes, to find the element side of a boundary line
  const sides = getBoundarySides("2D", elementOrder, elementShape);
  const sideOf = new Map();
  const sideKey = (a, b) => (a < b ? `${a}-${b}` : `${b}-${a}`);
  nodalNumbering.forEach((element, elementIndex) => {
    Object.entries(sides).forEach(([side, localNodes]) => {
      sideOf.set(sideKey(element[localNodes[0]], element[localNodes[localNodes.length - 1]]), [
        elementIndex,
        Number(side),
      ]);
    });
  });

  // The boundaries: the 1D physical groups, keyed by name. A group without a name is keyed by its tag minus
  // one, the key of FEAScript 0.3, which every group also gets as an alias
  const boundaryElements = {};
  const aliases = {};
  const incompleteBoundaries = {};
  (parsedMesh.physicalPropMap ?? [])
    .filter((prop) => prop.dimension === 1)
    .forEach((prop) => {
      const alias = String(prop.tag - 1);
      let name = prop.name || alias;
      if (boundaryElements[name] !== undefined) name = `${name} (${prop.tag})`;
      boundaryElements[name] = [];
      if (alias !== name) aliases[alias] = name;
      const nodePairs = parsedMesh.boundaryNodePairs?.[prop.tag] ?? [];
      nodePairs.forEach(([node1, node2]) => {
        const found = sideOf.get(sideKey(node1, node2));
        if (found) {
          boundaryElements[name].push(found);
        } else {
          incompleteBoundaries[name] ??= { name: prop.name, tag: prop.tag, missingPairs: 0 };
          incompleteBoundaries[name].missingPairs++;
          warnLog(
            `Could not find element containing boundary nodes ${node1} and ${node2} of boundary "${name}". Boundary may be incomplete.`,
          );
        }
      });
    });
  Object.entries(incompleteBoundaries).forEach(([name, { missingPairs }]) => {
    parsedMesh.importReport?.warnings.push({
      type: "incompleteBoundary",
      count: missingPairs,
      message: `Boundary "${name}" is incomplete: ${missingPairs} of its lines are not on an element side.`,
    });
  });
  debugLog(`Boundary elements by name: ${JSON.stringify(boundaryElements)}`);

  // The node sets: the 0D physical groups; the element sets: the 2D physical groups. A group without a name is
  // keyed by its tag
  const setName = (prop) => prop.name || String(prop.tag);
  const nodeSets = {};
  const elementSets = {};
  const elementKind = elementShape === "quad" ? "quadElements" : "triangleElements";
  (parsedMesh.physicalPropMap ?? []).forEach((prop) => {
    if (prop.dimension === 0 && parsedMesh.physicalNodes?.[prop.tag]) {
      nodeSets[setName(prop)] = [...new Set(parsedMesh.physicalNodes[prop.tag])].sort((a, b) => a - b);
    } else if (prop.dimension === 2 && parsedMesh.physicalElements?.[prop.tag]) {
      elementSets[setName(prop)] = parsedMesh.physicalElements[prop.tag]
        .filter(([kind]) => kind === elementKind)
        .map(([, index]) => index);
    }
  });

  const mesh = addCommonStructure(
    {
      meshDimension: "2D",
      elementOrder,
      elementShape,
      nodesXCoordinates: parsedMesh.nodesXCoordinates,
      nodesYCoordinates: parsedMesh.nodesYCoordinates,
      nodalNumbering,
      boundaryElements,
      aliases,
      incompleteBoundaries,
      totalNodesX: parsedMesh.nodesXCoordinates.length,
      totalNodesY: 1,
      ...(parsedMesh.importReport && { importReport: parsedMesh.importReport }),
    },
    { nodeSets, elementSets },
  );
  // Keep the result on the parsed mesh (not enumerable, so not copied or sent with it), so that a second setMesh
  // of the same import is free
  Object.defineProperty(parsedMesh, "meshObject", { value: mesh, enumerable: false, writable: true });
  return mesh;
}
