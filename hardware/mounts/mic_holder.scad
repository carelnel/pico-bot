// Holder for the INMP441 microphone board, low in the body.
//   cup   glues or screws against the inside of the body wall, over a 2 mm sound hole you drill
//   lid   presses the board into the cup, two M3 screws
// The sound hole in the cup must line up with the tiny hole in the microphone's metal can, and that
// hole must face the body wall. Put a ring of soft foam between board and cup if you have some.
// MEASURE your board: the round purple ones are about 14 mm across, others are rectangular.
// Not printed or tested yet. Licence: CERN-OHL-P v2.
use <common.scad>

/* [What to make] */
part = "all"; // [all, cup, lid, gauge]

/* [Microphone board: MEASURE yours] */
// round = one diameter, rect = width and height
board_shape = "round"; // [round, rect]
board_d = 14.2;
board_w = 14.0;
board_h = 20.0;
// board thickness without the microphone can
board_t = 1.2;
// height of the metal can above the board
can_h = 1.2;
// where the sound port is, measured from the middle of the board
port_x = 0.0;
port_y = 0.0;
// width of the gap for the wires
wire_w = 9;

/* [Fit] */
tol = 0.25;
wall = 1.6;
floor_t = 1.2;
sound_hole_d = 2.0;
// true = holes for M3 brass heat-set inserts, false = screws cut their own thread
use_inserts = false;
insert_d = 4.0;

$fn = 48;
w = (board_shape == "round" ? board_d : board_w) + 2 * tol;
h = (board_shape == "round" ? board_d : board_h) + 2 * tol;
cup_h = floor_t + can_h + board_t;
lug_x = w / 2 + wall + 4;
grip = m3_grip(use_inserts, insert_d);

module board_shape_2d(grow = 0) {
    if (board_shape == "round") circle(d = w + 2 * grow);
    else offset(grow) square([w, h], center = true);
}

module body(t) {
    hull() {
        linear_extrude(t) board_shape_2d(wall);
        for (s = [-1, 1]) translate([s * lug_x, 0, 0]) cylinder(d = 8, h = t);
    }
}

module cup() {
    difference() {
        body(cup_h);
        // the can sits in a small well so the board lies flat; the board pocket is above it
        translate([port_x, port_y, 0]) hole(sound_hole_d, cup_h);
        translate([port_x, port_y, floor_t]) cylinder(d = 6.5, h = cup_h);
        translate([0, 0, floor_t + can_h]) linear_extrude(cup_h) board_shape_2d();
        translate([-wire_w / 2, 0, floor_t + can_h]) cube([wire_w, h, cup_h]);
        for (s = [-1, 1]) translate([s * lug_x, 0, 0.8]) cylinder(d = grip, h = cup_h);
    }
}

module lid() {
    difference() {
        body(1.6);
        for (s = [-1, 1]) translate([s * lug_x, 0, 0]) hole(3.4, 1.6);
        // room for the solder joints of the wires
        translate([-wire_w / 2, 1, -0.5]) cube([wire_w, h, 3]);
    }
}

if (part == "cup") cup();
if (part == "lid") lid();
if (part == "gauge") difference() {
    linear_extrude(1.0) board_shape_2d(2.5);
    translate([0, 0, -0.5]) linear_extrude(2) board_shape_2d();
}
if (part == "all") {
    cup();
    translate([0, h + 2 * wall + 8, 0]) lid();
}
