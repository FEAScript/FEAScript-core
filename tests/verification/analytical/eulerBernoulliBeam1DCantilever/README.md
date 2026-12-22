<img src="https://feascript.github.io/FEAScript-website/assets/feascript-structural-mechanics.png" width="80" alt="FEAScript Euler-Bernoulli beam logo">

# Analytical Test — Euler-Bernoulli Beam in 1D (Cantilever)

## Purpose

This test guards the 1D Euler-Bernoulli beam model (`assembleEulerBernoulliBeamMat`, cubic Hermite
elements) against closed-form results: the textbook element stiffness matrix and the classical
cantilever solution.

It differs from the tests under `tests/regression` in that no stored reference value is used. Both
checks have exact closed-form answers, which the cubic Hermite element reproduces, so a tight
tolerance is used. The regression test in `tests/regression/eulerBernoulliBeam` relies on these
checks to cross-validate its own baseline values.

## Problem setup

| Case | Setup                                                                                            | Exact result                                                                                   |
| ---- | ------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| 1    | Single element, constant EI, no boundary conditions                                              | Hermite beam element stiffness matrix (EI/L³ scaled)                                           |
| 2    | Cantilever, L = 4, EI = 1e5, tip load P = −1000, 1 element                                       | w_tip = P·L³/(3EI), θ_tip = P·L²/(2EI)                                                         |
| 3    | Simply supported beam and cantilever, L = 4, EI = 1e5, uniform load q = −250, 4 elements         | Classical deflection and rotation curves, checked at every node                                |
| 4    | Cantilever, L = 4, EI = 2e5 on [0, 2] and 5e4 on [2, 4], tip load P = −1000, 2, 4 and 8 elements | w_tip = (P/3)·[(L³ − (L−a)³)/EI1 + (L−a)³/EI2], θ_tip = (P/2)·[(L² − (L−a)²)/EI1 + (L−a)²/EI2] |

Case 1 is run for two independent EI/L combinations (`EI = 2e6, L = 5` and `EI = 7.5e4, L = 2.5`),
so that both the `EI` and the `L` scaling of every entry are checked. DOF order is
`[w1, θ1, w2, θ2]`.

## Expected values

- Case 1: every entry of the assembled matrix must match the closed-form matrix to within `1e-6`
  (entries are of order `EI/L³`).
- Case 2: the clamped-end deflection and rotation must be zero, and the tip deflection and rotation
  must match the closed form, to within `1e-9`.
- Case 3: the deflection and rotation must match the closed form at every node, to within `1e-9`.
- Case 4: the tip deflection and rotation must match the closed form to within `1e-9` on every mesh. Each
  mesh has a node at `a = 2`, where EI changes, so the elements reproduce the solution exactly.

## How to run

From the repository root:

```bash
node tests/verification/analytical/eulerBernoulliBeam1DCantilever/analytical.test.js
```

The `test` script in `package.json` also runs this file, so `npm test` works too.

A passing run prints 31 `PASS:` lines followed by `31 passed, 0 failed.`. A failing run prints one or
more `FAIL:` lines, ends with the same summary line format, and exits with code 1.

## After modifying the code

| Situation                                        | Action                                                                                                   |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| Bug fix that should not change results           | Run the test — it must still pass.                                                                       |
| Change to the beam assembler or Hermite elements | The expected values do not move. If a case now fails, the change altered the physics, not the reference. |
| New beam boundary condition or load type         | Add a closed-form case for it here.                                                                      |
