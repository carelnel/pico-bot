// Shared shapes for the pico-bot holders. Each holder file pulls this in with `use <common.scad>`,
// so keep the two files in the same folder.
// Licence: CERN-OHL-P v2.

// Flat plate with rounded corners, centred on x and y, sitting on z = 0.
module plate(w, h, t, r = 2) {
    rr = min(r, w / 2 - 0.01, h / 2 - 0.01);
    linear_extrude(t) offset(rr) offset(-rr) square([w, h], center = true);
}

// Hole all the way through a part that sits on z = 0.
module hole(d, t) {
    translate([0, 0, -0.5]) cylinder(d = d, h = t + 1, $fn = 32);
}

// Long hole, so the holder can slide a little before you tighten the screw.
module slot(d, len, t) {
    hull() for (s = [-1, 1]) translate([s * len / 2, 0, 0]) hole(d, t);
}

// Round post with a hole down the middle, for a screw or a heat-set insert.
module post(od, id, h, depth = 0) {
    d = depth > 0 ? depth : h + 1;
    difference() {
        cylinder(d = od, h = h, $fn = 40);
        translate([0, 0, h - d]) cylinder(d = id, h = d + 0.5, $fn = 32);
    }
}

// Hole for an M3 screw going INTO plastic: 2.8 mm to cut its own thread, or wider for a brass insert.
function m3_grip(use_inserts, insert_d) = use_inserts ? insert_d : 2.8;

// Fixing ear: a tab with one slotted M3 hole. Sits on z = 0, the slot runs along x.
module ear(w, len, t, screw_d = 3.4, slot_len = 4) {
    difference() {
        hull() {
            translate([-w / 2, 0, 0]) cube([w, 0.01, t]);
            translate([0, len - w / 2, 0]) cylinder(d = w, h = t, $fn = 40);
        }
        translate([0, len - w / 2, 0]) slot(screw_d, slot_len, t);
    }
}

// Thin outline to print in ten minutes and hold against the real part before printing the holder.
module gauge_plate(w, h, t = 0.8, r = 1) {
    plate(w, h, t, r);
}
