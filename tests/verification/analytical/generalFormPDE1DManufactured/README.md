<img src="https://feascript.github.io/FEAScript-website/assets/feascript-general-form-pde.png" width="80" alt="FEAScript general form PDE logo">

# Analytical Test — Manufactured Solution for the General Form PDE in 1D

## Purpose

This test guards the `generalFormPDE` physics with the method of manufactured solutions: a
closed-form `u` is chosen first and the source term `D` is derived from it, so every expected
value comes from the PDE itself and never from solver output. It complements
[`advectionDiffusion1DGeneralForm`](../advectionDiffusion1DGeneralForm/README.md), which keeps `A`
and `B` constant and `C = D = 0`: here `A`, `B`, `C` and `D` all vary with `x`.

## Problem setup

On `x ∈ [0, 1]` the model solves the divergence-form equation

```
(A u')' + B u' + C u = D
```

with

```
A(x) = 1 + x,   B(x) = x,   C(x) = −1 − x²
```

and the manufactured solution

```
u(x) = sin(2x) + x³
```

whose derivatives are

```
u'(x) = 2 cos(2x) + 3x²,   u''(x) = −4 sin(2x) + 6x,   A'(x) = 1
```

Substituting `u` into the PDE gives the source term

```
D = (A u')' + B u' + C u
  = A u'' + A' u' + B u' + C u
  = (1 + x) u'' + (1 + x) u' − (1 + x²) u
```

The test implements `D` in exactly this form, one line per term, from small `exactSolution`,
`exactDerivative` and `exactSecondDerivative` functions, so the coefficient can be checked by
eye. Both boundaries are `constantValue` with the values of the exact solution: `u(0) = 0` and
`u(1) = sin(2) + 1`.

## Expected values

Case 1 compares every nodal value with `u` on a single mesh per element order. The observed
deviations are far above round-off, and each tolerance leaves roughly a factor of five of
headroom.

| Case | Elements  | Divisions | Solver    | Observed largest deviation | Tolerance |
| ---- | --------- | --------- | --------- | -------------------------- | --------- |
| 1    | linear    | 16        | `lusolve` | 1.703e-5                   | `1e-4`    |
| 1    | quadratic | 8         | `lusolve` | 4.025e-6                   | `2e-5`    |

Case 2 refines the same problem through 8, 16, 32 and 64 divisions and asserts every halving of
`h` at the expected rate. Linear elements are second order in the nodal values; quadratic
elements are fourth order there because 1D nodal values are superconvergent (better than the
`O(h³)` of the L2 norm). The finest quadratic mesh still deviates by about `1e-9`, many orders of
magnitude above round-off, so the measured rates are not polluted by floating-point noise.

| Case | Elements  | Divisions     | Observed largest deviations               | Observed rates   | Expected rate | Rate window |
| ---- | --------- | ------------- | ----------------------------------------- | ---------------- | ------------- | ----------- |
| 2    | linear    | 8, 16, 32, 64 | 7.025e-5 → 1.703e-5 → 4.259e-6 → 1.062e-6 | 2.04, 2.00, 2.00 | 2             | ± 0.2       |
| 2    | quadratic | 8, 16, 32, 64 | 4.025e-6 → 2.579e-7 → 1.631e-8 → 1.025e-9 | 3.96, 3.98, 3.99 | 4             | ± 0.2       |

The rate is computed as `rate = log2(e_coarse / e_fine)` for each consecutive pair of meshes.

If a tolerance has to be loosened to make a case pass, suspect the assembler rather than the
reference: the manufactured solution does not depend on the discretization.

## How to run

From the repository root:

```bash
node tests/verification/analytical/generalFormPDE1DManufactured/analytical.test.js
```

The `test` script in `package.json` also runs this file, so `npm test` works too.

A passing run prints eight `PASS:` lines followed by `8 passed, 0 failed.`. A failing run prints
one or more `FAIL:` lines, ends with the same summary line format, and exits with code 1.

## After modifying the code

| Situation                                       | Action                                                                                                   |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Bug fix that should not change results          | Run the test — it must still pass.                                                                       |
| Change to the coefficient API                   | Update `runSimulation`; the manufactured solution and the derivation of `D` stay valid.                  |
| Intentional change to quadrature or mapping     | The expected values do not move. If a case now fails, the change altered the physics, not the reference. |
| A new `generalFormPDE` assembler or solver path | Add a case here; the manufactured solution and the derivation of `D` stay valid.                         |
