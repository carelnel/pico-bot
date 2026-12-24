// Tray for the pico-bot body board (hardware/board). Four posts under the board's M3 holes on a base
// with slotted ears, so it screws to a flat surface of your body. Not printed or tested yet.
// Open in OpenSCAD, change the numbers under "Customizer", press F6, export STL.
// Licence: CERN-OHL-P v2.
use <common.scad>

/* [What to make] */
// tray = base with posts, posts = four loose posts to glue or merge into your body, gauge = thin test plate
part = "tray"; // [tray, posts, gauge]

/* [Board: taken from the board files, change only if you change the board] */
board_w = 88;
board_h = 48;
// centre of each mounting hole from the board edges
hole_inset = 3.5;
// room for the FireBeetle's USB-C end, which hangs over the board's left edge
usb_overhang = 2.62;

/* [Posts] */
// gap under the board: at least 3 mm for the solder joints
post_h = 5;
post_d = 7;
// true = holes for M3 brass heat-set inserts, false = M3 screws cut their own thread
use_inserts = false;
insert_d = 4.0;

/* [Base] */
base_t = 2.0;
// extra base around the board
margin = 2.0;
// ears: slotted M3 holes to fix the tray to your body
ears = true;
ear_w = 10;
ear_len = 9;
// cut the middle out to save plastic and let air through
window = true;

$fn = 40;
px = board_w / 2 - hole_inset;
py = board_h / 2 - hole_inset;
grip = m3_grip(use_inserts, insert_d);

module posts() {
    for (sx = [-1, 1], sy = [-1, 1]) translate([sx * px, sy * py, 0]) post(post_d, grip, post_h + base_t, post_h + base_t - 0.8);
}

module tray() {
    difference() {
        union() {
            plate(board_w + 2 * margin, board_h + 2 * margin, base_t, 3);
            if (ears) for (sx = [-1, 1], sy = [-1, 1])
                translate([sx * (board_w / 2 - 14), sy * (board_h / 2 + margin - 0.01), 0]) rotate(sy > 0 ? 0 : 180) ear(ear_w, ear_len, base_t);
        }
        if (window) translate([0, 0, -0.5]) plate(board_w - 4 * hole_inset - 4, board_h - 14, base_t + 1, 3);
    }
    posts();
}

if (part == "tray") tray();
if (part == "posts") posts();
if (part == "gauge") difference() {
    union() {
        gauge_plate(board_w, board_h, 0.8, 3);
        // marks the USB-C overhang
        translate([-board_w / 2 - usb_overhang, -6, 0]) cube([usb_overhang + 1, 12, 0.8]);
    }
    for (sx = [-1, 1], sy = [-1, 1]) translate([sx * px, sy * py, 0]) hole(3.2, 0.8);
    translate([0, 0, -0.5]) plate(board_w - 16, board_h - 16, 2, 3);
}
