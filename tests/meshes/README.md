<img src="https://feascript.github.io/FEAScript-website/assets/feascript-mesh.png" width="80" alt="FEAScript mesh logo">

# Test Meshes

Gmsh meshes (`.msh` version 4.1, ASCII, unless the name ends in `_2.2`) shared by the tests, generated from
[`rect.geo`](rect.geo) (rectangle x ∈ [0, 4], y ∈ [0, 2], characteristic length 0.7) and
[`lshape.geo`](lshape.geo) (L-shaped domain, see [below](#l-shaped-domain-meshes)).

Mesh files are named `<geometry>_<element shape>_<element order>.msh`, with element shape
`quad` (quadrilaterals) or `triang` (triangles) and element order `linear` or `quadratic`.

| Mesh file                   | Gmsh element types                  | `elementOrder` |
| --------------------------- | ----------------------------------- | -------------- |
| `rect_quad_linear.msh`      | 4-node quadrilaterals, 2-node lines | `linear`       |
| `rect_quad_quadratic.msh`   | 9-node quadrilaterals, 3-node lines | `quadratic`    |
| `rect_triang_linear.msh`    | 3-node triangles, 2-node lines      | `linear`       |
| `rect_triang_quadratic.msh` | 6-node triangles, 3-node lines      | `quadratic`    |

Physical groups, the same in all `rect` meshes. The boundary conditions are keyed by the name; the tag minus
one is kept as a deprecated alias:

| Physical tag | Name   | Deprecated key |
| ------------ | ------ | -------------- |
| 1            | bottom | 0              |
| 2            | right  | 1              |
| 3            | top    | 2              |
| 4            | left   | 3              |
| 5            | domain | —              |

## Regenerating the meshes

`rect.geo` generates the linear triangle mesh as is. For the other meshes, edit two lines of
`rect.geo` first:

| Mesh file                   | `Recombine Surface{1};` | `Mesh.ElementOrder` |
| --------------------------- | ----------------------- | ------------------- |
| `rect_quad_linear.msh`      | Uncommented             | `1`                 |
| `rect_quad_quadratic.msh`   | Uncommented             | `2`                 |
| `rect_triang_linear.msh`    | Commented               | `1`                 |
| `rect_triang_quadratic.msh` | Commented               | `2`                 |

Then run (Gmsh 4.12.1 was used):

```bash
gmsh rect.geo -save -format msh41 -o <mesh file>
```

`rect_quad_linear_2.2.msh`, `rect_quad_quadratic_2.2.msh` and `rect_triang_linear_2.2.msh` are the same meshes
in the MSH 2.2 format, for the tests of the 2.2 reader. Generate them with `-format msh22` instead of
`-format msh41`.

`rect_reversed_groups_4.1.msh` is the linear triangle mesh with some entities reversed in their physical groups:
`"bottom"` is `{-1}`, `"left"` is `{-4}` and `"domain"` is `{-1}`, and a `Physical Point("corner") = {-1};` is
added ([#217](https://github.com/FEAScript/FEAScript-core/issues/217)).

`rect_quad_quadratic.msh` has the same nodes and elements as `rect_quad.msh` used by the
[`heatConduction2DFinGmsh.js`](../../examples/heatConduction/heatConduction2DFin/heatConduction2DFinGmsh.js) example,
but its physical groups are tagged bottom, right, top, left; the example mesh tags them bottom, left, top, right,
like the sides of FEAScript structured meshes.

### The same meshes as `.inp` and `.vtu`

The four `rect` meshes in the table above are also here as `.inp` and `.vtu` files, to test that the formats give the
same solution ([#151](https://github.com/FEAScript/FEAScript-core/issues/151)). `rect_quad8.inp` is
`rect_quad8.msh` (see [below](#meshes-with-elements-the-reader-leaves-out)). Gmsh writes the `.inp` files from the
`.msh` files:

```bash
gmsh rect_quad_linear.msh -save -format inp -o rect_quad_linear.inp
```

[`writeVtu.py`](writeVtu.py) writes the `.vtu` files with VTK (9.2 was used) from the `.inp` files, each with another
way to store the data. One integer cell array of 0 and 1 per physical group marks its cells. The point fields are
`temperature` = x + 10 y and `gradient` = (1, 10, 0), and the cell field `number` is the number of the cell:

| Mesh file                   | Data                                           |
| --------------------------- | ---------------------------------------------- |
| `rect_quad_linear.vtu`      | ASCII                                          |
| `rect_triang_linear.vtu`    | Base64, inside the arrays                      |
| `rect_quad_quadratic.vtu`   | Raw, appended, big-endian, with 64-bit headers |
| `rect_triang_quadratic.vtu` | Base64, appended, compressed with zlib         |

## Used by

- [`regression/heatConduction2DFin`](../regression/heatConduction2DFin/README.md)
- [`regression/solidificationFront2D`](../regression/solidificationFront2D/README.md)
- [`regression/lidDrivenCavity2DCreepingFlow`](../regression/lidDrivenCavity2DCreepingFlow/README.md)
- [`verification/analytical/creepingFlow2DCouette`](../verification/analytical/creepingFlow2DCouette/README.md)
- [`verification/analytical/frontPropagation2DPlanarFront`](../verification/analytical/frontPropagation2DPlanarFront/README.md)
- [`unit/plotInterpolation.test.js`](../unit/plotInterpolation.test.js)
- [`unit/gmshReader.test.js`](../unit/gmshReader.test.js), with the 2.2 meshes
- [`unit/meshImport.test.js`](../unit/meshImport.test.js), with the `.inp` and `.vtu` meshes

## L-shaped domain meshes

[`lshape.geo`](lshape.geo) describes the L-shaped domain of the Code_Aster TPLP01 benchmark: the
square x, y ∈ [0, 0.8] without the quarter x ∈ [0.4, 0.8], y ∈ [0, 0.4]. The characteristic length
is 0.05, refined to 0.01 at the re-entrant corner (0.4, 0.4). The boundary is split, and interior
points are embedded, so that the meshes have nodes at the 13 reference points of TPLP01 (the 0.2 m
grid inside the domain).

| Mesh file                     | Gmsh element types                  | `elementOrder` |
| ----------------------------- | ----------------------------------- | -------------- |
| `lshape_quad_quadratic.msh`   | 9-node quadrilaterals, 3-node lines | `quadratic`    |
| `lshape_triang_quadratic.msh` | 6-node triangles, 3-node lines      | `quadratic`    |

| Physical tag | Name      | Edges            | Boundary key |
| ------------ | --------- | ---------------- | ------------ |
| 1            | left      | x = 0            | 0            |
| 2            | right     | x = 0.8, y ≥ 0.4 | 1            |
| 3            | insulated | all other edges  | 2            |
| 4            | domain    | —                | —            |

`lshape.geo` generates the triangle mesh as is. For the quadrilateral mesh, uncomment
`Recombine Surface{1};` first. Then run (Gmsh 4.12.1 was used):

```bash
gmsh lshape.geo -save -format msh41 -o <mesh file>
```

Used by:

- [`verification/benchmark/heatConduction2DCodeAsterTplp01`](../verification/benchmark/heatConduction2DCodeAsterTplp01/README.md)
- [`verification/benchmark/heatConduction2DLShapeSource`](../verification/benchmark/heatConduction2DLShapeSource/README.md)

## Channel with a cylinder mesh

[`channel_cylinder.geo`](channel_cylinder.geo) describes the channel x ∈ [0, 2], y ∈ [0, 0.4] without a circular
cylinder of radius 0.05 at (0.6, 0.2). The characteristic length is 0.08, refined to 0.01 on the cylinder and to
0.005 at the inlet corners. The elements on the cylinder have curved edges.

| Mesh file                               | Gmsh element types             | `elementOrder` |
| --------------------------------------- | ------------------------------ | -------------- |
| `channel_cylinder_triang_quadratic.msh` | 6-node triangles, 3-node lines | `quadratic`    |

| Physical tag | Name     |
| ------------ | -------- |
| 1            | inlet    |
| 2            | walls    |
| 3            | outlet   |
| 4            | cylinder |
| 5            | domain   |

`channel_cylinder.geo` generates it as is (Gmsh 4.12.1 was used):

```bash
gmsh channel_cylinder.geo -2 -format msh41 -o channel_cylinder_triang_quadratic.msh
```

Used by [`verification/benchmark/creepingFlow2DCylinder`](../verification/benchmark/creepingFlow2DCylinder/README.md).

## Rectangle with a hole meshes

[`rect_with_hole.geo`](rect_with_hole.geo) describes the domain of the homepage fin example: the rectangle
x ∈ [0, 4], y ∈ [0, 2] without a circular hole of radius 0.5 at (2, 1). The quadratic elements along the hole
have curved edges, which the contour plot test uses to check the point location in curved elements
([#134](https://github.com/FEAScript/FEAScript-core/issues/134)).

| Mesh file                             | Gmsh element types                  | `elementOrder` |
| ------------------------------------- | ----------------------------------- | -------------- |
| `rect_with_hole_quad_quadratic.msh`   | 9-node quadrilaterals, 3-node lines | `quadratic`    |
| `rect_with_hole_triang_quadratic.msh` | 6-node triangles, 3-node lines      | `quadratic`    |

| Physical tag | Name   |
| ------------ | ------ |
| 1            | bottom |
| 2            | left   |
| 3            | top    |
| 4            | right  |
| 5            | hole   |
| 6            | domain |

`rect_with_hole_quad_quadratic.msh` is the same file as the one of the website tutorials. `rect_with_hole.geo`
generates it as is; for the triangle mesh, comment out `Recombine Surface{1};` first. Then run (Gmsh 4.12.1 was
used):

```bash
gmsh rect_with_hole.geo -2 -format msh41 -o <mesh file>
```

Used by [`unit/plotInterpolation.test.js`](../unit/plotInterpolation.test.js).

## Hollow cylinder meshes

[`hollow_cylinder.geo`](hollow_cylinder.geo) describes a quarter of a hollow cylinder: the quarter ring of
inner radius 1 m and outer radius 2 m in the first quadrant. The inner and outer arcs have curved edges, which
the hollow cylinder test uses to check convection on curved triangle edges.

| Mesh file                                   | Gmsh element types             | `elementOrder` |
| ------------------------------------------- | ------------------------------ | -------------- |
| `hollow_cylinder_triang_linear.msh`         | 3-node triangles, 2-node lines | `linear`       |
| `hollow_cylinder_triang_quadratic.msh`      | 6-node triangles, 3-node lines | `quadratic`    |
| `hollow_cylinder_triang_quadratic_fine.msh` | 6-node triangles, 3-node lines | `quadratic`    |

| Physical tag | Name   | Edges                    |
| ------------ | ------ | ------------------------ |
| 1            | inner  | inner arc, r = 1         |
| 2            | outer  | outer arc, r = 2         |
| 3            | sides  | sides along x = 0, y = 0 |
| 4            | domain | —                        |

`hollow_cylinder.geo` generates the quadratic mesh as is. For the linear mesh, set `Mesh.ElementOrder = 1`
first; for the finer quadratic mesh, add `-setnumber lc 0.1`. Then run (Gmsh 4.12.1 was used):

```bash
gmsh hollow_cylinder.geo -2 -format msh41 -o hollow_cylinder_triang_quadratic.msh
```

Used by [`verification/analytical/heatConduction2DHollowCylinder`](../verification/analytical/heatConduction2DHollowCylinder/README.md).

## Two materials mesh

[`two_materials.geo`](two_materials.geo) describes the rectangle x ∈ [0, 4], y ∈ [0, 2] in two surfaces split at
x = 2, with a point embedded at (3, 1). Its 2D and 0D physical groups test the element and node sets of the
Gmsh reader ([#149](https://github.com/FEAScript/FEAScript-core/issues/149)).

| Mesh file                         | Gmsh element types                            | `elementOrder` |
| --------------------------------- | --------------------------------------------- | -------------- |
| `two_materials_triang_linear.msh` | 3-node triangles, 2-node lines, 1-node points | `linear`       |

| Physical tag | Name    | Dimension | Entities         |
| ------------ | ------- | --------- | ---------------- |
| 1            | bottom  | 1         | y = 0            |
| 2            | right   | 1         | x = 4            |
| 3            | top     | 1         | y = 2            |
| 4            | left    | 1         | x = 0            |
| 5            | steel   | 2         | x < 2            |
| 6            | copper  | 2         | x > 2            |
| 7            | sensor  | 0         | the point (3, 1) |
| 8            | corners | 0         | the four corners |

`two_materials.geo` generates it as is (Gmsh 4.12.1 was used):

```bash
gmsh two_materials.geo -2 -format msh41 -o two_materials_triang_linear.msh
```

Used by [`unit/gmshReader.test.js`](../unit/gmshReader.test.js).

## Rectangle with a clockwise surface

[`rect_clockwise.geo`](rect_clockwise.geo) is the rectangle x ∈ [0, 4], y ∈ [0, 2] in two surfaces split at x = 2.
The curve loop of the right one runs clockwise, so Gmsh writes its elements clockwise. The meshes test that the Gmsh
reader turns them. Run (Gmsh 4.12.1 was used), and for the `quad` meshes add `Recombine Surface{1, 2};` first:

```bash
gmsh rect_clockwise.geo -2 -order 1 -format msh41 -o rect_clockwise_triang_linear.msh
gmsh rect_clockwise.geo -2 -order 2 -format msh41 -o rect_clockwise_triang_quadratic.msh
```

Used by [`unit/gmshReader.test.js`](../unit/gmshReader.test.js).

## Meshes with elements the reader leaves out

These test that the Gmsh reader leaves out the elements it cannot use, lists them in the import report, and fails
with a clear message when what is left is not a 2D mesh
([#149](https://github.com/FEAScript/FEAScript-core/issues/149)).

| Mesh file               | Made from                          | Gmsh element types                                |
| ----------------------- | ---------------------------------- | ------------------------------------------------- |
| `cube_tetra_bottom.msh` | [`cube.geo`](cube.geo), faces = 0  | 4-node tetrahedra, 3-node triangles, 2-node lines |
| `cube_tetra_faces.msh`  | [`cube.geo`](cube.geo), faces = 1  | 4-node tetrahedra, 3-node triangles               |
| `rect_quad8.msh`        | [`rect_quad8.geo`](rect_quad8.geo) | 8-node quadrilaterals, 3-node lines               |

`cube.geo` is the unit cube in tetrahedra. With `faces = 0`, only its bottom face z = 0 ("bottom") and the edge
y = 0 of it ("front") are physical groups, so the reader uses the flat triangles of that face. With `faces = 1`,
every face is in the group "faces", so the triangles are not in a plane. `rect_quad8.geo` is the rectangle of
`rect.geo` in 8-node (serendipity) quadrilaterals. Run (Gmsh 4.12.1 was used):

```bash
gmsh cube.geo -3 -setnumber faces 0 -format msh41 -o cube_tetra_bottom.msh
gmsh cube.geo -3 -setnumber faces 1 -format msh41 -o cube_tetra_faces.msh
gmsh rect_quad8.geo -2 -format msh41 -o rect_quad8.msh
```

Used by [`unit/gmshReader.test.js`](../unit/gmshReader.test.js).
