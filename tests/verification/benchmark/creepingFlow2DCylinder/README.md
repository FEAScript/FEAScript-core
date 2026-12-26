<img src="https://feascript.github.io/FEAScript-website/assets/feascript-creeping-flow.png" width="80" alt="FEAScript creeping flow logo">

# Benchmark Test — Cylinder in a Channel (2D Creeping Flow)

## Purpose

This test checks the drag that `creepingFlow` gives on a cylinder in a channel, on triangles with curved edges.
The problem has no closed-form solution, so the drag is compared with that of another finite element library,
[scikit-fem](https://github.com/kinnala/scikit-fem).

## Problem setup

A channel 2 m long and 0.4 m high, with a cylinder of radius 0.05 m at `(0.6, 0.2)`. Viscosity `μ = 1 Pa·s`:

| Boundary   | Boundary condition                  |
| ---------- | ----------------------------------- |
| `inlet`    | Constant velocity, u = 1 m/s, v = 0 |
| `walls`    | No slip                             |
| `cylinder` | No slip                             |
| `outlet`   | Stress-free                         |

At the inlet corners the velocity jumps from 1 m/s to zero. The corner nodes take the no-slip value.

A second case has the viscosity `μ = 1 + x Pa·s`, with the same boundary conditions.

The mesh is `tests/meshes/channel_cylinder_triang_quadratic.msh`, 2331 P2-P1 triangles from
[`channel_cylinder.geo`](../../../meshes/channel_cylinder.geo), refined at the cylinder and at the inlet corners.

The drag is the sum of the x-momentum equations of the cylinder nodes, assembled without boundary conditions:
the reaction that holds the cylinder.

## Expected values

| Reference                | Drag (N/m)        | FEAScript     | Tolerance (relative) |
| ------------------------ | ----------------- | ------------- | -------------------- |
| scikit-fem, same mesh    | **31.8023516309** | 31.8023516309 | `1e-8`               |
| scikit-fem, extrapolated | **31.942**        | 31.802        | `5e-3`               |

With the viscosity `1 + x`, the drag on the same mesh is **50.8790987936** N/m in both programs (tolerance `1e-8`). Here
the viscous term has the part of `∇uᵀ`, and the outlet has zero traction. The test also checks that `(x, y) => 1` gives
the drag of the number `1`, within `1e-12`.

On the same mesh both programs solve the same equations, so they must agree closely. The second check compares
with the value scikit-fem 10.0.2 converges to: 31.8024, 31.8740 and 31.9089 N/m on meshes with `lc` = 0.08 (the
one of the test), 0.04 and 0.02, extrapolated to 31.942 N/m (Richardson extrapolation). A mesh with `lc` = 0.01
gives 31.9259 N/m and the same extrapolated value. The observed order is about 1, because of the velocity jump at
the inlet corners.

## How to run

From the repository root:

```bash
node tests/verification/benchmark/creepingFlow2DCylinder/benchmark.test.js
```

The `test` script in `package.json` also runs this file, so `npm test` works too.

A passing run prints four `PASS:` lines followed by `4 passed, 0 failed.`. A failing run prints one or
more `FAIL:` lines, ends with the same summary line format, and exits with code 1.

The test does not need Python. To compute the reference values again, install the packages named at the top of
[`reference.py`](reference.py) and run it; it takes a few seconds.

## After modifying the code

| Situation                              | Action                                                                    |
| -------------------------------------- | ------------------------------------------------------------------------- |
| Bug fix that should not change results | Run the test — it must still pass.                                        |
| Change of the integration rule         | The same-mesh drag changes slightly; use the same rule in `reference.py`. |
| Regenerating the mesh                  | Run `reference.py` again for the drag on the new mesh.                    |
