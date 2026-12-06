// The unit cube in tetrahedra, to test that the Gmsh reader leaves out the elements it cannot use.
// faces = 0: only the bottom face (z = 0) is a physical surface, so the mesh has flat triangles and tetrahedra
// faces = 1: every face is a physical surface, so the triangles are not in a plane
// Use the commands
//   gmsh cube.geo -3 -setnumber faces 0 -format msh41 -o cube_tetra_bottom.msh
//   gmsh cube.geo -3 -setnumber faces 1 -format msh41 -o cube_tetra_faces.msh

If (!Exists(faces))
  faces = 0;
EndIf

lc = 0.5; // Characteristic length
// The bottom face, z = 0
Point(1) = {0, 0, 0, lc};
Point(2) = {1, 0, 0, lc};
Point(3) = {1, 1, 0, lc};
Point(4) = {0, 1, 0, lc};
Line(1) = {1, 2}; // y = 0
Line(2) = {2, 3}; // x = 1
Line(3) = {3, 4}; // y = 1
Line(4) = {4, 1}; // x = 0
Curve Loop(1) = {1, 2, 3, 4};
Plane Surface(1) = {1};

// The cube: out[0] is the top face, out[1] the volume, out[2] to out[5] the side faces
out[] = Extrude {0, 0, 1} { Surface{1}; };

Physical Volume("solid", 1) = {out[1]};
If (faces == 0)
  Physical Surface("bottom", 2) = {1};
  Physical Curve("front", 3) = {1};
Else
  Physical Surface("faces", 2) = {1, out[0], out[2], out[3], out[4], out[5]};
EndIf
