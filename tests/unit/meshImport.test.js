/**
 * ════════════════════════════════════════════════════════════════
 *  FEAScript Core Library
 *  Finite Element Simulation in JavaScript
 *  Version: 0.5.0 | https://feascript.com
 *  MIT License © 2023–2026 FEAScript
 * ════════════════════════════════════════════════════════════════
 */

/**
 * Unit tests for importMesh and its .inp and VTU readers
 *
 * The .inp test meshes are written by Gmsh and the .vtu ones by VTK, from the .msh test meshes (tests/meshes)
 *
 * Covers:
 *  - The same mesh as .msh, .inp and .vtu gives the same nodes, elements, boundaries and heat conduction solution
 *  - The format: given, from the file name, unknown or missing; paths, bytes and options
 *  - .inp: a part and an instance, sets (names, ranges, sets of sets), surfaces (sides, outer sides, shell edges,
 *    nodes), continuation lines, element types, and every file that is refused
 *  - VTU: ASCII, base64, raw and compressed data, point and cell fields, sets from arrays, and damaged files
 *  - 8-node quadrilaterals and clockwise elements: a linear temperature stays exact
 *  - The import report: skipped keywords, elements and sets with counts and lines, changes and warnings
 *
 * Run: node tests/unit/meshImport.test.js (or npm test)
 */

import { File } from "buffer";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { FEAScriptModel } from "../../src/FEAScript.js";
import { importGmshMesh, importMesh } from "../../src/index.js";
import { FEAScriptError } from "../../src/utilities/errors.js";
import { basicLog, errorLog } from "../../src/utilities/logging.js";

const meshesDirectory = path.join(path.dirname(fileURLToPath(import.meta.url)), "../meshes");
const readMeshFile = (name) => fs.readFileSync(path.join(meshesDirectory, name));

basicLog("");
basicLog("================================");
basicLog("Unit tests: importMesh");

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

async function expectError(label, code, texts, run) {
  try {
    await run();
    assert(false, `${label}: throws ${code}`);
  } catch (error) {
    assert(
      error instanceof FEAScriptError &&
        error.code === code &&
        texts.every((text) => error.message.includes(text)),
      `${label}: throws ${code} (got ${error.code}: ${error.message})`,
    );
  }
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const largestDifference = (a, b) =>
  a.length === b.length
    ? Array.from(a).reduce((max, value, i) => Math.max(max, Math.abs(value - b[i])), 0)
    : NaN;
const inp = (text) => importMesh(text, { format: "inp" });
const vtu = (content) => importMesh(content, { format: "vtu" });

// ─── The same mesh in every format ──────────────────────────────

{
  basicLog("");
  basicLog("[The same mesh as .msh, .inp and .vtu]");

  const solve = (mesh) => {
    const model = new FEAScriptModel();
    model.setModelConfig("heatConduction", { solver: { method: "lusolve" } });
    model.setMesh(mesh);
    model.addBoundaryCondition("bottom", { type: "constantTemperature", temperature: 200 });
    model.addBoundaryCondition("left", { type: "symmetry" });
    model.addBoundaryCondition("top", { type: "convection", h: 1, ambientTemperature: 20 });
    model.addBoundaryCondition("right", { type: "constantTemperature", temperature: 200 });
    return model.solve().fields.temperature;
  };
  for (const name of [
    "rect_quad_linear",
    "rect_quad_quadratic",
    "rect_triang_linear",
    "rect_triang_quadratic",
  ]) {
    const reference = await importMesh(readMeshFile(`${name}.msh`), { format: "msh" });
    const solution = solve(reference);
    for (const format of ["inp", "vtu"]) {
      const mesh = await importMesh(readMeshFile(`${name}.${format}`), { format });
      assert(
        same(mesh.elementBlocks, reference.elementBlocks) &&
          largestDifference(mesh.nodes.x, reference.nodes.x) < 1e-12 &&
          largestDifference(mesh.nodes.y, reference.nodes.y) < 1e-12 &&
          Object.entries(reference.boundaries).every(([key, boundary]) =>
            same(mesh.boundaries[key], boundary),
          ) &&
          same(mesh.elementSets.domain, reference.elementSets.domain),
        `${name}.${format}: the nodes, elements, boundaries and sets of the .msh mesh`,
      );
      const difference = largestDifference(solve(mesh), solution);
      assert(
        difference < 1e-9,
        `${name}.${format}: the solution of the .msh mesh (${difference.toExponential(1)})`,
      );
      if (format === "vtu") {
        const { temperature, gradient } = mesh.pointFields;
        const exact = mesh.nodes.x.map((x, node) => x + 10 * mesh.nodes.y[node]);
        assert(
          largestDifference(temperature.values, exact) < 1e-12 &&
            gradient.components === 3 &&
            same(gradient.values.slice(-3), [1, 10, 0]) &&
            mesh.cellFields.number.values[0] === mesh.importReport.changes[0].count,
          `${name}.vtu: the point fields by node and the cell fields by element`,
        );
      }
    }
  }
}

// ─── The file and its format ────────────────────────────────────

{
  basicLog("");
  basicLog("[The file and its format]");

  const text = readMeshFile("rect_triang_linear.inp").toString();
  const named = await importMesh(new File([text], "Plate.INP"));
  assert(named.importReport.format === "inp", "the extension of the file name gives the format");
  const like = await importMesh({ name: "plate.inp", text: async () => text });
  assert(same(like.nodes, named.nodes), "an object with a name and a text() method");
  const raw = await importMesh(new File([readMeshFile("rect_quad_quadratic.vtu")], "a.vtu"));
  assert(raw.nodes.x.length === 141, "a File with raw binary data is read as bytes");
  const gmsh = readMeshFile("rect_quad_linear.msh").toString();
  assert(
    same(await importGmshMesh(gmsh), await importMesh(gmsh, { format: "msh" })),
    "importGmshMesh gives the mesh of importMesh with format msh",
  );

  const invalid = (label, texts, ...input) =>
    expectError(label, "INVALID_INPUT", texts, () => importMesh(...input));
  await invalid("text without a format", ["needs the format", '"inp"'], text);
  await invalid("a name that does not tell the format", ['"mesh.txt"'], new File([text], "mesh.txt"));
  await invalid("an unknown format", ['Unknown mesh format "bdf"'], text, { format: "bdf" });
  await invalid("a name of the prototype as format", ["Unknown mesh format"], text, {
    format: "constructor",
  });
  await invalid("an unknown option", ["fromat"], text, { fromat: "inp" });
  await invalid("options that are not an object", ["must be an object"], text, "inp");
  await invalid("a path", ["not its path", 'format: "inp"'], "meshes/plate.inp");
  await invalid("null", ["got null"], null, { format: "inp" });
  await invalid("a Gmsh file as .inp", ["no *NODE"], gmsh, { format: "inp" });
  await invalid("an .inp file as .vtu", ["not a VTK XML file"], text, { format: "vtu" });
}

// ─── .inp files ─────────────────────────────────────────────────

// Two unit squares side by side, x from 0 to 2, in the layout of a file with a part and an assembly
const assembly = `*Heading
** A comment
*Part, name=Plate
*Node
     10,  0., 0.
     20,  1., 0.
     30,  2.D0, 0.
     40,  0., 1.
     50,  1., 1.
     60,  2., 1.
     99,  5., 5.
*Element, type=CPS4R
7, 10, 20, 50, 40
8, 20, 30, 60, 50
*Nset, nset=Ends, generate
 10, 40, 30
*Nset, nset=Ends
 30, 60
*Elset, elset="First, one"
 7,
*End Part
*Assembly, name=Assembly
*Instance, name=Plate-1, part=Plate
  3., 0., 0.
*End Instance
*Node
 1, 9., 9., 0.
*Nset, nset=Point
 1,
*Nset, nset=Ends, instance=Plate-1
 10,
*Elset, elset=_Hot_S4, internal, instance=Plate-1
 7,
*Elset, elset=Both, instance=Plate-1
 7, 8
*Surface, type=ELEMENT, name=Hot
_Hot_S4, S4
*Surface, name=cold,
 type=ELEMENT
Plate-1.8, S2
*Surface, name=Outside
Both,
*Surface, name=Lower, type=NODE
Plate-1.Lower,
*Surface, name=Faces
Both, SPOS
*End Assembly
*Material, name=Steel
*Conductivity
 45.,
*Material, name=Copper
*Step
*Static
*End Step
`;

{
  basicLog("");
  basicLog("[.inp: a part, its instance, sets and surfaces]");

  const mesh = await inp(
    assembly.replace('*Elset, elset="First', '*Nset, nset=lower\n10, 20, 30\n*Elset, elset="First'),
  );
  const { importReport: report } = mesh;
  assert(
    same(mesh.nodes.x, [3, 4, 5, 3, 4, 5]) && same(mesh.nodes.y, [0, 0, 0, 1, 1, 1]),
    "the nodes are moved to the place of the instance, without the node that no element uses",
  );
  const boundary = (name) => mesh.boundaries[name]?.nodes;
  assert(
    same(boundary("Hot"), [0, 3]) && same(boundary("cold"), [2, 5]),
    "surfaces of a set and of an element number",
  );
  assert(
    mesh.boundaries.Outside.sides.length === 6 && same(boundary("Outside"), [0, 1, 2, 3, 4, 5]),
    "a surface without face names has the outer sides only",
  );
  assert(
    same(boundary("Lower"), [0, 1, 2]) && mesh.boundaries.Lower.sides.length === 2,
    "a surface of nodes has the sides between them, with the set found in capitals or small letters",
  );
  assert(
    same(mesh.nodeSets, { "Plate.Ends": [0, 2, 3, 5], lower: [0, 1, 2], Ends: [0] }),
    `ranges, sets given in two parts, and one name in the part and the assembly (${JSON.stringify(
      mesh.nodeSets,
    )})`,
  );
  assert(
    same(mesh.elementSets, { "First, one": [0], Both: [0, 1] }),
    "element sets, a quoted name with a comma, and no internal set of a surface",
  );
  const lineOf = (start) => assembly.split("\n").findIndex((line) => line.startsWith(start)) + 1;
  const steel = report.skippedKeywords.find(({ name }) => name === "*MATERIAL");
  assert(
    steel?.count === 2 && steel.line === lineOf("*Material, name=Steel") + 2,
    "the report counts each skipped keyword and gives the line of the first",
  );
  assert(
    same(
      report.skippedKeywords.map(({ name }) => name),
      ["*NODE (reference points of the assembly)", "*MATERIAL", "*CONDUCTIVITY", "*STEP", "*STATIC"],
    ),
    "the report has every skipped keyword",
  );
  assert(
    same(
      report.skippedSets.map(({ name, count }) => [name, count]).sort(),
      [["Faces", 2], ["Point", 1]], // prettier-ignore
    ),
    `the report has the surface of shell faces and the set of a reference point (${JSON.stringify(
      report.skippedSets,
    )})`,
  );
  assert(
    same(report.changes.map(({ type }) => type).sort(), ["movedNodes", "removedNodes", "renumberedNodes"]),
    "the report has the moved, removed and renumbered nodes",
  );
  assert(same(JSON.parse(JSON.stringify(report)), report), "the report is plain data");
}

const nodes = `*NODE, NSET=ALL
1, 0, 0
2, 1, 0
3, 1, 1
4, 0, 1
`;

{
  basicLog("");
  basicLog("[.inp: element types and faces]");

  const boundaryNodes = async (elements) => (await inp(nodes + elements)).boundaries.B?.nodes;
  const surface = "*SURFACE, NAME=B\n1, ";
  assert(
    same(await boundaryNodes(`*ELEMENT, TYPE=S4R\n1, 1, 2, 3, 4\n${surface}E2`), [1, 2]),
    "S4R: edge E2",
  );
  assert(
    same(await boundaryNodes(`*ELEMENT, TYPE=S4\n1, 1, 2, 3, 4\n${surface}S4`), [1, 2]),
    "S4: face S4 of CalculiX",
  );
  assert(
    same(await boundaryNodes(`*ELEMENT, TYPE=DC2D3\n1, 1, 2, 3\n${surface}S3`), [0, 2]),
    "DC2D3: side S3",
  );
  assert(
    same(await boundaryNodes(`*ELEMENT, TYPE=CPE4\n1, 1, 4, 3, 2\n${surface}S1`), [0, 3]),
    "a clockwise element keeps the side of its surface",
  );
  const split = await inp(`${nodes}*ELEMENT, TYPE=CPS4\n1, 1, 2,\n3, 4`);
  assert(split.elementBlocks[0].connectivity.length === 1, "an element over two lines");
  assert(
    same(split.nodeSets.ALL, [0, 1, 2, 3]) && same(split.boundaries, {}),
    "*NODE with NSET, and a mesh without boundaries",
  );
  const polar = await inp("*NODE, SYSTEM=C\n1, 0, 0\n2, 2, 0\n3, 2, 90\n*ELEMENT, TYPE=CPS3\n1, 1, 2, 3");
  assert(
    Math.abs(polar.nodes.y[2] - 2) < 1e-15 && Math.abs(polar.nodes.x[2]) < 1e-15,
    "cylindrical coordinates",
  );
  const nested = await inp(
    `${nodes}*ELEMENT, TYPE=CPS4, ELSET=E\n1, 1, 2, 3, 4\n*ELSET, ELSET=OUTER\nE, MISSING\n*NSET, NSET=N, ELSET=E`,
  );
  assert(
    same(nested.elementSets.OUTER, [0]) &&
      same(nested.nodeSets.N, [0, 1, 2, 3]) &&
      nested.importReport.skippedSets[0].reason.includes("MISSING"),
    "a set of sets, the nodes of an element set, and a missing set in the report",
  );
  const mixed = await inp(
    `${nodes}5, 0, 0, 1\n*ELEMENT, TYPE=CAX4\n1, 1, 2, 3, 4\n*ELEMENT, TYPE=C3D4, ELSET=SOLID\n2, 1, 2, 3, 5\n3, 2, 3, 4, 5`,
  );
  const [solid] = mixed.importReport.skippedElements;
  assert(
    solid.name === "C3D4" && solid.count === 2 && solid.dimension === 3 && solid.line === 9,
    "3D elements are left out, with their count and line",
  );
  assert(
    mixed.importReport.skippedSets[0].name === "SOLID" &&
      mixed.importReport.warnings[0].type === "axisymmetricElements",
    "the report has the set of the 3D elements, and warns of axisymmetric elements",
  );
  const loose = await inp(
    `${nodes}*ELEMENT, TYPE=CPS3\n1, 1, 2, 3\n2, 1, 3, 4\n*ELEMENT, TYPE=T3D2, ELSET=B\n3, 1, 2\n4, 2, 4`,
  );
  const model = new FEAScriptModel();
  model.setModelConfig("heatConduction");
  model.setMesh(loose);
  model.addBoundaryCondition("B", { type: "constantTemperature", temperature: 1 });
  assert(
    loose.importReport.warnings[0].type === "incompleteBoundary",
    "a line across an element is reported",
  );
  await expectError("a condition on that boundary", "INVALID_INPUT", ['"B"', "incomplete"], () =>
    model.solve(),
  );
}

{
  basicLog("");
  basicLog("[.inp: files that are refused]");

  const quad = "*ELEMENT, TYPE=CPS4\n1, 1, 2, 3, 4\n";
  const invalid = (label, texts, text) => expectError(label, "INVALID_INPUT", texts, () => inp(text));
  const unsupported = (label, texts, text) => expectError(label, "UNSUPPORTED_MESH", texts, () => inp(text));
  await invalid("an element cut off", ["Line 7", "incomplete"], `${nodes}*ELEMENT, TYPE=CPS4\n1, 1, 2`);
  await invalid("a node that is missing", ["node 9"], `${nodes}*ELEMENT, TYPE=CPS3\n1, 1, 2, 9`);
  await invalid("a missing node with an *INCLUDE", ["*INCLUDE (line 1)"], `*INCLUDE, INPUT=a.inp\n${quad}`);
  await invalid("too many nodes", ["5 nodes"], `${nodes}*ELEMENT, TYPE=CPS4\n1, 1, 2, 3, 4, 1`);
  await invalid("an element twice", ["twice"], `${nodes}${quad}1, 1, 2, 3, 4`);
  await invalid("a coordinate that is not a number", ["Line 2"], `*NODE\n1, zero, 0\n${quad}`);
  await invalid("an element without area", ["no area"], `${nodes}*ELEMENT, TYPE=CPS3\n1, 1, 2, 2`);
  await unsupported("*NGEN", ["*NGEN"], `${nodes}*NGEN\n1, 2, 1\n${quad}`);
  await unsupported("nodes in another file", ["n.inp"], `*NODE, INPUT=n.inp\n${quad}`);
  await unsupported("only 3D elements", ["1 C3D4"], `${nodes}*ELEMENT, TYPE=C3D4\n1, 1, 2, 3, 4`);
  await unsupported(
    "triangles and quadrilaterals",
    ["Mixed"],
    `${nodes}${quad}*ELEMENT, TYPE=CPS3\n2, 1, 2, 3`,
  );
  await unsupported(
    "a mesh that is not flat",
    ["plane"],
    `${nodes}5, 0, 1, 1\n*ELEMENT, TYPE=S4\n1, 1, 2, 3, 5`,
  );
  const part = (name) => `*PART, NAME=${name}\n${nodes}${quad}*END PART\n`;
  await unsupported("two parts", ['part "B"'], part("A") + part("B"));
  const place = (name, data = "") => `*INSTANCE, NAME=${name}, PART=A\n${data}*END INSTANCE\n`;
  await unsupported("two instances", ["2 times"], `${part("A")}*ASSEMBLY\n${place("A1")}${place("A2")}`);
  await unsupported(
    "a rotated instance",
    ["rotated"],
    `${part("A")}*ASSEMBLY\n${place("A1", "0, 0, 0\n0, 0, 0, 0, 0, 1, 30\n")}`,
  );
}

// ─── 8-node quadrilaterals and clockwise elements ───────────────

{
  basicLog("");
  basicLog("[8-node quadrilaterals and clockwise elements]");

  // T = 100 (x / 4) between two fixed temperatures: exact on any mesh whose elements are right
  const linearError = (mesh) => {
    const model = new FEAScriptModel();
    model.setModelConfig("heatConduction", { solver: { method: "lusolve" } });
    model.setMesh(mesh);
    model.addBoundaryCondition("left", { type: "constantTemperature", temperature: 0 });
    model.addBoundaryCondition("right", { type: "constantTemperature", temperature: 100 });
    const { temperature } = model.solve().fields;
    return largestDifference(temperature, mesh.nodes.x.map((x) => 25 * x)); // prettier-ignore
  };
  const eight = await inp(readMeshFile("rect_quad8.inp"));
  const elements = eight.elementBlocks[0].connectivity;
  const added = eight.importReport.changes.find(({ type }) => type === "addedCenterNodes");
  assert(
    elements[0].length === 9 && added.count === elements.length && linearError(eight) < 1e-9,
    "8-node quadrilaterals get a center node: T = 25 x is exact",
  );

  // The first element of each mesh the other way round
  const reversals = {
    rect_quad_linear: [0, 3, 2, 1],
    rect_quad_quadratic: [0, 3, 2, 1, 7, 6, 5, 4, 8],
    rect_quad8: [0, 3, 2, 1, 7, 6, 5, 4],
    rect_triang_linear: [0, 2, 1],
    rect_triang_quadratic: [0, 2, 1, 5, 4, 3],
  };
  for (const [name, order] of Object.entries(reversals)) {
    const text = readMeshFile(`${name}.inp`).toString();
    const reversed = text.replace(/(ELSET=Surface1\s+\d+, )(.*)/, (_, start, list) => {
      const numbers = list.split(",").map((number) => number.trim());
      return start + order.map((position) => numbers[position]).join(", ");
    });
    const mesh = await inp(reversed);
    const change = mesh.importReport.changes.find(({ type }) => type === "reversedElements");
    assert(
      change?.count === 1 && linearError(mesh) < 1e-9,
      `${name}: a clockwise element is turned, T = 25 x`,
    );
  }
}

// ─── VTU files ──────────────────────────────────────────────────

const array = (type, name, values, more = "") =>
  `<DataArray type="${type}" Name="${name}" ${more}>${values}</DataArray>`;
// Two unit squares, a pixel and a quadrilateral, with two lines, and arrays of the caller
const grid = ({
  pointData = "",
  cellData = "",
  types = "8 9 3 3",
  attributes = "",
} = {}) => `<?xml version="1.0"?>
<!-- <VTKFile type="No"> -->
<VTKFile type="UnstructuredGrid" ${attributes}><UnstructuredGrid>
<FieldData>${array("Float64", "TimeValue", "2.5")}</FieldData>
<Piece NumberOfPoints="6" NumberOfCells="4">
<PointData>${pointData}</PointData><CellData>${cellData}</CellData>
<Points>${array(
  "Float32",
  "Points",
  "0 0 0 1 0 0 2 0 0 0 1 0 1 1 0 2 1 0",
  'NumberOfComponents="3"',
)}</Points>
<Cells>${array("Int32", "connectivity", "0 1 3 4 1 2 5 4 0 3 2 5")}
${array("Int32", "offsets", "4 8 10 12")}${array("UInt8", "types", types)}</Cells>
</Piece></UnstructuredGrid></VTKFile>`;

{
  basicLog("");
  basicLog("[VTU: arrays, sets and fields]");

  const mesh = await vtu(
    grid({
      pointData: array("Int8", "corner", "1 0 1 1 0 1") + array("Float64", "T &lt;Ω&gt;", "0 1 2 0 nan -inf"),
      cellData:
        array("Int32", "tag", "1 1 7 8") +
        array("UInt8", "hot", "0 0 1 0") +
        array("Int64", "id", "3 4 5 6") +
        array("String", "label", "97 0"),
    }),
  );
  assert(
    same(Object.keys(mesh.boundaries), ["tag 7", "tag 8", "hot"]) &&
      same(mesh.boundaries["tag 7"].nodes, [0, 3]) &&
      same(mesh.boundaries.hot, mesh.boundaries["tag 7"]),
    "the lines are boundaries by the values of an integer array, or by a flag array",
  );
  assert(
    same(mesh.elementSets, { "tag 1": [0, 1] }) && same(mesh.nodeSets, { corner: [0, 2, 3, 5] }),
    "the element and node sets",
  );
  assert(same(mesh.nodes.x, [0, 1, 2, 0, 1, 2]) && mesh.importReport.warnings.length === 0, "a pixel cell");
  const { values } = mesh.pointFields["T <Ω>"];
  assert(Number.isNaN(values[4]) && values[5] === -Infinity, "names in UTF-8 with entities, nan and -inf");
  assert(same(mesh.cellFields.id.values, [3, 4]), "the cell fields hold the 2D elements only");
  assert(
    same(
      mesh.importReport.skippedKeywords.map(({ name, line }) => [name, line]),
      [["<FieldData> TimeValue", 4], ["<CellData> label (String)", 6]], // prettier-ignore
    ) && mesh.importReport.skippedSets[0].name === "id",
    "the report has the arrays that are not read, and the one that only numbers the cells",
  );
  const bare = await vtu(grid());
  assert(
    same(bare.boundaries, {}) && bare.importReport.skippedElements[0].count === 2,
    "lines that no array marks are reported",
  );
}

{
  basicLog("");
  basicLog("[VTU: files that are refused]");

  const raw = readMeshFile("rect_quad_quadratic.vtu");
  const compressed = readMeshFile("rect_triang_quadratic.vtu").toString();
  const inline = readMeshFile("rect_triang_linear.vtu").toString();
  const invalid = (label, texts, content) => expectError(label, "INVALID_INPUT", texts, () => vtu(content));
  const unsupported = (label, texts, content) =>
    expectError(label, "UNSUPPORTED_MESH", texts, () => vtu(content));
  await invalid("raw data as text", ["raw binary data"], raw.toString());
  await invalid("raw data cut off", ["cut off"], raw.subarray(0, 6000));
  await invalid(
    "compressed data cut off",
    ["damaged"],
    compressed.slice(0, compressed.indexOf("<AppendedData") + 900),
  );
  await invalid("a grid cut off", ["ends before"], inline.slice(0, 2000));
  await invalid(
    "text that is not base64",
    ["damaged"],
    inline.replace(/(Name="Points"[^>]*>\s*)..../, "$1!!!!"),
  );
  await invalid("too few numbers", ["the cell types have 3"], grid({ types: "8 9 3" }));
  await invalid("a node that is missing", ["outside 0 to 5"], grid().replace("2 5</Data", "2 6</Data"));
  await unsupported("LZ4", ["vtkLZ4DataCompressor"], compressed.replace("vtkZLib", "vtkLZ4"));
  await unsupported("PolyData", ["PolyData"], '<VTKFile type="PolyData"></VTKFile>');
  const twoPieces = grid().replace(/<Piece[\s\S]*<\/Piece>/, (piece) => piece + piece);
  await unsupported("two pieces", ["2 pieces"], twoPieces);
}

// ─── The import report of Gmsh files ────────────────────────────

{
  basicLog("");
  basicLog("[The import report of .msh files]");

  const clean = await importGmshMesh(readMeshFile("rect_quad_linear.msh").toString());
  const { format, ...lists } = clean.importReport;
  assert(
    format === "msh" &&
      Object.values(lists).every((list) => list.length === 0) &&
      Object.keys(lists).length === 5,
    "a mesh that is read whole has an empty report",
  );
  const text = readMeshFile("cube_tetra_bottom.msh").toString();
  const { importReport } = await importGmshMesh(`${text}\n$Periodic\n0\n$EndPeriodic\n`);
  assert(
    importReport.skippedKeywords[0].name === "$Periodic" &&
      importReport.changes.some(({ type }) => type === "removedNodes"),
    "a section that is not read and the removed nodes",
  );
}

{
  basicLog("");
  basicLog("[.inp: the outer boundary, and names in other letters]");
  const plate = "*NODE\n1,0,0\n2,1,0\n3,2,0\n4,0,1\n5,1,1\n6,2,1\n*ELEMENT,TYPE=CPS4\n1,1,2,5,4\n2,2,3,6,5\n";
  const outer = await importMesh(`${plate}*SURFACE,NAME=outer\n,\n*SURFACE,NAME=nothing\n`, {
    format: "inp",
  });
  assert(
    outer.boundaries.outer?.sides.length === 6,
    "a surface with an empty entry is the whole outer boundary",
  );
  assert(
    outer.importReport.skippedSets.some(
      ({ name, reason }) => name === "nothing" && /no members/.test(reason),
    ),
    "a surface without members is in the report",
  );
  const assembly = await importMesh(
    `*PART,NAME=P\n${plate}*END PART\n*ASSEMBLY,NAME=A\n*INSTANCE,NAME=Plate-1,PART=P\n*END INSTANCE\n` +
      "*SURFACE,NAME=base\nPLATE-1.1,S1\n*END ASSEMBLY\n",
    { format: "inp" },
  );
  assert(assembly.boundaries.base?.sides.length === 1, "an instance is found in capitals and small letters");
}

basicLog("");
basicLog(`Tests complete: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
