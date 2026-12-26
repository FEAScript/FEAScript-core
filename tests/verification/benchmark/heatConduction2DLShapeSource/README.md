<img src="https://feascript.github.io/FEAScript-website/assets/feascript-heat-transfer.png" width="80" alt="FEAScript heat conduction logo">

# Benchmark Test — Heat Source in an L-Shaped Domain (2D Heat Conduction)

## Purpose

This test checks that `heatConduction` handles a uniform heat source in a domain with a re-entrant corner,
where the temperature gradient is singular. The problem has no closed-form solution, so the results are
compared with those of another finite element library, [scikit-fem](https://github.com/kinnala/scikit-fem).

## Problem setup

The L-shaped domain of [`lshape.geo`](../../../meshes/lshape.geo): a 0.8 m by 0.8 m square without its 0.4 m by
0.4 m bottom right quarter, with the re-entrant corner at `(0.4, 0.4)`. Thermal conductivity
`k = 1 W/(m·K)`, uniform heat source `Q = 1000 W/m³`, and `T = 0 °C` on the whole boundary.

| Case              | Mesh                                                     |
| ----------------- | -------------------------------------------------------- |
| P2 triangles      | `tests/meshes/lshape_triang_quadratic.msh` (6-node, 618) |
| Q2 quadrilaterals | `tests/meshes/lshape_quad_quadratic.msh` (9-node, 321)   |

## Expected values

| Quantity                            | scikit-fem   | P2 triangles | Q2 quadrilaterals |
| ----------------------------------- | ------------ | ------------ | ----------------- |
| Temperature at `(0.2, 0.6)` (°C)    | **20.96847** | 20.96327     | 20.96757          |
| Integral of the temperature (°C·m²) | **5.48034**  | 5.47854      | 5.47940           |

Tolerance used in the assertions: `1e-3` (relative). The largest deviation is 0.033 %.

The reference values are from scikit-fem 10.0.2 with P2 triangles on five uniform grids, the finest of 98 304
triangles, extrapolated from the last three (Richardson extrapolation). The observed order is 1.33 for the
temperature and 1.34 for the integral, close to the 4/3 expected from the singularity at the corner.

## How to run

From the repository root:

```bash
node tests/verification/benchmark/heatConduction2DLShapeSource/benchmark.test.js
```

The `test` script in `package.json` also runs this file, so `npm test` works too.

A passing run prints four `PASS:` lines followed by `4 passed, 0 failed.`. A failing run prints one or
more `FAIL:` lines, ends with the same summary line format, and exits with code 1.

The test does not need Python. To compute the reference values again, install the packages named at the top of
[`reference.py`](reference.py) and run it; it takes a few seconds.

## After modifying the code

| Situation                              | Action                                                                                    |
| -------------------------------------- | ----------------------------------------------------------------------------------------- |
| Bug fix that should not change results | Run the test — it must still pass.                                                        |
| Intentional algorithm change           | Re-check that the results stay close to the reference and adjust the tolerance if needed. |
