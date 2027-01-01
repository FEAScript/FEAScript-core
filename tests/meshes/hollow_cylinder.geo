// Quarter of a hollow cylinder: inner radius 1 m, outer radius 2 m, in the first quadrant
// The inner arc is held at a constant temperature, the outer arc has convection and the two
// straight sides are symmetry (zero flux)
// Generate the quadratic mesh with:
//   gmsh hollow_cylinder.geo -2 -format msh41 -o hollow_cylinder_triang_quadratic.msh
// For the linear mesh, set Mesh.ElementOrder to 1 first; for the finer quadratic mesh,
// add -setnumber lc 0.1

// 1. Mesh size (can be changed with -setnumber on the command line)
DefineConstant[ lc = 0.2 ];

// 2. Points (x, y, z, mesh size)
Point(1) = {1, 0, 0, lc}; // Inner arc, on the x axis
Point(2) = {2, 0, 0, lc}; // Outer arc, on the x axis
Point(3) = {0, 2, 0, lc}; // Outer arc, on the y axis
Point(4) = {0, 1, 0, lc}; // Inner arc, on the y axis
Point(5) = {0, 0, 0, lc}; // Centre

// 3. Arcs and lines
Circle(1) = {2, 5, 3}; // Outer arc
Circle(2) = {1, 5, 4}; // Inner arc
Line(3) = {4, 3};      // Side along the y axis
Line(4) = {2, 1};      // Side along the x axis

Line Loop(1) = {2, 3, -1, 4};
Plane Surface(1) = {1};

// 4. Physical groups: FEAScript keys the boundary conditions by these names
Physical Line("inner", 1) = {2};
Physical Line("outer", 2) = {1};
Physical Line("sides", 3) = {3, 4};
Physical Surface("domain", 4) = {1};

// 5. Mesh
Mesh.ElementOrder = 2; // 6-node triangles, with curved edges on both arcs
