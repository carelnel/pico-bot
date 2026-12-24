// Bracket for one arm servo (SG90 or MG90S class "9 g" servo). Print two.
// The servo drops into the window from the front and is held by its own two small screws.
// The foot has two slotted M3 holes; or set foot = false and merge the plate into your body.
// Default sizes are the usual SG90 figures. Clones differ by a few tenths: MEASURE yours.
// Not printed or tested yet. Licence: CERN-OHL-P v2.
use <common.scad>

/* [What to make] */
part = "bracket"; // [bracket, gauge]

/* [Servo: MEASURE yours] */
// body, seen from the shaft side: long side and short side (SG90 22.8 x 12.2, MG90S 22.8 x 12.4)
body_l = 22.8;
body_w = 12.4;
// distance between the two fixing holes in the servo's ears (SG90 about 27.8)
ear_holes = 27.8;
// full length across the ears (about 32.3)
ear_l = 32.5;
// from the underside of the ears down to the bottom of the servo (about 16)
below_ears = 16.0;
// hole for the servo's own screws to bite into
ear_screw_d = 1.8;

/* [Bracket] */
tol = 0.3;
plate_t = 3.0;
// plastic around the servo window
rim = 4.0;
// foot with slotted M3 holes, at a right angle to the plate
foot = true;
foot_len = 14;
foot_t = 3.0;
// notch in the long edge of the window for the servo's plug, if it will not pass through the window
cable_notch = false;

$fn = 40;
pw = ear_l + 2 * rim - 2;       // plate size
ph = body_w + 2 * rim;
drop = below_ears + 1.0;        // how far the servo hangs behind the plate

module plate_part() {
    difference() {
        plate(pw, ph, plate_t, 2);
        translate([0, 0, -0.5]) plate(body_l + 2 * tol, body_w + 2 * tol, plate_t + 1, 0.4);
        for (s = [-1, 1]) translate([s * ear_holes / 2, 0, 0]) hole(ear_screw_d, plate_t);
        if (cable_notch) translate([-body_l / 2 + 1, body_w / 2 + tol - 0.5, -0.5]) cube([5, 2.5, plate_t + 1]);
    }
}

module bracket() {
    // the plate stands upright on the foot; printed lying on the plate
    plate_part();
    if (foot) {
        translate([0, -ph / 2, 0]) difference() {
            translate([-pw / 2, -foot_t, 0]) cube([pw, foot_t, drop + plate_t]);
            for (s = [-1, 1]) translate([s * (pw / 2 - 7), 0.5, plate_t + drop / 2 + 1]) rotate([90, 0, 0]) rotate(90) slot(3.4, 4, foot_t + 1);
        }
        // gussets at both ends
        for (s = [-1, 1]) translate([s * (pw / 2 - 1) - 1, -ph / 2, plate_t - 0.01]) rotate([90, 0, 90])
            linear_extrude(2) polygon([[0, 0], [rim - 0.5, 0], [0, drop * 0.7]]);
    }
}

if (part == "bracket") bracket();
if (part == "gauge") difference() {
    gauge_plate(pw, ph, 1.0, 2);
    translate([0, 0, -0.5]) plate(body_l + 2 * tol, body_w + 2 * tol, 3, 0.4);
    for (s = [-1, 1]) translate([s * ear_holes / 2, 0, 0]) hole(ear_screw_d, 1);
}
