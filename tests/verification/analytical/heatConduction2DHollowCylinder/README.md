<img src="https://feascript.github.io/FEAScript-website/assets/feascript-heat-transfer.png" width="80" alt="FEAScript heat conduction logo">

# Analytical Test — Heat Conduction in a Hollow Cylinder

## Purpose

This test guards the 2D `heatConduction` assembly on a curved boundary: the quarter ring has a
constant temperature on the inner arc and convection on the outer arc, so the convection term is
integrated over curved triangle edges. The radial temperature profile is closed-form, and three
meshes check that the error falls as the mesh is refined.

## Problem setup

Quarter of a hollow cylinder with inner radius r₁ = 1 m and outer radius r₂ = 2 m in the first
quadrant, k = 2 W/(m·K), `lusolve`.

| Boundary | Condition                                |
| -------- | ---------------------------------------- |
| Inner    | `constantTemperature`, T₁ = 100 °C       |
| Outer    | `convection`, h = 5 W/(m²·K), T∞ = 20 °C |
| Sides    | `symmetry` (zero flux)                   |

| Case                  | Mesh                                                     |
| --------------------- | -------------------------------------------------------- |
| P1 triangles          | `tests/meshes/hollow_cylinder_triang_linear.msh`         |
| P2 triangles          | `tests/meshes/hollow_cylinder_triang_quadratic.msh`      |
| P2 triangles, refined | `tests/meshes/hollow_cylinder_triang_quadratic_fine.msh` |

## Expected values

| Quantity | Exact solution                                         |
| -------- | ------------------------------------------------------ |
| T(r)     | T₁ − (T₁ − T∞) ln(r / r₁) / (ln(r₂ / r₁) + k / (h r₂)) |

Every nodal temperature must match within the tolerance of its mesh, and the largest error must
fall as the mesh is refined. Observed largest deviations:

| Mesh                  | Nodes | Largest deviation |
| --------------------- | ----- | ----------------- |
| P1 triangles          | 97    | 8.6e-2 °C         |
| P2 triangles          | 351   | 5.3e-3 °C         |
| P2 triangles, refined | 1257  | 7.8e-4 °C         |

## How to run

From the repository root:

```bash
node tests/verification/analytical/heatConduction2DHollowCylinder/analytical.test.js
```

The `test` script in `package.json` also runs this file, so `npm test` works too.

A passing run prints four `PASS:` lines followed by `4 passed, 0 failed.`. A failing run prints one or
more `FAIL:` lines, ends with the same summary line format, and exits with code 1.

## After modifying the code

| Situation                                  | Action                                                                                                   |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| Bug fix that should not change results     | Run the test — it must still pass.                                                                       |
| Change to the convection boundary term     | The expected values do not move. If a case now fails, the change altered the physics, not the reference. |
| Change to curved triangle edges or mapping | Run the test and check that the largest errors stay below the tolerances and still fall with refinement. |
