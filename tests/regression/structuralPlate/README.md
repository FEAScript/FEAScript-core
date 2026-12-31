<img src="https://feascript.github.io/FEAScript-website/assets/feascript-structural-mechanics.png" width="80" alt="FEAScript structural plate logo">

# Regression Test — Structural Plate in 2D (Uniform Edge Load)

## Purpose

This test guards the numerical output of the 2D structural plate example against unintended changes to
the plate solver or assembler.

It replicates the problem set up in
[`structuralPlate2D.js`](../../../examples/structuralPlate/structuralPlate2D/structuralPlate2D.js) —
Example 10.1 from J.N. Reddy, _An Introduction to the Finite Element Method_, 2nd ed., McGraw-Hill, 1993
(pp. 469–472) — and compares the assembled matrix, the displacements and the stresses with those printed in
the book.

## Problem setup

| Parameter         | Value                                                         |
| ----------------- | ------------------------------------------------------------- |
| Domain            | 120 in × 160 in                                               |
| Thickness         | 0.036 in                                                      |
| Young's modulus E | 30 × 10⁶ psi                                                  |
| Poisson's ratio   | 0.25                                                          |
| Left edge         | Fixed: u = 0, v = 0                                           |
| Right edge        | Uniform load p₀ = 10 lb/in along x                            |
| Mesh              | 2 linear triangles, split along the diagonal from node 1 to 3 |
| Solver            | LU decomposition (`lusolve`)                                  |

```
4 ───── 3 →
│ ②   ╱ │ →
│   ╱   │ →  p₀
│ ╱   ① │ →
1 ───── 2 →
```

The mesh is given with `setMesh`, because the mesh generator does not make a mesh this coarse. Table 10.2 is
computed on five more meshes, described below.

The test takes the inches and pounds of the book with `setUnits`, so every number can be compared with the
printed one. The example solves the same problem in SI units.

## Expected values

### Stiffness matrix and load vector, Eq. (10.45)

These are the equations of the free nodes 2 and 3, in lb/in and lb:

```
     ⎡  93.0  -36.0  -16.2   14.4 ⎤ ⎧ U₂ ⎫   ⎧ 800 ⎫
10⁴  ⎢ -36.0   72.0   21.6  -43.2 ⎥ ⎪ V₂ ⎪ = ⎪   0 ⎪
     ⎢ -16.2   21.6   93.0    0.0 ⎥ ⎪ U₃ ⎪   ⎪ 800 ⎪
     ⎣  14.4  -43.2    0.0   72.0 ⎦ ⎩ V₃ ⎭   ⎩   0 ⎭
```

Tolerance: `1e-6` lb/in and lb.

The book gets each element matrix from `h A [B]ᵀ[C][B]`, Eq. (10.32), which holds only for linear
triangles. FEAScript integrates Eq. (10.29b) with Gauss points instead, which works for every element type
and gives the same matrix here.

### Displacements

| Quantity | Baseline (10⁻⁴ in) | Table 10.1 (10⁻⁴ in) |
| -------- | ------------------ | -------------------- |
| U₂       | 11.29111438        | 11.291               |
| V₂       | 1.96367207         | 1.9637               |
| U₃       | 10.11291114        | 10.113               |
| V₃       | −1.08001964        | −1.08                |

Tolerance used in the baseline assertions: `4e-12` in.

The baseline comes from FEAScript and agrees with Table 10.1 in every printed digit. Eq. (10.46) of the book
gives slightly different values (11.28, 1.97, 10.10, −1.09), because they come from an inverse rounded to
three digits.

### Finer meshes, Tables 10.1 and 10.2

Displacements at the corner (120, 0) in, in 10⁻⁴ in:

| Mesh             | u      | v      |
| ---------------- | ------ | ------ |
| 2 triangles      | 11.291 | 1.9637 |
| 1 × 1 rectangle  | 10.853 | 2.3256 |
| 2 × 2 rectangles | 11.078 | 2.0212 |
| 4 × 4 rectangles | 11.150 | 2.0094 |

The tolerance is half of the last printed digit.

### Table 10.2

**Deflections and stresses in an isotropic plate subjected to uniform edge load (Example 10.1)**

| Mesh        |       | u(120, 0)<br>(× 10⁻⁴) | v(120, 0)<br>(× 10⁻⁴) | σx                    | σy                   | σxy                  |
| ----------- | ----- | --------------------- | --------------------- | --------------------- | -------------------- | -------------------- |
| Triangular  | 1 × 1 | 11.291                | 1.9637                | 285.9<br>(80, 53.33)† | 14.40<br>(80, 53.33) | 10.80<br>(80, 53.33) |
|             | 2 × 2 | 11.372                | 2.1745                | 279.7<br>(80, 53.33)  | 69.36<br>(20, 53.33) | 23.20<br>(40, 26.67) |
|             | 4 × 4 | 11.284                | 2.1255                | 280.0<br>(80, 53.33)  | 69.59<br>(10, 26.67) | 35.93<br>(20, 13.33) |
| Rectangular | 1 × 1 | 10.853                | 2.3256                | 277.8<br>(60, 80)     | 25.84<br>(60, 80)    | 0.0<br>(60, 80)      |
|             | 2 × 2 | 11.078                | 2.0212                | 277.8<br>(30, 40)     | 37.46<br>(30, 40)    | 13.23<br>(30, 40)    |
|             | 4 × 4 | 11.150                | 2.0094                | 280.4<br>(75, 60)     | 49.74<br>(15, 60)    | 27.73<br>(15, 20)    |

† Location of the stress.

The caption, headings and values are those printed in the book (p. 472). Displacements and locations are in
inches and stresses in psi. The tolerance for the stresses is also half of the last printed digit: 0.05 psi for
σx and 0.005 psi for σy and σxy, plus 2% for rounding.

An n × n triangular mesh has n × n equal rectangles, each split along the diagonal from its bottom left to its
top right corner, as in the figure above. The test builds these meshes by hand, because the mesh generator
places the triangles its own way. The book does not draw the finer ones, but the stress locations it prints are
centroids of triangles split along this diagonal.

The model returns displacements only, so the test computes the stresses itself, from the derivatives of the
displacements at the centroid of the element and the plane stress coefficients of Eq. (10.48). A failure in the
stresses alone, with u and v still passing, therefore points to the displacements away from the corner, the
basis functions or the isoparametric mapping.

## Equilibrium check

The test also recovers the reactions at the fixed edge, from the system assembled without the support, and
asserts that forces along x, forces along y, and moments about node 1 each add up to ~0. Tolerance: `1e-6`.

## Patch test

Under a uniform stress the exact displacements are linear in x and y, so every element type must reproduce
them. The test takes that exact solution and checks that its nodal forces balance the loads on the four
edges, for linear and quadratic triangles and quadrilaterals. This covers the element matrix and the edge
load of each element type. Tolerance: `1e-9`, relative to the largest nodal load.

## How to run

From the repository root:

```bash
node tests/regression/structuralPlate/regression.test.js
```

The `test` script in `package.json` also runs this file, so `npm test` works too.

A passing run prints 52 `PASS:` lines followed by `52 passed, 0 failed.`. A failing run prints one or
more `FAIL:` lines, ends with the same summary line format, and exits with code 1.

## After modifying the code

| Situation                                             | Action                                                                                                                                                                                            |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Bug fix that should not change results                | Run the test — it must still pass.                                                                                                                                                                |
| The check "2 triangles share the diagonal 1-3" fails  | `setMesh` no longer reads the mesh of the book as given, so the values of the book for 2 triangles fail too. The plate model is not at fault: look at the mesh format (`src/mesh/meshFormat.js`). |
| Intentional algorithm change (new element type, etc.) | The values of the book must still hold. Update `EXPECTED` only for a change in rounding.                                                                                                          |
| New boundary condition type                           | Update both the test and `structuralPlate2D.js` together.                                                                                                                                         |
