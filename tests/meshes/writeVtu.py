# ════════════════════════════════════════════════════════════════
#  FEAScript Core Library
#  Finite Element Simulation in JavaScript
#  Version: 0.5.0 | https://feascript.com
#  MIT License © 2023–2027 FEAScript
# ════════════════════════════════════════════════════════════════

"""Writes the .vtu test meshes with VTK, from the .inp test meshes that Gmsh writes.

Each file uses another way VTK stores its data, so that together they test the VTU reader. The line cells are
marked by one integer cell array of 0 and 1 per boundary. See README.md.

Run: python3 writeVtu.py (needs the vtk package)
"""

import pathlib

import vtk

FOLDER = pathlib.Path(__file__).parent
CELL_TYPES = {
    "T3D2": vtk.VTK_LINE,
    "T3D3": vtk.VTK_QUADRATIC_EDGE,
    "CPS3": vtk.VTK_TRIANGLE,
    "CPS6": vtk.VTK_QUADRATIC_TRIANGLE,
    "CPS4": vtk.VTK_QUAD,
    "M3D9": vtk.VTK_BIQUADRATIC_QUAD,
}


def read_inp(path):
    """Reads the nodes, elements and named sets of an .inp file written by Gmsh."""
    points, cells, sets, target = [], [], {}, None
    for line in path.read_text().splitlines():
        if line.startswith("**"):
            continue
        if line.startswith("*"):
            keyword, *rest = [part.strip() for part in line.split(",")]
            options = dict(part.split("=") for part in rest)
            target = (keyword.upper(), options.get("type") or options.get("ELSET"))
            continue
        values = [value for value in line.replace(" ", "").split(",") if value]
        if target[0] == "*NODE":
            points.append([float(value) for value in values[1:]])
        elif target[0] == "*ELEMENT":
            nodes = [int(value) - 1 for value in values[1:]]
            # A 3-node line has its middle node second in .inp files and third in VTK
            cells.append((target[1], [nodes[0], nodes[2], nodes[1]] if target[1] == "T3D3" else nodes))
        elif target[0] == "*ELSET":
            sets.setdefault(target[1], []).extend(int(value) - 1 for value in values)
    return points, cells, sets


def add_array(data, kind, name, rows):
    array = kind()
    array.SetName(name)
    array.SetNumberOfComponents(len(rows[0]))
    for row in rows:
        array.InsertNextTuple(row)
    data.AddArray(array)


def write_vtu(name, configure):
    coordinates, cells, sets = read_inp(FOLDER / f"{name}.inp")
    grid = vtk.vtkUnstructuredGrid()
    points = vtk.vtkPoints()
    points.SetDataTypeToDouble()
    for point in coordinates:
        points.InsertNextPoint(point)
    grid.SetPoints(points)
    for cell_type, nodes in cells:
        grid.InsertNextCell(CELL_TYPES[cell_type], len(nodes), nodes)
    for set_name, members in sets.items():
        flags = [[1 if cell in members else 0] for cell in range(len(cells))]
        add_array(grid.GetCellData(), vtk.vtkIntArray, set_name, flags)
    # Fields with known values: temperature = x + 10 y, gradient = (1, 10, 0), number = the cell from 0
    add_array(grid.GetPointData(), vtk.vtkDoubleArray, "temperature", [[x + 10 * y] for x, y, _ in coordinates])
    add_array(grid.GetPointData(), vtk.vtkFloatArray, "gradient", [[1, 10, 0]] * len(coordinates))
    add_array(grid.GetCellData(), vtk.vtkFloatArray, "number", [[cell] for cell in range(len(cells))])
    writer = vtk.vtkXMLUnstructuredGridWriter()
    writer.SetFileName(str(FOLDER / f"{name}.vtu"))
    writer.SetInputData(grid)
    writer.SetCompressorTypeToNone()
    configure(writer)
    writer.Write()


def raw_big_endian(writer):
    writer.SetDataModeToAppended()
    writer.EncodeAppendedDataOff()
    writer.SetByteOrderToBigEndian()
    writer.SetHeaderTypeToUInt64()


def compressed(writer):
    writer.SetDataModeToAppended()
    writer.SetCompressorTypeToZLib()


write_vtu("rect_quad_linear", lambda writer: writer.SetDataModeToAscii())
write_vtu("rect_triang_linear", lambda writer: writer.SetDataModeToBinary())
write_vtu("rect_quad_quadratic", raw_big_endian)
write_vtu("rect_triang_quadratic", compressed)
