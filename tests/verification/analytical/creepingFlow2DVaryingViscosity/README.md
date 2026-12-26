<img src="https://feascript.github.io/FEAScript-website/assets/feascript-creeping-flow.png" width="80" alt="FEAScript creeping flow logo">

# Analytical Test — Creeping Flow in 2D with a Varying Viscosity

## Purpose

This test guards the viscous term of `creepingFlow`, `∇·(μ(∇u + ∇uᵀ))`, for a viscosity that varies in space. For
a constant viscosity the part of `∇uᵀ` is zero inside the domain; for a varying one it is not.

## Problem setup

The unit square with `μ = 1 + x`. The stagnation flow

```
u = x,   v = −y,   p = 2x
```

is an exact solution: the viscous force is `2 dμ/dx = 2` in x and `0` in y, and it balances the pressure
gradient. Without the part of `∇uᵀ` the pressure would be `x`.

The velocity changes along the boundary, which `constantVelocity` cannot describe, so the test sets the exact
velocity of the boundary nodes, and the pressure of one node, in the assembled system itself.

| Case                 | Mesh                                 |
| -------------------- | ------------------------------------ |
| Q2-Q1 quadrilaterals | 4 × 4                                |
| P2-P1 triangles      | `generateTriangleMesh`, size of 0.25 |

## Expected values

Both element pairs reproduce the solution exactly, so every nodal value of `u`, `v` and `p` must match within
`1e-10`. The largest observed deviations are of order `1e-15` for the velocity and `1e-13` for the pressure.

## How to run

From the repository root:

```bash
node tests/verification/analytical/creepingFlow2DVaryingViscosity/analytical.test.js
```

The `test` script in `package.json` also runs this file, so `npm test` works too.

A passing run prints six `PASS:` lines followed by `6 passed, 0 failed.`. A failing run prints one or
more `FAIL:` lines, ends with the same summary line format, and exits with code 1.
