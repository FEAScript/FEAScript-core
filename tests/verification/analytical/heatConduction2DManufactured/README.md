<img src="https://feascript.github.io/FEAScript-website/assets/feascript-heat-transfer.png" width="80" alt="FEAScript heat conduction logo">

# Analytical Test — Manufactured Solution for Heat Conduction in 2D

## Purpose

This test guards the order of convergence of `heatConduction` in 2D, for linear and quadratic elements on
quadrilaterals and triangles, with the method of manufactured solutions.

## Problem setup

The unit square with `k = 1 + x` and `T = 0` on the boundary. The solution

```
T = sin(πx) sin(πy)
```

gives, from `Q = −∇·(k ∇T)`, the heat source

```
Q = 2π² (1 + x) sin(πx) sin(πy) − π cos(πx) sin(πy)
```

The error is measured in the L2 norm, with 6 × 6 integration points per element. The element size for the order is
the square root of the mean element area.

## Expected values

The meshes have 8, 16 and 32 elements along a side. Triangles come from `generateTriangleMesh`.

| Elements                 | L2 error                       | Observed orders | Expected order |
| ------------------------ | ------------------------------ | --------------- | -------------- |
| Linear quadrilaterals    | 7.549e-3 → 1.890e-3 → 4.726e-4 | 2.00, 2.00      | 2 ± 0.2        |
| Quadratic quadrilaterals | 2.452e-4 → 3.075e-5 → 3.847e-6 | 3.00, 3.00      | 3 ± 0.2        |
| Linear triangles         | 7.081e-3 → 1.811e-3 → 4.564e-4 | 1.97, 1.99      | 2 ± 0.2        |
| Quadratic triangles      | 1.716e-4 → 2.160e-5 → 2.710e-6 | 2.99, 2.99      | 3 ± 0.2        |

## How to run

From the repository root:

```bash
node tests/verification/analytical/heatConduction2DManufactured/analytical.test.js
```

The `test` script in `package.json` also runs this file, so `npm test` works too.

A passing run prints eight `PASS:` lines followed by `8 passed, 0 failed.`. A failing run prints one or
more `FAIL:` lines, ends with the same summary line format, and exits with code 1.
