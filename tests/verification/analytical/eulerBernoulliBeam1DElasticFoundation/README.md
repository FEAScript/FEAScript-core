<img src="https://feascript.github.io/FEAScript-website/assets/feascript-structural-mechanics.png" width="80" alt="FEAScript Euler-Bernoulli beam logo">

# Analytical Test — Euler-Bernoulli Beam in 1D (Elastic Foundation)

## Purpose

This test checks the elastic foundation term `c0` of the 1D Euler-Bernoulli beam model against an
exact solution.

## Problem setup

A simply supported beam rests on a Winkler foundation of stiffness `k` per unit length and carries
the load `q(x) = q0·sin(πx/L)`, with `L = 10`, `EI = 1e5` and `q0 = −100`. The exact deflection is

```
w(x) = q0 · sin(πx/L) / (EI·(π/L)⁴ + k)
```

With `k = 1000` the foundation carries about half of the load, so an error in either stiffness term
shows up in the result.

## Expected values

The error is the largest nodal deflection error, relative to the exact midspan deflection.

| Case | k    | Elements | Check                                                                             |
| ---- | ---- | -------- | --------------------------------------------------------------------------------- |
| 1    | 1000 | 4, 8, 16 | Error falls by a factor of at least 12 per refinement, below `2e-6` on the finest |
| 2    | 0    | 4, 8, 16 | Nodal deflections are exact, to within `1e-10`                                    |

Cubic Hermite elements are fourth-order accurate, so the expected factor in case 1 is about 16.
Without a foundation they give the exact deflection at the nodes, so the error in case 2 is only
rounding and does not fall with refinement.

## How to run

From the repository root:

```bash
node tests/verification/analytical/eulerBernoulliBeam1DElasticFoundation/analytical.test.js
```

`npm test` also runs this file.

A passing run prints 6 `PASS:` lines followed by `6 passed, 0 failed.`. A failing run prints one or more
`FAIL:` lines, ends with the same summary line format, and exits with code 1.

## After modifying the code

| Situation                                        | Action                                                                                                   |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| Bug fix that should not change results           | Run the test — it must still pass.                                                                       |
| Change to the beam assembler or Hermite elements | The expected values do not move. If a case now fails, the change altered the physics, not the reference. |
| New foundation or load type                      | Add a closed-form case for it here.                                                                      |
