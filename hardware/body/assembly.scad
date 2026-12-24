// The whole robot put together, with stand-ins for the bought parts. Used for the pictures and for
// the collision check; not for printing. It reads the finished STL files from stl/, so run
// ./build.sh stl first. Open it in OpenSCAD and change "view" to look around.
// Licence: CERN-OHL-P v2.
include <parts.scad>

/* [What to show] */
// whole = closed robot, open = back halves and arm taken off, exploded = pulled apart, cut = sliced through the middle
view = "whole"; // [whole, open, exploded, cut, cut_side, step1, step2, step3, step4, step5, step6, step7, step8]
// one item only, standing where it belongs (the check script uses this). "" = everything
only = "";
// stand-ins for the bought parts
show_parts = true;

shell_col = [0.90, 0.89, 0.86];
dark_col = [0.20, 0.21, 0.24];
pcb_col = [0.12, 0.38, 0.25];
metal_col = [0.72, 0.73, 0.76];
servo_col = [0.22, 0.42, 0.78];
wire_zone_col = [0.95, 0.75, 0.2, 0.35];

// standing a printed part back up from the way it lies in its STL
module front_up(depth) { multmatrix([[-1, 0, 0, 0], [0, 0, 1, -depth], [0, 1, 0, 0], [0, 0, 0, 1]]) children(); }
module back_up(depth) { multmatrix([[1, 0, 0, 0], [0, 0, -1, depth], [0, 1, 0, 0], [0, 0, 0, 1]]) children(); }
module stl(name) { import(str("stl/", name, ".stl"), convexity = 10); }
module arm_place(sx) {
    xa = body_w / 2 + arm_gap;
    if (sx > 0) multmatrix([[0, 0, 1, xa], [1, 0, 0, 0], [0, 1, 0, shoulder_z], [0, 0, 0, 1]]) children();
    else multmatrix([[0, 0, -1, -xa], [-1, 0, 0, 0], [0, 1, 0, shoulder_z], [0, 0, 0, 1]]) children();
}
module ring_place(sx) {
    c = body_w / 2 + ring_t + 0.1;
    if (sx > 0) multmatrix([[0, 0, -1, c], [-1, 0, 0, 0], [0, 1, 0, shoulder_z], [0, 0, 0, 1]]) children();
    else multmatrix([[0, 0, 1, -c], [1, 0, 0, 0], [0, 1, 0, shoulder_z], [0, 0, 0, 1]]) children();
}
// a toe clamp on its post c = [x, z, nose direction] of a front wall at y = yf
module clamp_place(c, yf) {
    translate([c[0], yf + clamp_post_h + 2, c[1]]) rotate([0, atan2(-c[3], c[2]), 0]) rotate([90, 0, 0]) children();
}
module flip() { rotate([0, 180, 0]) children(); }

// ---------------------------------------------------------------------------------------------
// Stand-ins for the bought parts, at the sizes in sizes.scad
// ---------------------------------------------------------------------------------------------
fb_x0 = brd_cx - brd_w / 2 - brd_usb_over;        // USB-C end of the FireBeetle
fb_yb = brd_y - 1.6 - brd_socket_h;               // back face of the FireBeetle
// a point given in the board's own millimetres (from its top left corner, seen from the parts side)
function bx(x) = brd_cx - brd_w / 2 + x;
function bz(y) = brd_cz + brd_h / 2 - y;

module m_board() {
    color(pcb_col) translate([brd_cx, 0, brd_cz]) ext_y(brd_y - 1.6, brd_y) rrect(brd_w, brd_h, 3);
    // socket strips, FireBeetle, its radio can and USB-C socket
    color(dark_col) for (sz = [-1, 1]) translate([fb_x0 + 8, fb_yb, brd_cz + sz * 11.43 - 1.27]) cube([46, brd_socket_h, 2.54]);
    color([0.1, 0.1, 0.12]) translate([fb_x0, fb_yb - 1.6, brd_cz - 12.7]) cube([60, 1.6, 25.4]);
    color(metal_col) translate([fb_x0 + 34, fb_yb - 1.6 - 3.2, brd_cz - 9]) cube([19, 3.2, 18]);
    color(metal_col) translate([fb_x0 - 0.3, fb_yb - 1.6 - 3.2, brd_cz - 4.5]) cube([7.5, 3.2, 9]);
    // plugs along the two long edges, the big capacitor, the amplifier in its socket
    color([0.93, 0.93, 0.88]) {
        for (r = [[8.5, 26.5], [50, 68]]) translate([bx(r[0]), brd_y - 1.6 - 7, bz(4.4) - 2.9]) cube([r[1] - r[0], 7, 5.8]);
        translate([bx(8.5), brd_y - 1.6 - 7, bz(43.6) - 2.9]) cube([71.5, 7, 5.8]);
    }
    color([0.2, 0.3, 0.7]) translate([bx(43.5), brd_y - 1.6, bz(6)]) rotate([90, 0, 0]) cylinder(d = 8, h = 12.5);
    color([0.15, 0.2, 0.5]) translate([bx(64), brd_y - 1.6 - 8.5 - 4.6, bz(30)]) cube([18, 4.6, 20]);
    color(dark_col) translate([bx(64.5), brd_y - 1.6 - 8.5, bz(13)]) cube([17.8, 8.5, 2.54]);
}
// space the plugs and the first bend of their wires need in front of the board
module m_board_wires() {
    color(wire_zone_col) {
        for (r = [[8.5, 26.5], [50, 68]]) translate([bx(r[0]), brd_y - 1.6 - 14, bz(4.4) - 2.9]) cube([r[1] - r[0], 7, 5.8]);
        translate([bx(8.5), brd_y - 1.6 - 14, bz(43.6) - 2.9]) cube([71.5, 7, 5.8]);
    }
}
// the FireBeetle's printed antenna, with 8 mm of air around it that must stay free of metal
module m_antenna_zone() {
    color([1, 0.3, 0.3, 0.3]) translate([fb_x0 + 53 - 8, fb_yb - 1.6 - 3.2 - 8, brd_cz - 9.3 - 8]) cube([7 + 16, 3.2 + 1.6 + 8, 18.6 + 16]);
}
module m_usb_plug() {
    color(dark_col) translate([fb_x0 - 30, usb_y - 3.25, brd_cz - 6.2]) cube([30.5, 6.5, 12.4]);
}
module m_servo(sx) {
    mirror([sx < 0 ? 1 : 0, 0, 0]) {
        color(servo_col) {
            translate([srv_x_top - srv_above_ears - srv_ear_t - srv_below_ears, -srv_w / 2, shoulder_z - srv_lo]) cube([srv_above_ears + srv_ear_t + srv_below_ears, srv_w, srv_len]);
            translate([srv_x_ear - srv_ear_t, -srv_w / 2, shoulder_z - srv_lo - srv_ear]) cube([srv_ear_t, srv_w, srv_ear_len]);
            translate([srv_x_top, 0, shoulder_z]) rotate([0, 90, 0]) cylinder(d = srv_boss_d, h = srv_boss_h);
            translate([srv_x_top, 0, shoulder_z - 6]) rotate([0, 90, 0]) cylinder(d = 5.5, h = srv_boss_h);
        }
        color("white") translate([srv_x_top + srv_boss_h, 0, shoulder_z]) rotate([0, 90, 0]) cylinder(d = 4.8, h = 3.2);
    }
}
// the single-arm horn, pressed into the arm
module m_horn(sx) {
    arm_place(sx) color("white") {
        translate([0, 0, -horn_hub_below]) cylinder(d = horn_hub_d, h = horn_hub_below + horn_t);
        linear_extrude(horn_t) hull() {
            circle(d = horn_w_hub);
            translate([0, -(horn_len - horn_w_tip / 2), 0]) circle(d = horn_w_tip);
        }
    }
}
module m_matrix() {
    on_front_wall(yf_b, mx_z) translate([0, 0, mx_lip_t + mx_diff_t]) {
        color([0.08, 0.08, 0.08]) translate([-mx_block_w / 2, -mx_block_h / 2, 0]) cube([mx_block_w, mx_block_h, mx_block_z]);
        // circuit board, chip side up, with the row of input pins at the top
        color(pcb_col) translate([-mx_block_w / 2, -mx_block_h / 2, mx_block_z]) cube([mx_block_w, mx_block_h + mx_tail, 1.6]);
        color(dark_col) translate([-10, mx_block_h / 2 + 4, mx_block_z - 4]) cube([20, 8, 4]);
        color(metal_col) translate([-6.4, mx_block_h / 2 + mx_tail, mx_block_z + 1.6]) cube([12.8, 6, 0.7]);
    }
}
module m_screen() {
    translate([0, 0, head_z]) on_front_wall(yf_h, face_z) {
        color([0.03, 0.03, 0.05]) translate([0, scr_glass_offset, plate_t]) cylinder(d = scr_glass_d, h = scr_glass_h, $fn = 72);
        color([0.1, 0.2, 0.5]) translate([0, 0, plate_t + scr_glass_h]) linear_extrude(scr_pcb_t) rrect(scr_pcb_w, scr_pcb_h, scr_pcb_r);
    }
}
// the screen's pin row with a plug on it, pointing straight back
module m_screen_plug() {
    translate([0, 0, head_z]) on_front_wall(yf_h, face_z)
        color(dark_col) translate([-10.2, -scr_pcb_h / 2 + 1, plate_t + scr_glass_h + scr_pcb_t]) cube([20.4, 2.6, scr_plug]);
}
module m_speaker() {
    translate([0, 0, head_z]) on_front_wall(yf_h, face_z)
        color(metal_col) translate([0, 0, scr_depth + 3.6 + 0.02]) cylinder(d = spk_d, h = spk_h - 0.35, $fn = 72);
}
module m_mic() {
    on_front_wall(yf_b, mic_z) translate([-mic_x, 0, 0]) {
        color(metal_col) translate([0, 0, 0.1]) cylinder(d = 4, h = mic_can_h - 0.1);
        color([0.4, 0.2, 0.5]) translate([0, 0, mic_can_h]) cylinder(d = mic_d, h = mic_board_t);
    }
}
module m_presence() {
    on_front_wall(yf_b, pres_z) translate([-pres_x, 0, pres_gap]) color(pcb_col) linear_extrude(pres_t) square([pres_w, pres_h], center = true);
}
module m_knob() {
    translate([knob_x, knob_y, 0]) {
        color(metal_col) translate([0, 0, -wall - 6.5]) linear_extrude(6.5) square(12, center = true);
        color(metal_col) translate([0, 0, -wall]) cylinder(d = knob_bushing_d, h = wall + 5);
        color(pcb_col) translate([-26.5 + 9.5, -9.5, -wall - 6.5 - 1.6]) cube([26.5, 19, 1.6]);
        color(dark_col) translate([0, 0, 6]) cylinder(d = 15, h = 12);
    }
}
module m_inlet() {
    translate([0, base_y1, -base_h / 2]) rotate([90, 0, 0]) {
        color(metal_col) translate([0, 0, -2]) cylinder(d = inlet_d - 0.2, h = wall + 3.5);
        color(dark_col) translate([0, 0, wall + 1.3]) cylinder(d = 10.5, h = 16);
        color(metal_col) translate([0, 0, -2]) cylinder(d = 11, h = 2, $fn = 6);
    }
}

smile = ["01100110", "01100110", "00000000", "10000001", "01000010", "00111100", "00000000", "00000000"];
module m_lights() {
    translate([0, 0, head_z]) on_front_wall(yf_h, face_z) color([0.55, 0.9, 1.0])
        for (s = [-1, 1]) translate([s * 7.5, scr_glass_offset + 1, plate_t - 0.08]) scale([0.62, 1, 1]) cylinder(d = 11, h = 0.06, $fn = 48);
    on_front_wall(yf_b, mx_z) for (r = [0 : 7], c = [0 : 7])
        color(smile[r][c] == "1" ? [1, 0.15, 0.1] : [0.22, 0.22, 0.24])
            translate([(c - 3.5) * mx_block_w / 8, (3.5 - r) * mx_block_h / 8, mx_lip_t + mx_diff_t - 0.08]) cylinder(d = 2.9, h = 0.06, $fn = 20);
}

// ---------------------------------------------------------------------------------------------
// Every item, by name. Printed parts first, then holders from ../mounts, then the stand-ins.
// ---------------------------------------------------------------------------------------------
printed = ["body_front", "body_back", "head_front", "head_back", "face_plate", "chest_plate", "neck_front",
           "neck_back", "arm_l", "arm_r", "ring_l", "ring_r", "base",
           "chest_clamp_0", "chest_clamp_1", "chest_clamp_2", "face_clamp_0", "face_clamp_1", "face_clamp_2",
           "screen_clamp", "speaker_cap", "matrix_strap", "mic_lid", "cap_l", "cap_r"];
bought = ["board", "servo_l", "servo_r", "horn_l", "horn_r", "matrix", "screen", "screen_plug", "speaker", "mic",
          "presence", "knob", "inlet"];
zones = ["board_wires", "antenna_zone", "usb_plug"];
// only for the pictures: the eyes on the screen and a smile on the matrix
deco = ["lights"];

module item(n) {
    if (n == "body_front") color(shell_col) front_up(body_front) stl("body_front");
    if (n == "body_back") color(shell_col) back_up(body_back) stl("body_back");
    if (n == "head_front") color(shell_col) translate([0, 0, head_z]) front_up(head_front) stl("head_front");
    if (n == "head_back") color(shell_col) translate([0, 0, head_z]) back_up(head_back) stl("head_back");
    if (n == "face_plate") color(dark_col) translate([0, 0, head_z]) on_front_wall(yf_h, face_z) stl("face_plate");
    if (n == "chest_plate") color(dark_col) on_front_wall(yf_b, mx_z) stl("chest_plate");
    if (n == "neck_front") color(dark_col) multmatrix([[1, 0, 0, 0], [0, 0, -1, 0], [0, 1, 0, body_h], [0, 0, 0, 1]]) stl("neck_front");
    if (n == "neck_back") color(dark_col) multmatrix([[-1, 0, 0, 0], [0, 0, 1, 0], [0, 1, 0, body_h], [0, 0, 0, 1]]) stl("neck_back");
    if (n == "arm_r") color(shell_col) arm_place(-1) stl("arm");
    if (n == "arm_l") color(shell_col) arm_place(1) stl("arm");
    if (n == "ring_r") color(dark_col) ring_place(-1) stl("shoulder_ring");
    if (n == "ring_l") color(dark_col) ring_place(1) stl("shoulder_ring");
    if (n == "base") color(shell_col) rotate([180, 0, 0]) stl("base");
    for (i = [0 : 2]) if (n == str("chest_clamp_", i)) color(dark_col) clamp_place(chest_clamps()[i], yf_b) stl("toe_clamp");
    for (i = [0 : 2]) if (n == str("face_clamp_", i)) color(dark_col) translate([0, 0, head_z]) clamp_place(face_clamps()[i], yf_h) stl("toe_clamp");
    if (n == "screen_clamp") color([0.45, 0.47, 0.5]) translate([0, 0, head_z]) on_front_wall(yf_h, face_z) translate([0, 0, scr_depth + 3.6]) flip() stl("holder-screen_speaker_stack-clamp");
    if (n == "speaker_cap") color([0.45, 0.47, 0.5]) translate([0, 0, head_z]) on_front_wall(yf_h, face_z) translate([0, 0, scr_depth + 3.6 + 1.6 + spk_h - 0.3]) flip() stl("holder-screen_speaker_stack-speaker_cap");
    if (n == "matrix_strap") color([0.45, 0.47, 0.5]) on_front_wall(yf_b, mx_z) translate([0, 0, mx_post_h]) stl("holder-matrix_frame-strap");
    if (n == "mic_lid") color([0.45, 0.47, 0.5]) on_front_wall(yf_b, mic_z) translate([-mic_x, 0, mic_seat_h]) stl("holder-mic_holder-lid");
    if (n == "cap_l") color(dark_col) arm_place(1) translate([0, 0, arm_t + 1]) flip() stl("arm_cap");
    if (n == "cap_r") color(dark_col) arm_place(-1) translate([0, 0, arm_t + 1]) flip() stl("arm_cap");
    if (n == "lights") m_lights();
    if (n == "board") m_board();
    if (n == "servo_r") m_servo(-1);
    if (n == "servo_l") m_servo(1);
    if (n == "horn_r") m_horn(-1);
    if (n == "horn_l") m_horn(1);
    if (n == "matrix") m_matrix();
    if (n == "screen") m_screen();
    if (n == "screen_plug") m_screen_plug();
    if (n == "speaker") m_speaker();
    if (n == "mic") m_mic();
    if (n == "presence" && presence) m_presence();
    if (n == "knob" && knob) m_knob();
    if (n == "inlet" && inlet == "barrel") m_inlet();
    if (n == "board_wires") m_board_wires();
    if (n == "antenna_zone") m_antenna_zone();
    if (n == "usb_plug") m_usb_plug();
}

function has(list, n) = len([for (x = list) if (x == n) 1]) > 0;
module items(list, hide = []) { for (n = list) if (!has(hide, n)) item(n); }

// which way an item moves in the exploded view
function away(n) =
    has(["body_back", "board", "neck_back"], n) ? [0, 85, 0] :
    n == "head_back" ? [0, 70, 40] :
    has(["head_front"], n) ? [0, -45, 40] :
    has(["face_plate", "screen"], n) ? [0, 5, 40] :
    has(["face_clamp_0", "face_clamp_1", "face_clamp_2", "screen_clamp"], n) ? [0, 28, 40] :
    has(["speaker", "screen_plug"], n) ? [0, 42, 40] :
    n == "speaker_cap" ? [0, 54, 40] :
    n == "body_front" ? [0, -55, 0] :
    has(["chest_plate", "matrix", "mic", "presence"], n) ? [0, -15, 0] :
    has(["chest_clamp_0", "chest_clamp_1", "chest_clamp_2", "matrix_strap", "mic_lid"], n) ? [0, 12, 0] :
    has(["neck_front"], n) ? [0, 0, 20] :
    has(["servo_r", "servo_l"], n) ? [0, 30, 0] :
    n == "ring_l" ? [22, 0, 0] : n == "ring_r" ? [-22, 0, 0] :
    has(["arm_l", "horn_l"], n) ? [48, 0, 0] : has(["arm_r", "horn_r"], n) ? [-48, 0, 0] :
    n == "cap_l" ? [62, 0, 0] : n == "cap_r" ? [-62, 0, 0] :
    has(["base", "knob", "inlet"], n) ? [0, 0, -45] : [0, 0, 0];

back_side = ["body_back", "head_back", "neck_back", "board"];

if (only != "") item(only);
else if (view == "whole") { items(printed); if (show_parts) { items(bought); items(deco); } }
else if (view == "open") { items(printed, concat(back_side, ["arm_l", "ring_l", "cap_l"])); if (show_parts) items(bought, ["board", "horn_l"]); }
else if (view == "exploded") for (n = concat(printed, show_parts ? bought : [])) translate(away(n)) item(n);
else if (view == "cut") difference() {          // sliced on the seam, looking at the front half from behind
    union() { items(printed); if (show_parts) items(bought); }
    translate([-150, 0.01, -100]) cube([300, 200, 400]);
}
else if (view == "cut_side") difference() {     // sliced through the middle, looking from the robot's left
    union() { items(printed); if (show_parts) items(bought); items(["board_wires", "antenna_zone"]); }
    translate([0.01, -150, -100]) cube([200, 300, 400]);
}
// ---- assembly steps -------------------------------------------------------------------------
else if (view == "step1") {        // chest: plate, matrix, strap, clamps, microphone, presence sensor
    items(["body_front", "chest_plate", "chest_clamp_0", "chest_clamp_1", "chest_clamp_2", "matrix", "matrix_strap", "mic", "mic_lid", "presence"]);
}
else if (view == "step2") {        // servos and the front half of the neck
    items(["body_front", "chest_plate", "chest_clamp_0", "chest_clamp_1", "chest_clamp_2", "matrix", "matrix_strap", "mic", "mic_lid", "presence", "servo_l", "servo_r", "neck_front"]);
}
else if (view == "step3") {        // head: face plate with screen, clamp, speaker, cap
    translate([0, 0, -head_z]) items(["head_front", "face_plate", "face_clamp_0", "face_clamp_1", "face_clamp_2", "screen", "screen_clamp", "speaker", "speaker_cap", "screen_plug"]);
}
else if (view == "step4") {        // head onto the neck
    items(["body_front", "chest_plate", "matrix", "matrix_strap", "mic", "mic_lid", "presence", "servo_l", "servo_r", "neck_front",
           "head_front", "face_plate", "face_clamp_0", "face_clamp_1", "face_clamp_2", "screen", "screen_clamp", "speaker", "speaker_cap", "screen_plug",
           "chest_clamp_0", "chest_clamp_1", "chest_clamp_2"]);
}
else if (view == "step5") {        // board on the back half
    items(["body_back", "board", "board_wires"]);
}
else if (view == "step6") {        // closing: back halves and the back of the neck
    items(printed, ["arm_l", "arm_r", "ring_l", "ring_r", "base", "cap_l", "cap_r"]);
    items(["servo_l", "servo_r"]);
}
else if (view == "step7") {        // base
    items(["base", "knob", "inlet"]);
}
else if (view == "step8") {        // rings and arms
    items(printed); items(bought); items(deco);
}
