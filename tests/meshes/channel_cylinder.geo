// 2D channel with a circular cylinder: 2 m (length) x 0.4 m (height), cylinder of radius 0.05 m at (0.6, 0.2)
// Generate the mesh with:
//   gmsh channel_cylinder.geo -2 -format msh41 -o channel_cylinder_triang_quadratic.msh
// The reference values of the test come from finer meshes, with -setnumber lc 0.04 and below

// 1. Mesh size (can be changed with -setnumber on the command line)
DefineConstant[ lc = 0.08 ]; // Characteristic length away from the cylinder and the inlet corners
lcCylinder = lc / 8;         // On the cylinder
lcCorner = lc / 16;          // At the inlet corners, where the velocity jumps from the inlet value to zero

// 2. Points (x, y, z, mesh size)
Point(1) = {0, 0, 0, lcCorner};             // Bottom left
Point(2) = {2, 0, 0, lc};                   // Bottom right
Point(3) = {2, 0.4, 0, lc};                 // Top right
Point(4) = {0, 0.4, 0, lcCorner};           // Top left
Point(5) = {0.6, 0.2, 0, lcCylinder};       // Cylinder centre
Point(6) = {0.65, 0.2, 0, lcCylinder};      // Cylinder, right
Point(7) = {0.6, 0.25, 0, lcCylinder};      // Cylinder, top
Point(8) = {0.55, 0.2, 0, lcCylinder};      // Cylinder, left
Point(9) = {0.6, 0.15, 0, lcCylinder};      // Cylinder, bottom
Point(10) = {0.6, 0, 0, lc / 2};            // Wall below the cylinder
Point(11) = {0.6, 0.4, 0, lc / 2};          // Wall above the cylinder
Point(12) = {0, 0.2, 0, lc / 2};            // Middle of the inlet

// 3. Lines, arcs and surface
Line(1) = {1, 10};     // Bottom wall
Line(2) = {10, 2};
Line(3) = {2, 3};      // Outlet
Line(4) = {3, 11};     // Top wall
Line(5) = {11, 4};
Line(6) = {4, 12};     // Inlet
Line(7) = {12, 1};
Circle(8) = {6, 5, 7}; // Cylinder, quarter arcs
Circle(9) = {7, 5, 8};
Circle(10) = {8, 5, 9};
Circle(11) = {9, 5, 6};
Line Loop(1) = {1, 2, 3, 4, 5, 6, 7};
Line Loop(2) = {8, 9, 10, 11};
Plane Surface(1) = {1, 2};

// 4. Physical groups: FEAScript keys the boundary conditions by these names
Physical Line("inlet", 1) = {6, 7};
Physical Line("walls", 2) = {1, 2, 4, 5};
Physical Line("outlet", 3) = {3};
Physical Line("cylinder", 4) = {8, 9, 10, 11};
Physical Surface("domain", 5) = {1};

// 5. Mesh
Mesh.ElementOrder = 2; // 6-node triangles, with curved edges on the cylinder
