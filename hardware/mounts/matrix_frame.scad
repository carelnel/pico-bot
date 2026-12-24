// Frame for the 8x8 chest matrix (MAX7219 module with a 32 mm square LED block).
//   frame   slips over the LED block from the front; has a shallow pocket for a diffuser sheet
//   strap   bar across the back of the module, screwed to the frame's two posts with M3 screws
// The frame grips the LED block, not the circuit board, so it fits both the long module with the
// chip beside the block and the square one with the chip underneath. MEASURE your block first.
// Not printed or tested yet. Licence: CERN-OHL-P v2.
use <common.scad>

/* [What to make] */
part = "all"; // [all, frame, strap, diffuser, gauge]

/* [LED block: MEASURE yours] */
// width and height of the LED block (1088AS type: 32 x 32 mm)
block_w = 32.0;
block_h = 32.0;
// how far the block stands above its circuit board
block_z = 6.5;
// thickness of everything behind the block's face: block, board, and the chip or sockets on the back
module_z = 20.0;

/* [Frame] */
// extra room around the block. 0.2 for a well tuned printer, 0.4 if parts come out tight
tol = 0.3;
wall = 1.6;
// flange that sits behind the chest opening, all round
flange = 4.0;
flange_t = 1.6;
// pocket in front of the LEDs for a diffuser sheet (0 = no pocket). Print "diffuser" in white, or cut paper.
diffuser_t = 0.6;
// lip that keeps the diffuser and the block from falling out the front
lip = 1.0;
lip_t = 0.8;
// true = holes for M3 brass heat-set inserts, false = screws cut their own thread
use_inserts = false;
insert_d = 4.0;

$fn = 40;
iw = block_w + 2 * tol;
ih = block_h + 2 * tol;
ow = iw + 2 * wall;
oh = ih + 2 * wall;
sleeve = lip_t + diffuser_t + block_z - 0.5;   // stops just short of the circuit board
post_x = ow / 2 + 4.2;
grip = m3_grip(use_inserts, insert_d);
post_h = lip_t + diffuser_t + module_z;

module frame() {
    difference() {
        union() {
            plate(ow + 2 * flange, oh + 2 * flange, flange_t, 2);
            plate(ow, oh, sleeve, 1);
            for (s = [-1, 1]) hull() {
                translate([s * post_x, 0, 0]) cylinder(d = 8, h = flange_t);
                translate([s * (ow / 2 - 0.5), -4, 0]) cube([1, 8, flange_t]);
            }
        }
        // window, with a lip at the front
        translate([0, 0, -0.5]) plate(iw - 2 * lip, ih - 2 * lip, sleeve + 1, 0.5);
        translate([0, 0, lip_t]) plate(iw, ih, sleeve + 1, 0.3);
    }
    for (s = [-1, 1]) translate([s * post_x, 0, 0]) post(8, grip, post_h, 10);
}

module strap() {
    difference() {
        hull() for (s = [-1, 1]) translate([s * post_x, 0, 0]) cylinder(d = 8, h = 2.4);
        for (s = [-1, 1]) translate([s * post_x, 0, 0]) hole(3.4, 2.4);
    }
}

module diffuser() {
    plate(iw - 0.3, ih - 0.3, max(diffuser_t, 0.4), 0.3);
}

if (part == "frame") frame();
if (part == "strap") strap();
if (part == "diffuser") diffuser();
if (part == "gauge") difference() {
    gauge_plate(ow + 4, oh + 4, 1.2, 1);
    translate([0, 0, -0.5]) plate(iw, ih, 3, 0.3);
}
if (part == "all") {
    frame();
    translate([0, oh / 2 + flange + 10, 0]) strap();
    translate([ow + 2 * flange + 12, 0, 0]) diffuser();
}
