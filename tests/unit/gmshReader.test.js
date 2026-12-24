/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2027 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

/**
 * Unit tests for the Gmsh reader (importGmshMesh)
 *
 * Uses the test meshes of linear and quadratic quadrilaterals and triangles
 *
 * Covers:
 *  - importGmshMesh returns the common mesh format, which solves like the raw import; the fields of the raw
 *    import of 0.4 can still be read, warn once, and are not copied with the mesh
 *  - Node and element sets: the 0D physical groups become node sets and the 2D ones element sets, by name
 *  - Elements that this version cannot use (tetrahedra, 8-node quadrilaterals) are left out and listed in the
 *    import report; the flat faces of a 3D mesh solve, faces that are not flat and nothing left throw
 *    UNSUPPORTED_MESH
 *  - Clockwise elements: a surface with a clockwise curve loop next to a counter-clockwise one gives the exact
 *    linear temperature, also from the raw import, and the turned elements are in the import report
 *  - Mesh settings detection: the mesh dimension and element order are read from the Gmsh element
 *    types, so a mesh configuration without meshDimension and elementOrder gives the same solution
 *    as one that sets them
 *  - Non-contiguous node tags: each mesh is copied with gaps in its node tags (same geometry and
 *    connectivity) and compared against the original
 *    - No extra (disconnected) nodes are created by the gaps
 *    - Element and boundary node references point to the same coordinates
 *    - The heat conduction solution (lusolve and jacobi) is the same at every element node
 *  - Incomplete boundary: a boundary node pair that is not on an element side makes a condition on that boundary
 *    throw a FEAScriptError (INVALID_INPUT); without a condition on it, the mesh still solves
 *
 * Run: node tests/unit/gmshReader.test.js (or npm test)
 */

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { FEAScriptModel } from "../../src/FEAScript.js";
import { importGmshMesh, parseGmshMesh } from "../../src/io/gmshReader.js";
import { FEAScriptError } from "../../src/utilities/errors.js";
import { basicLog, errorLog } from "../../src/utilities/logging.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const meshesDirectory = path.join(__dirname, "../meshes");

const TOLERANCE = 1e-8;

basicLog("");
basicLog("================================");
basicLog("Unit tests: Gmsh reader");

let passed = 0;
let failed = 0;

function assert(condition, message) {
  if (!condition) {
    errorLog(`FAIL: ${message}`);
    failed++;
  } else {
    basicLog(`PASS: ${message}`);
    passed++;
  }
}

const meshCases = [
  {
    meshFile: "rect_quad_linear.msh",
    elementOrder: "linear",
    solverMethods: ["lusolve"],
  },
  {
    meshFile: "rect_quad_quadratic.msh",
    elementOrder: "quadratic",
    solverMethods: ["lusolve"],
  },
  {
    meshFile: "rect_triang_linear.msh",
    elementOrder: "linear",
    solverMethods: ["lusolve", "jacobi"],
  },
  {
    meshFile: "rect_triang_quadratic.msh",
    elementOrder: "quadratic",
    solverMethods: ["lusolve"],
  },
];

// The physical groups of the meshes: bottom, right, top and left (tags 1 to 4)
const boundaryConditions = {
  bottom: { type: "constantTemperature", temperature: 200 },
  right: { type: "constantTemperature", temperature: 200 },
  top: { type: "convection", h: 1, ambientTemperature: 20 },
  left: { type: "symmetry" },
};

const readMeshFile = (meshFile) => fs.readFileSync(path.join(meshesDirectory, meshFile), "utf8");

// The raw import (Gmsh node order, boundary node pairs by tag), which setMesh still takes
const parseMesh = (meshContent) => parseGmshMesh({ text: async () => meshContent });
const importMesh = (meshContent) => importGmshMesh({ text: async () => meshContent });

// A JSON copy of a mesh, read back as setMesh reads it
const readMeshCopy = (mesh) => {
  const model = new FEAScriptModel();
  model.setMesh(JSON.parse(JSON.stringify(mesh)));
  return model.getMesh();
};

// Coordinates of the nodes referenced by a list of 1-based node numbers
const nodeCoordinates = (mesh, nodeNumbers) =>
  nodeNumbers.map((node) => [mesh.nodesXCoordinates[node - 1], mesh.nodesYCoordinates[node - 1]]);

const largestDifference = (a, b) => {
  const flatB = b.flat(Infinity);
  return Math.max(0, ...a.flat(Infinity).map((value, i) => Math.abs(value - flatB[i])));
};

function runSimulation(parsedMesh, solverMethod) {
  const model = new FEAScriptModel();
  model.setModelConfig("heatConduction", { solver: { method: solverMethod } });
  model.setMesh(parsedMesh);
  Object.entries(boundaryConditions).forEach(([boundaryKey, condition]) => {
    model.addBoundaryCondition(boundaryKey, condition);
  });
  return model.solve({ maxIterations: 200000, tolerance: 1e-10 });
}

// ─── Mesh settings detection ────────────────────────────────────

for (const { meshFile, elementOrder } of meshCases) {
  const meshContent = readMeshFile(meshFile);
  const parsed = await parseMesh(meshContent);
  assert(
    parsed.meshDimension === "2D",
    `${meshFile}: detected mesh dimension '2D' (got '${parsed.meshDimension}')`,
  );
  assert(
    parsed.elementOrder === elementOrder,
    `${meshFile}: detected element order '${elementOrder}' (got '${parsed.elementOrder}')`,
  );

  // The mesh object of the model holds the detected settings (e.g., for plotting), and names its boundaries
  // after the physical groups, with the tags minus one as aliases
  const model = new FEAScriptModel();
  model.setMesh(parsed);
  const mesh = model.getMesh();
  assert(
    model.getMeshDimension() === "2D" && mesh.elementOrder === elementOrder,
    `${meshFile}: mesh dimension '2D' and element order '${elementOrder}' detected (got '${model.getMeshDimension()}' and '${
      mesh.elementOrder
    }')`,
  );
  assert(
    JSON.stringify(Object.keys(mesh.boundaryElements)) ===
      JSON.stringify(["bottom", "right", "top", "left"]) &&
      JSON.stringify(mesh.aliases) === JSON.stringify({ 0: "bottom", 1: "right", 2: "top", 3: "left" }),
    `${meshFile}: boundaries named bottom, right, top, left with the aliases 0 to 3 (got ${Object.keys(
      mesh.boundaryElements,
    ).join(", ")})`,
  );

  // The deprecated keys (tag minus one) give the same solution as the names
  const namedSolution = runSimulation(await parseMesh(meshContent), "lusolve").solutionVector;
  const aliasModel = new FEAScriptModel();
  aliasModel.setModelConfig("heatConduction", { solver: { method: "lusolve" } });
  aliasModel.setMesh(await parseMesh(meshContent));
  Object.entries({
    0: boundaryConditions.bottom,
    1: boundaryConditions.right,
    2: boundaryConditions.top,
    3: boundaryConditions.left,
  }).forEach(([key, condition]) => aliasModel.addBoundaryCondition(key, condition));
  const aliasSolution = aliasModel.solve().solutionVector;
  const solutionDifference = largestDifference(Array.from(aliasSolution), Array.from(namedSolution));
  assert(
    solutionDifference === 0,
    `${meshFile}: same solution with the deprecated numeric boundary keys (largest difference ${solutionDifference})`,
  );
}
// ─── Gmsh 2.2 ASCII support ──────────────────────────────────────

{
  basicLog("");
  basicLog("[Gmsh 2.2 ASCII support]");

  const meshCases = [
    ["rect_quad_linear", "quadElements"],
    ["rect_quad_quadratic", "quadElements"],
    ["rect_triang_linear", "triangleElements"],
  ];

  for (const [name, elementKind] of meshCases) {
    const legacy = await parseMesh(readMeshFile(`${name}_2.2.msh`));
    const current = await parseMesh(readMeshFile(`${name}.msh`));

    assert(legacy.gmshV === 2.2, `${name}: Gmsh 2.2 version detected`);

    assert(
      JSON.stringify(legacy.nodesXCoordinates) === JSON.stringify(current.nodesXCoordinates) &&
        JSON.stringify(legacy.nodesYCoordinates) === JSON.stringify(current.nodesYCoordinates),
      `${name}: identical node coordinates`,
    );

    assert(
      JSON.stringify(legacy.nodalNumbering[elementKind]) ===
        JSON.stringify(current.nodalNumbering[elementKind]),
      `${name}: identical element connectivity`,
    );

    assert(
      JSON.stringify(legacy.boundaryNodePairs) === JSON.stringify(current.boundaryNodePairs),
      `${name}: identical boundary node pairs`,
    );

    const legacySolution = runSimulation(legacy, "lusolve").solutionVector;
    const currentSolution = runSimulation(current, "lusolve").solutionVector;
    const difference = largestDifference(Array.from(legacySolution), Array.from(currentSolution));

    assert(difference < TOLERANCE, `${name}: identical simulation results (difference ${difference})`);
  }
}
// ─── Gmsh 2.2: a surface in two physical groups ─────────────────

{
  basicLog("");
  basicLog("[Gmsh 2.2: a surface in two physical groups]");

  // Gmsh 2.2 writes an element once per physical group, and gives each copy a new element tag. Here the 30
  // quadrilaterals of "domain" (tag 5) are written again for a second group "domain_copy" (tag 6), with the
  // tags 51 to 80
  const originalMesh = readMeshFile("rect_quad_linear_2.2.msh").replace(/\r\n/g, "\n");
  const elementLines = originalMesh
    .slice(originalMesh.indexOf("$Elements\n") + "$Elements\n".length, originalMesh.indexOf("$EndElements"))
    .trim()
    .split("\n")
    .slice(1);
  const copies = elementLines
    .map((line) => line.split(/\s+/))
    .filter((parts) => parts[1] === "3")
    .map((parts, i) =>
      [String(elementLines.length + i + 1), ...parts.slice(1, 3), "6", ...parts.slice(4)].join(" "),
    );
  const twoGroupsMesh = originalMesh
    .replace("$PhysicalNames\n5\n", '$PhysicalNames\n6\n2 6 "domain_copy"\n')
    .replace(`$Elements\n${elementLines.length}\n`, `$Elements\n${elementLines.length + copies.length}\n`)
    .replace("$EndElements", `${copies.join("\n")}\n$EndElements`);

  const twoGroups = await parseMesh(twoGroupsMesh);
  const original = await parseMesh(originalMesh);

  assert(
    copies.length > 0 &&
      twoGroups.nodalNumbering.quadElements.length === original.nodalNumbering.quadElements.length,
    `the ${copies.length} copies with new element tags are not added again (${twoGroups.nodalNumbering.quadElements.length} quadrilaterals)`,
  );
  assert(
    twoGroups.elementTypes[3] === original.elementTypes[3],
    "the copies are not counted again in elementTypes",
  );
  assert(
    JSON.stringify(twoGroups.physicalElements[5]) === JSON.stringify(twoGroups.physicalElements[6]),
    "the elements are in both physical groups",
  );
}
// ─── Gmsh 4.1: a curve in multiple physical groups ──────────────

{
  basicLog("");
  basicLog("[Gmsh 4.1: a curve in multiple physical groups]");

  const mesh = await parseMesh(readMeshFile("rect_multi_physical_lines_4.1.msh"));
  const allTag = mesh.physicalPropMap.find((prop) => prop.name === "all")?.tag;

  const allBoundaryPairs = mesh.boundaryNodePairs[allTag] ?? [];
  const individualBoundaryPairs = [1, 2, 3, 4].flatMap((tag) => mesh.boundaryNodePairs[tag] ?? []);

  const normalizePairs = (pairs) => pairs.map((pair) => [...pair].sort((a, b) => a - b).join(",")).sort();

  assert(
    allTag !== undefined &&
      JSON.stringify(normalizePairs(allBoundaryPairs)) ===
        JSON.stringify(normalizePairs(individualBoundaryPairs)),
    "the boundary lines belong to both their individual groups and the all group",
  );
}

// ─── Gmsh 4.1: reversed entities in physical groups ─────────────

{
  basicLog("");
  basicLog("[Gmsh 4.1: reversed entities in physical groups]");

  // Curves 1 and 4, the surface and a point are reversed in their groups, so their tags are negative in $Entities
  const reversedContent = readMeshFile("rect_reversed_groups_4.1.msh");
  const replaceLine = (content, line, newLine) => {
    if (!content.includes(`\n${line}`)) throw new Error(`The mesh file has no line "${line}"`);
    return content.replace(`\n${line}`, `\n${newLine}`);
  };
  const plainContent = [
    ["1 0 0 0 1 -6", "1 0 0 0 1 6"],
    ["1 0 0 0 4 0 0 1 -1 2", "1 0 0 0 4 0 0 1 1 2"],
    ["4 0 0 0 0 2 0 1 -4 2", "4 0 0 0 0 2 0 1 4 2"],
    ["1 0 0 0 4 2 0 1 -5 4", "1 0 0 0 4 2 0 1 5 4"],
  ].reduce((content, [line, newLine]) => replaceLine(content, line, newLine), reversedContent);

  const plain = await importMesh(plainContent);
  const reversed = await importMesh(reversedContent);
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  assert(
    reversed.boundaries.left.sides.length > 0 && same(reversed.boundaries, plain.boundaries),
    "reversed curves give the same boundaries",
  );
  assert(
    reversed.elementSets.domain?.length > 0 && same(reversed.elementSets, plain.elementSets),
    "a reversed surface gives the same element set",
  );
  assert(
    reversed.nodeSets.corner?.length === 1 && same(reversed.nodeSets, plain.nodeSets),
    "a reversed point gives the same node set",
  );
  assert(
    same(
      Array.from(runSimulation(reversed, "lusolve").solutionVector),
      Array.from(runSimulation(plain, "lusolve").solutionVector),
    ),
    "reversed entities give the same solution",
  );

  const twiceContent = replaceLine(plainContent, "4 0 0 0 0 2 0 1 4 2", "4 0 0 0 0 2 0 2 4 -4 2");
  assert(
    same((await importMesh(twiceContent)).boundaries, plain.boundaries),
    "a curve listed in both directions, {4, -4}, adds its sides once",
  );
}

// ─── Unsupported Gmsh formats ────────────────────────────────────

{
  basicLog("");
  basicLog("[Unsupported Gmsh formats]");

  const mesh41 = readMeshFile("rect_quad_linear.msh");

  const binaryMesh = mesh41.replace("4.1 0 8", "4.1 1 8");
  const unsupportedVersionMesh = mesh41.replace("4.1 0 8", "3.0 0 8");
  const missingFormatMesh = mesh41.replace(/\$MeshFormat\s*\n[^\n]*\n\$EndMeshFormat\s*/, "");

  const cases = [
    {
      name: "binary Gmsh format",
      content: binaryMesh,
      messageIncludes: ["4.1", "binary", "Mesh.MshFileVersion"],
    },
    {
      name: "unsupported Gmsh version",
      content: unsupportedVersionMesh,
      messageIncludes: ["3.0", "Mesh.MshFileVersion"],
    },
    {
      name: "missing Gmsh format header",
      content: missingFormatMesh,
      messageIncludes: ["Missing", "$MeshFormat"],
    },
  ];

  for (const testCase of cases) {
    let caughtError;

    try {
      await parseMesh(testCase.content);
    } catch (error) {
      caughtError = error;
    }

    assert(
      caughtError instanceof FEAScriptError && caughtError.code === "UNSUPPORTED_MESH",
      `${testCase.name} throws UNSUPPORTED_MESH`,
    );

    assert(
      testCase.messageIncludes.every((text) => caughtError?.message?.includes(text)),
      `${testCase.name} has the expected error message`,
    );
  }
}
// ─── Non-contiguous node tags ───────────────────────────────────

// Node tags above TAG_GAP_START are shifted by TAG_GAP, leaving tags that no node uses
const TAG_GAP_START = 10;
const TAG_GAP = 100;

/**
 * Function to copy a Gmsh (.msh v4.1 ASCII) file with gaps in its node tags
 * @param {string} meshContent - Content of the original mesh file
 * @returns {string} Content of the mesh file with shifted node tags
 */
function addNodeTagGaps(meshContent) {
  const shiftTag = (tag) => (tag > TAG_GAP_START ? tag + TAG_GAP : tag);
  const lines = meshContent.split("\n");
  const output = [];
  let lineIndex = 0;
  const nextParts = () => lines[lineIndex++].trim().split(/\s+/).map(Number);

  while (lineIndex < lines.length) {
    const line = lines[lineIndex++];
    output.push(line);

    if (line.trim() === "$Nodes") {
      const [numBlocks, numNodes, minTag, maxTag] = nextParts();
      output.push(`${numBlocks} ${numNodes} ${minTag} ${shiftTag(maxTag)}`);
      for (let block = 0; block < numBlocks; block++) {
        const blockHeader = nextParts();
        output.push(blockHeader.join(" "));
        const numBlockNodes = blockHeader[3];
        for (let i = 0; i < numBlockNodes; i++) output.push(String(shiftTag(nextParts()[0])));
        for (let i = 0; i < numBlockNodes; i++) output.push(lines[lineIndex++]);
      }
    } else if (line.trim() === "$Elements") {
      const elementsHeader = nextParts();
      output.push(elementsHeader.join(" "));
      for (let block = 0; block < elementsHeader[0]; block++) {
        const blockHeader = nextParts();
        output.push(blockHeader.join(" "));
        for (let i = 0; i < blockHeader[3]; i++) {
          const [elementTag, ...nodeTags] = nextParts();
          output.push([elementTag, ...nodeTags.map(shiftTag)].join(" "));
        }
      }
    }
  }

  return output.join("\n");
}

for (const { meshFile, solverMethods } of meshCases) {
  const meshContent = readMeshFile(meshFile);
  const original = await parseMesh(meshContent);
  const gapped = await parseMesh(addNodeTagGaps(meshContent));

  const originalElements = [
    ...original.nodalNumbering.quadElements,
    ...original.nodalNumbering.triangleElements,
  ];
  const gappedElements = [...gapped.nodalNumbering.quadElements, ...gapped.nodalNumbering.triangleElements];

  const numNodes = original.nodesXCoordinates.length;
  const definedNodes = gapped.nodesXCoordinates.filter((x) => x !== undefined).length;
  assert(
    gapped.nodesXCoordinates.length === numNodes && definedNodes === numNodes,
    `${meshFile}: ${numNodes} nodes with gapped tags (got ${gapped.nodesXCoordinates.length}, ${definedNodes} defined)`,
  );

  const elementDifference = largestDifference(
    gappedElements.map((element) => nodeCoordinates(gapped, element)),
    originalElements.map((element) => nodeCoordinates(original, element)),
  );
  assert(
    elementDifference === 0,
    `${meshFile}: element nodes have the same coordinates (largest difference ${elementDifference})`,
  );

  const boundaryTags = Object.keys(original.boundaryNodePairs);
  const boundaryDifference = largestDifference(
    boundaryTags.map((tag) => gapped.boundaryNodePairs[tag].map((pair) => nodeCoordinates(gapped, pair))),
    boundaryTags.map((tag) => original.boundaryNodePairs[tag].map((pair) => nodeCoordinates(original, pair))),
  );
  assert(
    boundaryDifference === 0,
    `${meshFile}: boundary nodes have the same coordinates (largest difference ${boundaryDifference})`,
  );

  // Each simulation parses its own copy of the mesh
  for (const solverMethod of solverMethods) {
    const originalSolution = runSimulation(await parseMesh(meshContent), solverMethod).solutionVector;
    const gappedSolution = runSimulation(
      await parseMesh(addNodeTagGaps(meshContent)),
      solverMethod,
    ).solutionVector;

    const allFinite = Array.from(gappedSolution).every(Number.isFinite);
    const solutionDifference = largestDifference(
      gappedElements.map((element) => element.map((node) => gappedSolution[node - 1])),
      originalElements.map((element) => element.map((node) => originalSolution[node - 1])),
    );
    assert(
      allFinite && gappedSolution.length === numNodes && solutionDifference < TOLERANCE,
      `${meshFile}, ${solverMethod}: same temperatures at the element nodes, largest difference ${solutionDifference.toExponential(
        3,
      )} (tolerance ${TOLERANCE})`,
    );
  }
}

// ─── Incomplete boundary ────────────────────────────────────────

{
  basicLog("");
  basicLog("[Incomplete boundary]");

  // Add to the right boundary (physical tag 2) the pair of opposite corners (0, 0) and (4, 2) of
  // the rectangle, nodes 1 and 3, which no element contains
  const incompleteMesh = async () => {
    const parsedMesh = await parseMesh(readMeshFile("rect_quad_linear.msh"));
    parsedMesh.boundaryNodePairs[2].push([1, 3]);
    return parsedMesh;
  };
  const solveWith = (parsedMesh, conditions) => {
    const model = new FEAScriptModel();
    model.setModelConfig("heatConduction");
    model.setMesh(parsedMesh);
    Object.entries(conditions).forEach(([key, condition]) => model.addBoundaryCondition(key, condition));
    try {
      model.solve();
      return null;
    } catch (failure) {
      return failure;
    }
  };

  const withCondition = solveWith(await incompleteMesh(), boundaryConditions);
  assert(
    withCondition instanceof FEAScriptError &&
      withCondition.code === "INVALID_INPUT" &&
      withCondition.message.includes('Boundary "right"') &&
      withCondition.message.includes("is incomplete") &&
      withCondition.message.includes("tag 2"),
    "a condition on an incomplete boundary throws INVALID_INPUT",
  );

  const { right: rightCondition, ...otherConditions } = boundaryConditions;
  assert(
    solveWith(await incompleteMesh(), otherConditions) === null,
    "a mesh with an incomplete boundary still solves without a condition on it",
  );
}

// ─── The common mesh format, and the raw fields of 0.4 ───────────

{
  basicLog("");
  basicLog("[importGmshMesh: the common mesh format]");

  const meshContent = readMeshFile("rect_triang_quadratic.msh");
  const imported = await importMesh(meshContent);
  const raw = await parseMesh(meshContent);
  assert(
    imported.version === 1 &&
      imported.dimension === 2 &&
      imported.elementBlocks[0].type === "triangle" &&
      imported.elementBlocks[0].order === "quadratic" &&
      ["bottom", "right", "top", "left"].every((name) => imported.boundaries[name]?.nodes.length > 0),
    "importGmshMesh returns the common format: quadratic triangles, boundaries named after the physical groups",
  );

  const importedSolution = runSimulation(imported, "lusolve").solutionVector;
  const rawSolution = runSimulation(raw, "lusolve").solutionVector;
  assert(
    importedSolution.length === rawSolution.length &&
      importedSolution.every((value, i) => value === rawSolution[i]),
    "the imported mesh and the raw import give the same solution, bit for bit",
  );

  // The fields of the raw import of 0.4: the same values, a warning at the first read only
  const printed = [];
  const consoleLog = console.log;
  console.log = (...values) => printed.push(values.join(" "));
  let sameValues;
  try {
    sameValues =
      imported.nodalNumbering.triangleElements === imported.nodalNumbering.triangleElements &&
      JSON.stringify(imported.nodalNumbering.triangleElements) ===
        JSON.stringify(raw.nodalNumbering.triangleElements) &&
      imported.nodalNumbering.quadElements.length === 0 &&
      JSON.stringify(imported.boundaryNodePairs) === JSON.stringify(raw.boundaryNodePairs) &&
      JSON.stringify(imported.physicalPropMap) === JSON.stringify(raw.physicalPropMap) &&
      imported.gmshV === raw.gmshV;
  } finally {
    console.log = consoleLog;
  }
  const warnings = printed.filter((line) => line.includes("deprecated"));
  assert(sameValues, "the raw fields of 0.4 can still be read, with the values of the raw import");
  assert(
    warnings.length === 5 && warnings.some((line) => line.includes("triangleElements of an imported mesh")),
    `each raw field warns once, at its first read (${warnings.length} warnings for 5 fields)`,
  );
  const copy = JSON.parse(JSON.stringify(imported));
  assert(
    copy.gmshV === undefined &&
      copy.boundaryNodePairs === undefined &&
      copy.nodalNumbering.quadElements === undefined,
    "the raw fields are not copied with the mesh",
  );
  assert(
    runSimulation(copy, "lusolve").solutionVector.every((value, i) => value === importedSolution[i]),
    "a JSON copy of the imported mesh gives the same solution",
  );
}

// ─── Node and element sets ──────────────────────────────────────

{
  basicLog("");
  basicLog("[Node and element sets from the physical groups]");

  // Two surfaces, "steel" (x < 2) and "copper" (x > 2), a "sensor" point embedded at (3, 1), and the four
  // outer corners as the point group "corners"
  const mesh = await importMesh(readMeshFile("two_materials_triang_linear.msh"));
  const { x, y } = mesh.nodes;
  const totalElements = mesh.elementBlocks[0].connectivity.length;
  const centroidX = (element) =>
    mesh.elementBlocks[0].connectivity[element].reduce((sum, node) => sum + x[node], 0) / 3;
  assert(
    JSON.stringify(Object.keys(mesh.nodeSets).sort()) === '["corners","sensor"]' &&
      JSON.stringify(Object.keys(mesh.elementSets).sort()) === '["copper","steel"]',
    "the 0D physical groups are node sets, the 2D ones element sets, keyed by name",
  );
  assert(
    mesh.nodeSets.sensor.length === 1 && x[mesh.nodeSets.sensor[0]] === 3 && y[mesh.nodeSets.sensor[0]] === 1,
    "the sensor set is the node at (3, 1)",
  );
  assert(
    JSON.stringify(mesh.nodeSets.corners.map((node) => [x[node], y[node]]).sort()) ===
      JSON.stringify([
        [0, 0],
        [0, 2],
        [4, 0],
        [4, 2],
      ]),
    "a point group of four points is the set of the four corner nodes",
  );
  assert(
    mesh.elementSets.steel.length + mesh.elementSets.copper.length === totalElements &&
      mesh.elementSets.steel.every((element) => centroidX(element) < 2) &&
      mesh.elementSets.copper.every((element) => centroidX(element) > 2),
    `the element sets split the ${totalElements} elements at the interface x = 2`,
  );
  const copy = readMeshCopy(mesh);
  assert(
    JSON.stringify(copy.nodeSets) === JSON.stringify(mesh.nodeSets) &&
      JSON.stringify(copy.elementSets) === JSON.stringify(mesh.elementSets),
    "the sets are kept in a JSON copy of the mesh",
  );
}

// ─── Clockwise elements ─────────────────────────────────────────

{
  basicLog("");
  basicLog("[Clockwise elements]");

  for (const name of ["triang_linear", "triang_quadratic", "quad_linear", "quad_quadratic"]) {
    const file = readMeshFile(`rect_clockwise_${name}.msh`);
    const raw = await parseGmshMesh(file);
    const rawElements = JSON.stringify(raw.nodalNumbering);
    const mesh = await importMesh(file);
    for (const [form, input] of [
      ["the mesh", mesh],
      ["the raw import", raw],
    ]) {
      const model = new FEAScriptModel();
      model.setModelConfig("heatConduction", { solver: { method: "lusolve" } });
      model.setMesh(input);
      model.addBoundaryCondition("left", { type: "constantTemperature", temperature: 0 });
      model.addBoundaryCondition("right", { type: "constantTemperature", temperature: 100 });
      const { temperature } = model.solve().fields;
      const error = temperature.reduce(
        (max, value, node) => Math.max(max, Math.abs(value - 25 * mesh.nodes.x[node])),
        0,
      );
      assert(error < 1e-8, `${name}, ${form}: T = 25 x (error ${error.toExponential(1)})`);
    }
    const [change] = mesh.importReport.changes.filter(({ type }) => type === "reversedElements");
    const count = mesh.elementBlocks[0].connectivity.length;
    assert(
      change?.count > 0 && change.count < count,
      `${name}: the report has the turned elements (${change?.count} of ${count})`,
    );
    assert(JSON.stringify(raw.nodalNumbering) === rawElements, `${name}: the raw import is left as it is`);
  }
}

// ─── Elements that this version cannot use ──────────────────────

{
  basicLog("");
  basicLog("[Elements left out]");

  // The unit cube in tetrahedra, with its bottom face z = 0 as a physical surface and the edge y = 0 of it as a
  // physical curve: the tetrahedra are left out, and the flat triangles of the bottom face are the mesh
  const bottom = await importMesh(readMeshFile("cube_tetra_bottom.msh"));
  const [skipped] = bottom.importReport.skippedElements;
  assert(
    bottom.importReport.skippedElements.length === 1 &&
      skipped.gmshType === 4 &&
      skipped.name === "4-node tetrahedra" &&
      skipped.dimension === 3 &&
      skipped.count > 0,
    `a 3D mesh: the tetrahedra are left out and listed in the import report (${skipped?.count} of them)`,
  );
  assert(
    bottom.dimension === 2 &&
      bottom.elementBlocks[0].type === "triangle" &&
      bottom.elementSets.bottom.length === bottom.elementBlocks[0].connectivity.length &&
      bottom.boundaries.front.nodes.every((node) => bottom.nodes.y[node] === 0),
    "the flat triangles of the bottom face are the mesh, with the boundary front on y = 0",
  );
  const model = new FEAScriptModel();
  model.setModelConfig("heatConduction");
  model.setMesh(bottom);
  model.addBoundaryCondition("front", { type: "constantTemperature", temperature: 5 });
  const { solutionVector } = model.solve();
  assert(
    solutionVector.every((temperature) => Math.abs(temperature - 5) < 1e-10),
    "it solves: T = 5 everywhere with T = 5 on front and no flux elsewhere",
  );

  const rect = await importMesh(readMeshFile("rect_quad_linear.msh"));
  assert(rect.importReport.skippedElements.length === 0, "a 2D mesh of usable elements has nothing left out");

  const expectUnsupported = async (meshFile, label, ...texts) => {
    try {
      await importMesh(readMeshFile(meshFile));
      assert(false, `${label}: throws UNSUPPORTED_MESH`);
    } catch (error) {
      assert(
        error instanceof FEAScriptError &&
          error.code === "UNSUPPORTED_MESH" &&
          texts.every((text) => error.message.includes(text)),
        `${label}: throws UNSUPPORTED_MESH saying ${texts.map((text) => `"${text}"`).join(" and ")} (got ${
          error.code
        }: ${error.message})`,
      );
    }
  };
  // Every face of the cube is a physical surface: without the tetrahedra, the triangles are not in a plane
  await expectUnsupported(
    "cube_tetra_faces.msh",
    "the faces of a 3D mesh",
    "not in a plane",
    "4-node tetrahedra",
  );
  // 8-node quadrilaterals only: nothing is left to solve, and the error says what was left out
  await expectUnsupported(
    "rect_quad8.msh",
    "8-node quadrilaterals only",
    "left out: 11 8-node quadrilaterals",
  );
}

// ─── What importGmshMesh takes ──────────────────────────────────

{
  basicLog("");
  basicLog("[What importGmshMesh takes]");

  const text = readMeshFile("rect_quad_linear.msh");
  const expected = (await importMesh(text)).nodes.x.length;
  for (const [label, file] of [
    ["the text itself", text],
    ["a Blob", new Blob([text])],
  ]) {
    const mesh = await importGmshMesh(file);
    assert(mesh.nodes.x.length === expected, `importGmshMesh reads the file given as ${label}`);
  }

  const refusal = async (file) => {
    try {
      await importGmshMesh(file);
      return null;
    } catch (error) {
      return error;
    }
  };
  for (const [label, file, says] of [
    ["a path", "meshes/rect_quad_linear.msh", "not its path"],
    ["a number", 5, "got number"],
    ["nothing", undefined, "got undefined"],
    ["null", null, "got null"],
    ["an array", [text], "got an array"],
    ["an object whose text() gives no text", { text: async () => 5 }, "must return the text"],
  ]) {
    const error = await refusal(file);
    assert(
      error instanceof FEAScriptError && error.code === "INVALID_INPUT" && error.message.includes(says),
      `importGmshMesh refuses ${label} with INVALID_INPUT saying "${says}" (got ${error?.code}: ${error?.message})`,
    );
  }
}

// ─── A file that is cut off ─────────────────────────────────────

{
  basicLog("");
  basicLog("[A file that is cut off]");

  // A file cut off anywhere after its $MeshFormat section, as by an upload that stopped, is refused as
  // incomplete: it is never read as a smaller mesh. Cut at the end of every line, and in the middle of each line
  for (const meshFile of ["rect_quad_linear.msh", "rect_quad_linear_2.2.msh"]) {
    const text = readMeshFile(meshFile).replace(/\r\n/g, "\n");
    const fullCount = (await importMesh(text)).elementBlocks.reduce(
      (sum, block) => sum + block.connectivity.length,
      0,
    );
    const start = text.indexOf("$EndMeshFormat") + "$EndMeshFormat\n".length;
    const end = text.trimEnd().lastIndexOf("\n");
    const cuts = [];
    for (let i = start; i < end; i = text.indexOf("\n", i) + 1) {
      const lineEnd = text.indexOf("\n", i);
      cuts.push(lineEnd, Math.floor((i + lineEnd) / 2));
    }
    const wrong = [];
    for (const cut of cuts) {
      try {
        const mesh = await importMesh(text.slice(0, cut));
        const count = mesh.elementBlocks.reduce((sum, block) => sum + block.connectivity.length, 0);
        wrong.push(`cut at ${cut}: read ${count} of ${fullCount} elements`);
      } catch (error) {
        const refused =
          error instanceof FEAScriptError &&
          error.code === "INVALID_INPUT" &&
          /^The Gmsh file is incomplete/.test(error.message);
        if (!refused) wrong.push(`cut at ${cut}: ${error.code}: ${error.message}`);
      }
    }
    assert(
      wrong.length === 0,
      `${meshFile}: every one of ${cuts.length} cuts is refused as incomplete${
        wrong.length ? ` (${wrong.slice(0, 3).join("; ")})` : ""
      }`,
    );
  }

  // A section that ends with fewer elements than it declares, e.g. a file edited by hand
  const legacy = readMeshFile("rect_quad_linear_2.2.msh").replace(/\r\n/g, "\n");
  const elementsAt = legacy.indexOf("$Elements\n") + "$Elements\n".length;
  const declared = parseInt(legacy.slice(elementsAt), 10);
  const fewer =
    legacy.slice(0, elementsAt) + `${declared + 1}` + legacy.slice(legacy.indexOf("\n", elementsAt));
  try {
    await importMesh(fewer);
    assert(false, "a $Elements section with one element fewer than declared: throws");
  } catch (error) {
    assert(
      error.code === "INVALID_INPUT" &&
        error.message.includes(`declares ${declared + 1} elements but has ${declared}`),
      `a $Elements section with one element fewer than declared is refused (got ${error.code}: ${error.message})`,
    );
  }
}

basicLog(`Gmsh reader tests: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
