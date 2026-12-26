"""Reference values of the heatConduction2DLShapeSource benchmark test, computed with scikit-fem.

Heat conduction with a uniform source in an L-shaped domain (see README.md), with P2 triangles on uniform grids. The
error of a uniform grid falls slowly at the re-entrant corner, so the values are extrapolated from the last three
grids (Richardson extrapolation with the observed order).

Needs: pip install "scikit-fem==10.0.2"
Run:   python3 reference.py
"""

import numpy as np
from skfem import Basis, ElementTriP2, MeshTri, condense, solve
from skfem.models.poisson import laplace, unit_load

SOURCE = 1000  # W/m3, with a thermal conductivity of 1 W/(m K)


def solve_on_grid(n):
    grid = np.linspace(0, 0.8, n + 1)
    mesh = MeshTri.init_tensor(grid, grid)
    x, y = mesh.p[:, mesh.t].mean(axis=1)
    mesh = mesh.remove_elements(np.nonzero((x > 0.4) & (y < 0.4))[0])
    basis = Basis(mesh, ElementTriP2())
    load = unit_load.assemble(basis)
    temperature = solve(*condense(laplace.assemble(basis), SOURCE * load, D=basis.get_dofs()))
    return (basis.probes(np.array([[0.2], [0.6]])) @ temperature)[0], load @ temperature


def extrapolate(values):
    ratio = (values[-2] - values[-3]) / (values[-1] - values[-2])
    return values[-1] + (values[-1] - values[-2]) / (ratio - 1), np.log2(ratio)


if __name__ == "__main__":
    results = []
    for n in (16, 32, 64, 128, 256):
        results.append(solve_on_grid(n))
        print(f"n = {n:3d}   T(0.2, 0.6) = {results[-1][0]:.8f} degC   integral = {results[-1][1]:.8f} degC m2")
    for name, values in zip(("T(0.2, 0.6)", "integral"), zip(*results)):
        value, order = extrapolate(values)
        print(f"{name}: extrapolated {value:.6f}, observed order {order:.2f}")
