// Cradle for the Ai-Thinker RD-04 presence sensor (15 x 15 mm radar board).
// Ai-Thinker's specification (V1.1.1) asks for: the antenna side 3 to 5 mm behind the shell, more
// than 2 mm of free space around the antenna, and no metal near it. So this cradle is all plastic,
// has no screws near the board, and its legs set the gap to the shell. The board snaps in between
// two springy arms with the antenna side (the side without the pin holes' solder) facing the shell.
// Glue the leg ends to the inside of the shell, or use the two slotted ears.
// Not printed or tested yet. Licence: CERN-OHL-P v2.
use <common.scad>

/* [What to make] */
part = "cradle"; // [cradle, gauge]

/* [Sensor board: from Ai-Thinker's drawing, check yours] */
board_w = 15.0;
board_h = 15.0;
board_t = 1.0;
// width of the gap for the 6-pin plug or wires, on one edge
wire_w = 13;

/* [Position] */
// gap between the antenna side of the board and the inside of your shell: 3 to 5 mm
shell_gap = 4.0;
// ears with slotted M3 holes, kept 8 mm or more away from the board
ears = true;

/* [Fit] */
tol = 0.25;
wall = 1.6;
// how far the two catches reach over the board's edge. Less = easier to snap in
catch = 0.4;

$fn = 40;
iw = board_w + 2 * tol;
ih = board_h + 2 * tol;
ow = iw + 2 * wall;
oh = ih + 2 * wall;
ledge = 1.0;                      // strip the board rests on, at its edges only
h_total = shell_gap + board_t + 1.2;

module cradle() {
    difference() {
        plate(ow, oh, h_total, 1.5);
        // open middle: nothing in front of the antenna
        translate([0, 0, -0.5]) plate(iw - 2 * ledge, ih - 2 * ledge, h_total + 1, 0.5);
        // board pocket, above the legs
        translate([0, 0, shell_gap]) plate(iw, ih, h_total, 0.3);
        // wires out on the +y side
        translate([-wire_w / 2, 0, shell_gap]) cube([wire_w, oh, h_total]);
    }
    // two small catches over the board's edge
    for (s = [-1, 1]) translate([s * (iw / 2), 0, shell_gap + board_t + 0.3]) rotate([90, 0, 0])
        linear_extrude(5, center = true) polygon([[0, 0], [-s * catch, 0.45], [0, 0.9]]);
    if (ears) for (s = [-1, 1]) translate([s * (ow / 2 - 0.01), 0, 0]) rotate(-s * 90) ear(8, 14, 1.6);
}

if (part == "cradle") cradle();
if (part == "gauge") difference() {
    gauge_plate(ow + 2, oh + 2, 1.0, 1);
    translate([0, 0, -0.5]) plate(iw, ih, 3, 0.3);
}
