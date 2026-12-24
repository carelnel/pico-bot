// The pico-bot body: every printed part of the robot's shell.
// Sizes live in sizes.scad. Pick a part below, press F6, export STL. Or run ./build.sh for all of them.
// Each part comes out lying the way it should be printed. None of them needs supports.
// Nothing here has been printed yet: read README.md in this folder first. Licence: CERN-OHL-P v2.
include <parts.scad>

/* [What to make] */
part = "body_front"; // [body_front, body_back, head_front, head_back, face_plate, chest_plate, neck_front, neck_back, arm, shoulder_ring, arm_cap, toe_clamp, base, fit_test]

// =============================================================================================
if (part == "body_front") front_to_bed(body_front) body_front();
if (part == "body_back") back_to_bed(body_back) body_back();
if (part == "head_front") front_to_bed(head_front) head_front();
if (part == "head_back") back_to_bed(head_back) head_back();
if (part == "face_plate") face_plate();
if (part == "chest_plate") chest_plate();
if (part == "neck_front") multmatrix([[1, 0, 0, 0], [0, 0, 1, -body_h], [0, -1, 0, 0], [0, 0, 0, 1]]) neck_half(-1);
if (part == "neck_back") multmatrix([[-1, 0, 0, 0], [0, 0, 1, -body_h], [0, 1, 0, 0], [0, 0, 0, 1]]) neck_half(1);
if (part == "arm") arm();
if (part == "shoulder_ring") shoulder_ring();
if (part == "arm_cap") arm_cap();
if (part == "toe_clamp") toe_clamp();
if (part == "base") rotate([180, 0, 0]) base();
if (part == "fit_test") fit_test();
