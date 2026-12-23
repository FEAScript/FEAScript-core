<img src="https://feascript.github.io/FEAScript-website/assets/feascript-structural-mechanics.png" width="80" alt="FEAScript Euler-Bernoulli beam logo">

# Analytical Test — Euler-Bernoulli Beam in 1D (Spring Support)

## Purpose

This test checks the transverse spring boundary condition (`{ type: "spring", stiffness }`) of the
1D Euler-Bernoulli beam model against an exact closed-form solution.

## Problem setup

A beam of length `L = 4` and constant bending stiffness `EI = 1e5` is pinned at `x = 0` (`w = 0`),
supported by a linear transverse spring of stiffness `k = 2000` at `x = L` (with zero reference
deflection), and loaded by a point force `P = −1000` at midspan `x = L/2`.

By static equilibrium, the spring carries half of the load:

```
F_s = -k · w(L) = -P / 2   ⇒   w(L) = P / (2k)
```

Superposing the rigid-body displacement from the settling spring end (`(x / L) · w(L)`) and the
bending deflection of a simply supported beam under a central point load gives the midspan
displacement:

```
w(L/2) = P / (4k) + P · L³ / (48 · EI)
```

Because this solution is piecewise cubic with its breakpoint at `x = L/2`, cubic Hermite elements
reproduce the nodal values exactly on meshes with an even number of divisions. The test runs on
meshes of 2 and 4 elements.

## Expected values

| Quantity              | Closed form           | Numeric value  | Tolerance |
| --------------------- | --------------------- | -------------- | --------- |
| Pin displacement w(0) | 0                     | 0              | `1e-9`    |
| Midpoint w(L/2)       | P/(4k) + P·L³/(48·EI) | −0.1383333333… | `1e-9`    |
| Spring w(L)           | P/(2k)                | −0.25          | `1e-9`    |
| Spring force −k·w(L)  | −P/2                  | 500            | `1e-9`    |

## How to run

From the repository root:

```bash
node tests/verification/analytical/eulerBernoulliBeam1DSpringSupport/analytical.test.js
```

`npm test` also runs this file.

A passing run prints 8 `PASS:` lines followed by `8 passed, 0 failed.`. A failing run prints one or
more `FAIL:` lines, ends with the same summary line format, and exits with code 1.

## After modifying the code

| Situation                                          | Action                                                                                                   |
| -------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Bug fix that should not change results             | Run the test — it must still pass.                                                                       |
| Change to the beam assembler or spring BC handling | The expected values do not move. If a case now fails, the change altered the physics, not the reference. |
| New spring option (e.g. non-zero reference)        | Add a closed-form case for it here.                                                                      |
