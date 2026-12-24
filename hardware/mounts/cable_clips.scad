// Cable clips for the looms between base, body and head.
//   clip     open C-shaped clip on a flat pad: glue it down, or use the M3 hole. Press the wires in.
//   saddle   strap over a bundle, two M3 screws. For the fat bundle that goes up into the head.
//   comb     strip with slots that keeps the wires of one plug flat and in order
// Not printed or tested yet. Licence: CERN-OHL-P v2.
use <common.scad>

/* [What to make] */
part = "all"; // [all, clip, saddle, comb]

/* [Sizes] */
// thickness of the bundle the clip or saddle holds. Eight 26 AWG wires are about 5 mm
bundle_d = 5.0;
// width of the clip along the cable
clip_w = 8;
// number of wires in the comb, and the thickness of one wire with its insulation
comb_wires = 8;
wire_d = 1.3;
// hole for an M3 screw in the clip's pad (false = glue only)
screw_hole = true;

$fn = 48;
wall = 1.6;

module clip() {
    od = bundle_d + 2 * wall;
    pad = od + (screw_hole ? 12 : 4);
    difference() {
        union() {
            translate([-od / 2, 0, 0]) cube([pad, clip_w, 1.6]);
            translate([0, 0, od / 2 + 0.4]) rotate([-90, 0, 0]) cylinder(d = od, h = clip_w);
            translate([-od / 2, 0, 0]) cube([od, clip_w, od / 2 + 0.4]);
        }
        translate([0, -0.5, od / 2 + 0.4]) rotate([-90, 0, 0]) cylinder(d = bundle_d, h = clip_w + 1);
        // entry gap at the top, a little narrower than the bundle so the wires stay in
        translate([-bundle_d * 0.35, -0.5, od / 2 + 0.4]) cube([bundle_d * 0.7, clip_w + 1, od]);
        if (screw_hole) translate([od / 2 + 6, clip_w / 2, 0]) hole(3.4, 1.6);
    }
}

module saddle() {
    span = bundle_d + 2 * wall + 16;
    difference() {
        union() {
            translate([-span / 2, 0, 0]) cube([span, clip_w, 2.0]);
            translate([0, 0, 0]) rotate([-90, 0, 0]) cylinder(d = bundle_d + 2 * wall, h = clip_w);
        }
        translate([0, -0.5, 0]) rotate([-90, 0, 0]) cylinder(d = bundle_d, h = clip_w + 1);
        translate([-span, -0.5, -span]) cube([2 * span, clip_w + 1, span]);
        for (s = [-1, 1]) translate([s * (span / 2 - 4), clip_w / 2, 0]) hole(3.4, 2.0);
    }
}

module comb() {
    pitch = wire_d + 1.2;
    len = comb_wires * pitch + 3;
    difference() {
        cube([len, 5, wire_d + 1.8]);
        for (i = [0 : comb_wires - 1]) translate([2.1 + i * pitch, -0.5, 1.2]) {
            translate([0, 0, wire_d / 2]) rotate([-90, 0, 0]) cylinder(d = wire_d + 0.15, h = 6);
            translate([-wire_d * 0.4, 0, wire_d / 2]) cube([wire_d * 0.8, 6, wire_d]);
        }
    }
}

if (part == "clip") clip();
if (part == "saddle") saddle();
if (part == "comb") comb();
if (part == "all") {
    clip();
    translate([0, clip_w + 6, 0]) saddle();
    translate([-8, 2 * clip_w + 14, 0]) comb();
}
