<img src="https://feascript.github.io/FEAScript-website/assets/feascript-general-form-pde.png" width="80" alt="FEAScript general form PDE logo">

# Analytical Test — Advection-Diffusion in 1D (General Form PDE)

## Purpose

This test guards the `generalFormPDE` physics with a closed-form solution. The only other coverage of
that solver is the stored-value regression under
[`tests/regression/advectionDiffusion1D`](../../../tests/regression/advectionDiffusion1D), which can
only record what the code produced when it was written; here the expected values come from the PDE
itself and do not need re-deriving when the mesh or the element order changes.

## Problem setup

With `A = 1`, `B = −Pe`, `C = 0` and `D = 0` on `x ∈ [0, 1]`, the general form
`A u'' + B u' + C u = D` reduces to `u'' − Pe u' = 0`. Imposing `u(0) = 0` and `u(1) = 1`

gives the exact solution

```
u(x) = (1 − e^(Pe x)) / (1 − e^Pe)
```

Both boundaries are `constantValue`, so no flux condition enters the comparison, and `Pe` is the
only parameter of the case: `Pe = 1` is diffusion-dominated, `Pe = 5` is advection-dominated with a
boundary layer of thickness `1 / Pe` at `x = 1`.

## Expected values

The Galerkin solution of advection-diffusion is not exact at the nodes, unlike the heat conduction
case in
[`heatConduction1DVaryingCoefficients`](../heatConduction1DVaryingCoefficients/README.md), so each
case has a tolerance sized for its element order and mesh instead of `1e-10`.

| Case | Pe  | Elements  | Divisions | Solver methods       | Observed largest deviation | Tolerance          |
| ---- | --- | --------- | --------- | -------------------- | -------------------------- | ------------------ |
| 1    | 1   | quadratic | 16        | `lusolve`            | 6.1e-8                     | `1e-6`             |
| 2    | 5   | quadratic | 32        | `lusolve`            | 1.4e-6                     | `1e-5`             |
| 3    | 5   | linear    | 64        | `lusolve`            | 1.8e-4                     | `1e-3`             |
| 4    | 5   | quadratic | 8, 32     | `lusolve`            | 2.5e-4 → 1.4e-6            | order of magnitude |
| 5    | 5   | linear    | 32        | `lusolve`, `frontal` | 2.2e-16 (difference)       | `1e-12`            |

Case 1 gives the tightest tolerance the discretisation allows, case 2 and case 3 are where a lost
term in the advection integration appears first, case 4 checks that refining the mesh actually
improves the answer, and case 5 compares the frontal assembler against the matrix one.

If a tolerance has to be loosened to make a case pass, suspect the assembler rather than the
reference: the exact solution does not depend on the discretisation.

## How to run

From the repository root:

```bash
node tests/verification/analytical/advectionDiffusion1DGeneralForm/analytical.test.js
```

The `test` script in `package.json` also runs this file, so `npm test` works too.

A passing run prints five `PASS:` lines followed by `5 passed, 0 failed.`. A failing run prints one or
more `FAIL:` lines, ends with the same summary line format, and exits with code 1.

## After modifying the code

| Situation                                       | Action                                                                                                      |
| ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Bug fix that should not change results          | Run the test — it must still pass.                                                                          |
| Change to the coefficient API                   | Update `runSimulation`; the analytical solutions themselves stay valid.                                     |
| Intentional change to quadrature or mapping     | The expected solutions do not move. If a case now fails, the change altered the physics, not the reference. |
| A new `generalFormPDE` assembler or solver path | Add a case here, as case 5 does for the frontal assembler.                                                  |
