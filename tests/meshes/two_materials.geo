// 2D Rectangle of two materials: x in [0, 4], y in [0, 2], split at x = 2 into "steel" (left) and "copper"
// (right), with a sensor point embedded at (3, 1). Tests the node and element sets of the Gmsh reader
// Use the command "gmsh two_materials.geo -2 -format msh41 -o two_materials_triang_linear.msh"

lc = 0.5; // Characteristic length
// Points (x, y, z, mesh size)
Point(1) = {0, 0, 0, lc};
Point(2) = {2, 0, 0, lc};
Point(3) = {4, 0, 0, lc};
Point(4) = {4, 2, 0, lc};
Point(5) = {2, 2, 0, lc};
Point(6) = {0, 2, 0, lc};
Point(7) = {3, 1, 0, lc}; // The sensor

// Lines
Line(1) = {1, 2}; // bottom, steel
Line(2) = {2, 3}; // bottom, copper
Line(3) = {3, 4}; // right
Line(4) = {4, 5}; // top, copper
Line(5) = {5, 6}; // top, steel
Line(6) = {6, 1}; // left
Line(7) = {2, 5}; // the interface

// Surfaces
Curve Loop(1) = {1, 7, 5, 6};
Plane Surface(1) = {1}; // steel
Curve Loop(2) = {2, 3, 4, -7};
Plane Surface(2) = {2}; // copper
Point{7} In Surface{2};

// Physical groups
Physical Line("bottom", 1) = {1, 2};
Physical Line("right", 2) = {3};
Physical Line("top", 3) = {4, 5};
Physical Line("left", 4) = {6};
Physical Surface("steel", 5) = {1};
Physical Surface("copper", 6) = {2};
Physical Point("sensor", 7) = {7};
Physical Point("corners", 8) = {1, 3, 4, 6};

Mesh.ElementOrder = 1;
Mesh 2;
