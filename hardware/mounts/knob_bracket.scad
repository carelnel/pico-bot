// Bracket for the KY-040 volume knob (rotary encoder with a threaded 7 mm bushing).
// The encoder's bushing goes through the round hole and is held by its own nut. If your body wall is
// 3 mm or thinner you do not need this part at all: drill a 7.2 mm hole in the wall instead.
// Use the bracket when the knob should sit behind a thicker wall or on a flat floor.
// MEASURE the bushing of your encoder: most are 7 mm across and 5 to 7 mm long.
// Not printed or tested yet. Licence: CERN-OHL-P v2.
use <common.scad>

/* [What to make] */
part = "bracket"; // [bracket, gauge]

/* [Encoder: MEASURE yours] */
bushing_d = 7.0;
// the small metal tab next to the bushing that stops the encoder turning: distance from the centre (0 = no slot)
tab_offset = 6.0;
tab_w = 2.4;
tab_l = 1.4;
// the KY-040 circuit board: width across, and from the shaft centre down to the pin end
board_w = 19.0;
board_below = 17.0;

/* [Bracket] */
tol = 0.2;
// keep this at 3 mm or less, or the nut will not reach the thread
face_t = 2.4;
// height of the shaft centre above the foot
shaft_h = 14.0;
foot_len = 14;
foot_t = 2.4;

$fn = 48;
fw = board_w + 10;
fh = shaft_h + 9;

module face() {
    difference() {
        translate([0, fh / 2, 0]) plate(fw, fh, face_t, 2);
        translate([0, shaft_h, 0]) hole(bushing_d + 2 * tol, face_t);
        if (tab_offset > 0) translate([-tab_offset - tab_l / 2, shaft_h - tab_w / 2, -0.5]) cube([tab_l, tab_w, face_t + 1]);
    }
}

module bracket() {
    // printed lying on the face plate; the foot stands up at the bottom edge
    face();
    difference() {
        translate([-fw / 2, 0, 0]) cube([fw, foot_t, foot_len + face_t]);
        for (s = [-1, 1]) translate([s * (fw / 2 - 6), -0.5, face_t + foot_len / 2 + 1]) rotate([-90, 0, 0]) rotate(90) slot(3.4, 4, foot_t + 1);
    }
    for (s = [-1, 1]) translate([s * (fw / 2 - 1) - 1, foot_t - 0.01, face_t - 0.01]) rotate([90, 0, 90])
        linear_extrude(2) polygon([[0, 0], [6, 0], [0, foot_len * 0.7]]);
}

if (part == "bracket") bracket();
if (part == "gauge") difference() {
    gauge_plate(20, 20, 1.0, 2);
    hole(bushing_d + 2 * tol, 1);
    if (tab_offset > 0) translate([-tab_offset - tab_l / 2, -tab_w / 2, -0.5]) cube([tab_l, tab_w, 2]);
}
