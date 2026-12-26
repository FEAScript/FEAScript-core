"""Reference values of the creepingFlow2DCylinder benchmark test, computed with scikit-fem.

Stokes flow past a cylinder in a channel (see README.md), with P2-P1 (Taylor-Hood) triangles whose edges on the
cylinder are curved. The viscosity is 1 Pa s, or 1 + x Pa s for the second case. It prints the drag per unit depth on the mesh of the test (lc = 0.08) and on two finer meshes,
and the value extrapolated from the three (Richardson extrapolation with the observed order). The order is about 1,
because the velocity jumps from the inlet value to zero at the inlet corners.

Needs Gmsh on the path, and: pip install "scikit-fem==10.0.2" scipy meshio
Run:  python3 reference.py
"""

import subprocess
import tempfile
from pathlib import Path

import meshio
import numpy as np
from scipy.sparse import bmat
from skfem import Basis, BilinearForm, ElementTriP1, ElementTriP2, ElementVector, MeshTri2, condense, solve
from skfem.helpers import ddot, div, grad, transpose

MESHES = Path(__file__).resolve().parents[3] / "meshes"


@BilinearForm
def viscous(u, v, w):
    return ddot(grad(u), grad(v))  # viscosity 1 Pa s


@BilinearForm
def viscous_varying(u, v, w):
    return (1 + w.x[0]) * ddot(grad(u) + transpose(grad(u)), grad(v))  # viscosity 1 + x Pa s


@BilinearForm
def divergence(p, v, w):
    return -p * div(v)


def drag(path, viscous_form):
    msh = meshio.read(path)
    triangles = np.vstack([block.data for block in msh.cells if block.type == "triangle6"])
    used, triangles = np.unique(triangles, return_inverse=True)
    mesh = MeshTri2(msh.points[used, :2].T, triangles.reshape(-1, 6).T)

    # Integration of degree 4, as in FEAScript
    velocity = Basis(mesh, ElementVector(ElementTriP2()), intorder=4)
    pressure = Basis(mesh, ElementTriP1(), intorder=4)
    A = viscous_form.assemble(velocity)
    B = divergence.assemble(pressure, velocity)
    K = bmat([[A, B], [B.T, None]], format="csr")

    def dofs(on_boundary):
        ends = on_boundary(*mesh.p[:, mesh.facets])
        facets = np.intersect1d(np.nonzero(ends.all(axis=0))[0], mesh.boundary_facets())
        return velocity.get_dofs(facets=facets)

    inlet = dofs(lambda x, y: np.isclose(x, 0))
    walls = dofs(lambda x, y: np.isclose(y, 0) | np.isclose(y, 0.4))
    cylinder = dofs(lambda x, y: np.isclose(np.hypot(x - 0.6, y - 0.2), 0.05))

    # The walls win at the inlet corners, as in FEAScript. The outlet is traction-free, which sets the pressure level
    x = np.zeros(K.shape[0])
    x[inlet.all(["u^1"])] = 1
    x[walls.all()] = 0
    fixed = np.unique(np.concatenate([inlet.all(), walls.all(), cylinder.all()]))
    x = solve(*condense(K, np.zeros(K.shape[0]), x=x, D=fixed))

    # Force of the fluid on the cylinder: the reaction at its velocity unknowns, with the sign changed
    return triangles.size // 6, K.shape[0], -(K @ x)[cylinder.all(["u^1"])].sum()


def report(label, path, viscous_form=viscous):
    triangles, unknowns, value = drag(path, viscous_form)
    print(f"{label:27s} {triangles:7d} triangles {unknowns:8d} unknowns   drag {value:.10f} N/m", flush=True)
    return value


if __name__ == "__main__":
    report("test mesh, viscosity 1 + x", MESHES / "channel_cylinder_triang_quadratic.msh", viscous_varying)
    values = [report("test mesh", MESHES / "channel_cylinder_triang_quadratic.msh")]
    with tempfile.TemporaryDirectory() as folder:
        for lc in (0.04, 0.02):
            path = Path(folder) / "channel.msh"
            geo = MESHES / "channel_cylinder.geo"
            command = ["gmsh", geo, "-2", "-format", "msh41", "-setnumber", "lc", str(lc), "-o", path]
            subprocess.run(command, check=True, capture_output=True)
            values.append(report(f"lc = {lc}", path))
    ratio = (values[-2] - values[-3]) / (values[-1] - values[-2])
    extrapolated = values[-1] + (values[-1] - values[-2]) / (ratio - 1)
    print(f"extrapolated {extrapolated:.4f} N/m, observed order {np.log2(ratio):.2f}")
