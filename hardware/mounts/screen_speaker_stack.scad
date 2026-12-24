// Head stack: round 1.28" GC9A01 screen at the front, speaker right behind it.
// Three printed parts held together by four M3 screws from the back:
//   bezel        sits behind your head's face opening, the screen's glass looks out through its window
//   clamp        presses the screen's circuit board into the bezel
//   speaker_cap  holds the speaker against the back of the clamp, cone facing backwards into the head
// GC9A01 modules differ from seller to seller: measure yours and set the numbers marked MEASURE.
// Not printed or tested yet. Licence: CERN-OHL-P v2.
use <common.scad>

/* [What to make] */
part = "all"; // [all, bezel, clamp, speaker_cap, gauge]

/* [Screen module: MEASURE yours] */
// round window for the picture (the lit area of a 1.28" panel is 32.4 mm across)
window_d = 33.0;
// the glass: widest size across, and how far it stands above the circuit board
glass_d = 36.0;
glass_h = 1.8;
// the screen's circuit board: width, height, and corner radius (half the width = round board)
pcb_w = 38.0;
pcb_h = 45.0;
pcb_r = 6.0;
// board thickness plus the parts on its back (not the pins)
pcb_t = 1.6;
// how far the middle of the glass sits above the middle of the board (0 = centred)
glass_offset = 0.0;
// gap in the wall where the pins or cable leave: width, and which side (0 bottom, 90 right, 180 top, 270 left)
cable_w = 22;
cable_side = 0;

/* [Speaker: MEASURE yours] */
speaker_d = 28.0;
// full height of the speaker, magnet included
speaker_h = 5.0;
// width of the flat rim the cap presses on
speaker_rim = 2.0;

/* [Fit and strength] */
// extra room around every part. 0.2 for a well tuned printer, 0.4 if parts come out tight
tol = 0.3;
wall = 2.0;
face_t = 1.2;
plate_t = 2.0;
// depth of the hollow in the clamp, for the parts on the back of the screen's board
relief = 1.6;
// width of the edge strip of the board that the clamp presses on
press_w = 2.0;
cap_t = 1.6;
// true = holes for M3 brass heat-set inserts in the bezel, false = screws cut their own thread
use_inserts = false;
insert_d = 4.0;

$fn = 64;
in_w = pcb_w + 2 * tol;
in_h = pcb_h + 2 * tol;
out_w = in_w + 2 * wall;
out_h = in_h + 2 * wall;
depth = face_t + glass_h + pcb_t;       // bezel height: face, glass pocket, board pocket
sx = out_w / 2 + 3.2;                   // screw posts sit outside the board, left and right
sy = out_h / 2 - 6;
grip = m3_grip(use_inserts, insert_d);

module screw_spots() {
    for (a = [-1, 1], b = [-1, 1]) translate([a * sx, b * sy, 0]) children();
}

module lugs(t) {
    hull() screw_spots() cylinder(d = 8.4, h = t);
}

module bezel() {
    difference() {
        union() {
            plate(out_w, out_h, depth, pcb_r + wall);
            lugs(depth);
        }
        // picture window, glass pocket, board pocket
        translate([0, glass_offset, 0]) hole(window_d, depth);
        translate([0, glass_offset, face_t]) cylinder(d = glass_d + 2 * tol, h = depth);
        translate([0, 0, face_t + glass_h]) plate(in_w, in_h, depth, pcb_r);
        // way out for pins or cable
        rotate(cable_side) translate([-cable_w / 2, -out_h, face_t + glass_h]) cube([cable_w, out_h, depth]);
        screw_spots() translate([0, 0, 1.0]) cylinder(d = grip, h = depth);
    }
}

module clamp() {
    t = plate_t + relief;
    difference() {
        union() {
            lugs(t);
            plate(out_w, out_h, t, pcb_r + wall);
        }
        screw_spots() hole(3.4, t);
        // hollow on the screen side, so the clamp presses on the board's edge and not on its parts
        translate([0, 0, plate_t]) plate(in_w - 2 * press_w, in_h - 2 * press_w, relief + 1, max(1, pcb_r - press_w));
        // way out for pins or cable
        rotate(cable_side) translate([-cable_w / 2, -out_h, -0.5]) cube([cable_w, out_h - in_h / 2 + press_w + 4, t + 1]);
    }
}

// The speaker sits with its magnet against the clamp and its cone facing the cap's holes.
module speaker_cap() {
    difference() {
        union() {
            lugs(cap_t);
            screw_spots() cylinder(d = 8.4, h = cap_t + speaker_h - 0.3);
            // ring that centres the speaker's rim
            cylinder(d = speaker_d + 2 * tol + 2 * wall, h = cap_t + 2.0);
        }
        screw_spots() hole(3.4, cap_t + speaker_h);
        translate([0, 0, cap_t]) cylinder(d = speaker_d + 2 * tol, h = 3);
        // way out for pins or cable, in line with the gap in the clamp
        rotate(cable_side) translate([-cable_w / 2, -out_h, -0.5]) cube([cable_w, out_h - in_h / 2 + press_w + 4, cap_t + 1]);
        // sound holes: a ring of slots leaves a centre disc to protect the cone
        for (a = [0 : 30 : 359]) rotate(a) hull() {
            translate([4.5, 0, 0]) hole(2.2, cap_t);
            translate([speaker_d / 2 - speaker_rim - 1.5, 0, 0]) hole(2.2, cap_t);
        }
    }
}

module gauge() {
    // thin copy of the bezel's pockets: the screen should drop in and the picture should be centred
    difference() {
        plate(out_w, out_h, 0.8 + glass_h, pcb_r + wall);
        translate([0, glass_offset, 0]) hole(window_d, 5);
        translate([0, glass_offset, 0.8]) cylinder(d = glass_d + 2 * tol, h = 5);
    }
    translate([0, 0, 0.8 + glass_h]) difference() {
        plate(out_w, out_h, 1.2, pcb_r + wall);
        translate([0, 0, -1]) plate(in_w, in_h, 4, pcb_r);
        rotate(cable_side) translate([-cable_w / 2, -out_h, -1]) cube([cable_w, out_h, 4]);
    }
}

if (part == "bezel") bezel();
if (part == "clamp") clamp();
if (part == "speaker_cap") speaker_cap();
if (part == "gauge") gauge();
if (part == "all") {
    // laid out flat, each in the position it prints in
    bezel();
    translate([out_w + 16, 0, 0]) clamp();
    translate([2 * (out_w + 16), 0, 0]) speaker_cap();
}
