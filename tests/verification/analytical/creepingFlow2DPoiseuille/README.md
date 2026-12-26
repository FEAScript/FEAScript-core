<img src="https://feascript.github.io/FEAScript-website/assets/feascript-creeping-flow.png" width="80" alt="FEAScript creeping flow logo">

# Analytical Test — Poiseuille Flow in 2D (Creeping Flow)

## Purpose

This test guards the pressure gradient of `creepingFlow`, which is zero in
[`creepingFlow2DCouette`](../creepingFlow2DCouette/README.md), and the stress-free outlet of a channel.

## Problem setup

A channel of length `L = 3` and height `H = 0.5`, with viscosity `μ = 2`:

| Boundary        | Boundary condition              |
| --------------- | ------------------------------- |
| `left`          | Constant velocity, u = 1, v = 0 |
| `bottom`, `top` | No slip                         |
| `right`         | Stress-free                     |

Away from the inlet the flow is the Poiseuille flow of the flow rate `Q` per unit depth:

```
u = 6 Q y (H − y) / H³,   v = 0,   p = 12 μ Q (L − x) / H³
```

The disturbance of the uniform inlet falls as `exp(−7.5 x / H)`, to about `1e-13` at `x = 4 H`. The test compares the
nodes from `x = 4 H = 2` on.

`Q` comes from the velocities prescribed at the inlet nodes, not from the solution. The two corner nodes take the
zero velocity of the walls, so `Q` is a little below `1 × H` and depends on the mesh.

| Case                 | Mesh                                | `Q`      |
| -------------------- | ----------------------------------- | -------- |
| Q2-Q1 quadrilaterals | 48 × 8                              | 0.479167 |
| P2-P1 triangles      | `generateTriangleMesh`, size of 0.1 | 0.458333 |

## Expected values

Both element pairs reproduce Poiseuille flow exactly, so every compared value of `u`, `v` and `p` must match within
`1e-10`, relative to the mean velocity and to the pressure at the inlet. The largest observed deviations are of
order `1e-13`, what is left of the disturbance of the inlet.

The elements must be short enough along the channel to follow the decay of that disturbance: with 24 × 8
quadrilaterals it is still `2e-9` at `x = 2`, and the test would fail.

## How to run

From the repository root:

```bash
node tests/verification/analytical/creepingFlow2DPoiseuille/analytical.test.js
```

The `test` script in `package.json` also runs this file, so `npm test` works too.

A passing run prints six `PASS:` lines followed by `6 passed, 0 failed.`. A failing run prints one or
more `FAIL:` lines, ends with the same summary line format, and exits with code 1.
