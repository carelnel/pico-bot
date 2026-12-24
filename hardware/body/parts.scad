// Shapes of every printed part of the pico-bot body. body.scad picks one to export, assembly.scad
// puts them together. Sizes live in sizes.scad. Licence: CERN-OHL-P v2.
include <sizes.scad>

$fn = 56;

// =============================================================================================
// Numbers worked out from sizes.scad. Robot coordinates: x to the robot's left (your right when
// you face it), y to the back, z up. x = 0 is the middle, y = 0 the seam between the front and
// back halves, z = 0 the underside of the body.
// =============================================================================================
grip = use_inserts ? insert_d : 2.8;      // hole an M3 screw bites into
xi_b = body_w / 2 - wall;                 // inside of the body's side walls
yf_b = -body_front + wall;                // inside of the chest wall
yb_b = body_back - wall;                  // inside of the body's back wall
head_z = body_h + neck_gap;               // underside of the head
xi_h = head_w / 2 - wall;
yf_h = -head_front + wall;
face_z = head_h / 2;                      // middle of the face, above the underside of the head
plate_t = 1.6;                            // thickness of the two dark plates
clamp_post_h = 6;                         // posts the toe clamps screw onto
lip_t = 1.2;                              // tongue that lines the two halves up
lip_h = 2.2;

// screen stack, as in mounts/screen_speaker_stack.scad
scr_wall = 2.0;
scr_in_w = scr_pcb_w + 2 * tol;
scr_in_h = scr_pcb_h + 2 * tol;
scr_out_w = scr_in_w + 2 * scr_wall;
scr_out_h = scr_in_h + 2 * scr_wall;
scr_depth = plate_t + scr_glass_h + scr_pcb_t;
scr_sx = scr_out_w / 2 + 3.2;
scr_sy = scr_out_h / 2 - 6;

// matrix frame, as in mounts/matrix_frame.scad
mx_wall = 1.6;
mx_lip = 1.0;
mx_lip_t = 0.8;
mx_diff_t = 0.6;
mx_iw = mx_block_w + 2 * tol;
mx_ih = mx_block_h + 2 * tol;
mx_ow = mx_iw + 2 * mx_wall;
mx_oh = mx_ih + 2 * mx_wall;
mx_sleeve = mx_lip_t + mx_diff_t + mx_block_z - 0.5;
mx_post_x = mx_ow / 2 + 4.2;
mx_post_h = mx_lip_t + mx_diff_t + mx_module_z;

// microphone seat, as in mounts/mic_holder.scad (the lid from there closes it)
mic_tol = 0.25;
mic_wall = 1.6;
mic_in = mic_d + 2 * mic_tol;
mic_lug_x = mic_in / 2 + mic_wall + 4;
mic_seat_h = mic_can_h + mic_board_t;

// servo pockets
srv_hi = srv_shaft_end;                    // case above the shaft
srv_lo = srv_len - srv_shaft_end;          // case below the shaft
srv_ear = (srv_ear_len - srv_len) / 2;     // how far one ear sticks out
srv_x_top = xi_b - 0.2;                    // top of the case, against the side wall
srv_x_ear = srv_x_top - srv_above_ears;    // top face of the ears
srv_boss_out = srv_boss_h - wall - 0.2;    // how far the round boss stands out of the wall
arm_gap = srv_boss_out + 0.4 + horn_hub_below;   // from the side wall to the flat inside of the arm
ring_t = arm_gap - 0.6;

// joints between the halves
joint_x = body_w / 2 - 10;
joint_z = body_h - 7;
hjoint_x = head_w / 2 - 12;
hjoint_z = head_h / 2 - 12;                // above and below the middle of the head
well_floor = 4;                            // plastic under the screw head, at the seam

// body to base
foot_x = 30;
foot_y = 4.5;
foot_h = 5;
cable_slot_w = 26;
cable_slot_d = 7;

// board
brd_cx = brd_x;
brd_cz = brd_z + brd_h / 2;
brd_y = yb_b - brd_post_h;                 // back face of the board
usb_y = brd_y - 1.6 - brd_socket_h - 1.6 - 1.6;   // middle of the USB-C socket

// base
base_y0 = -body_front - (base_d - body_front - body_back - base_behind);  // front edge
base_y1 = body_back + base_behind;                                       // back edge
base_cy = (base_y0 + base_y1) / 2;
knob_x = base_w / 2 - 33;
knob_y = base_y0 + 14;

// neck
neck_wall = 2.5;
neck_fl_t = 2.5;

// =============================================================================================
// Helpers
// =============================================================================================
module rrect(w, h, r) {
    rr = min(r, w / 2 - 0.01, h / 2 - 0.01);
    offset(rr) offset(-rr) square([w, h], center = true);
}

// A flat drawing in x and z, pushed along y from y0 to y1.
module ext_y(y0, y1) {
    translate([0, max(y0, y1), 0]) rotate([90, 0, 0]) linear_extrude(abs(y1 - y0)) children();
}

// Solid with a flat face at y = yf and a soft edge around it, running to y = ys. The edge is a
// 45 degree arc: printed face down it never overhangs more than 45 degrees.
module pillow(yf, ys, bev, n = 4) {
    s = ys > yf ? 1 : -1;
    for (i = [0 : n - 1]) {
        a0 = 45 * (1 - i / n);
        a1 = 45 * (1 - (i + 1) / n);
        hull() {
            ext_y(yf + s * bev * (sin(45) - sin(a0)), yf + s * (bev * (sin(45) - sin(a0)) + 0.02)) offset(delta = -bev * (1 - cos(a0))) children();
            ext_y(yf + s * bev * (sin(45) - sin(a1)), yf + s * (bev * (sin(45) - sin(a1)) + 0.02)) offset(delta = -bev * (1 - cos(a1))) children();
        }
    }
    ext_y(yf + s * bev * sin(45), ys) children();
}

// One half of a hollow shell. sy = -1 front half, +1 back half.
module shell_half(sy, depth, bev) {
    difference() {
        pillow(sy * depth, 0, bev) children();
        pillow(sy * (depth - wall), -sy * 1, max(bev - wall, 1)) offset(delta = -wall) children();
    }
}

// Band of plastic just inside a shell's wall, from thickness a to b measured from the outside.
module band(a, b) {
    difference() {
        offset(delta = -a) children();
        offset(delta = -b) children();
    }
}

// Round post along y, from the wall at y0 towards y1.
module post_y(x, z, y0, y1, d) {
    translate([x, 0, z]) ext_y(y0, y1) circle(d = d);
}

// Lying a finished part down for printing, and standing it back up.
module front_to_bed(depth) { multmatrix([[-1, 0, 0, 0], [0, 0, 1, 0], [0, 1, 0, depth], [0, 0, 0, 1]]) children(); }
module back_to_bed(depth) { multmatrix([[1, 0, 0, 0], [0, 0, 1, 0], [0, -1, 0, depth], [0, 0, 0, 1]]) children(); }
// A part drawn face down (face on z = 0) moved against the inside of a front wall at y = yf, middle at height zc.
module on_front_wall(yf, zc) { multmatrix([[-1, 0, 0, 0], [0, 0, 1, yf], [0, 1, 0, zc], [0, 0, 0, 1]]) children(); }

module body_2d() { translate([0, body_h / 2]) rrect(body_w, body_h, body_r); }
module head_2d() { translate([0, head_h / 2]) rrect(head_w, head_h, head_r); }

// =============================================================================================
// Servo pockets in the body's side walls. The servo lies with its shaft pointing out sideways,
// its long side upright, the shaft on the seam. Each half holds half of it: the round boss sits
// in a hole in the wall and the two ears sit in slots, so nothing has to be screwed.
// =============================================================================================
module srv_block(sy, z0, z1) {
    bx = srv_x_ear - srv_ear_t - tol - 2.4;
    yb = srv_w / 2 + tol + 1.8;
    dx = xi_b - bx;
    translate([bx, sy < 0 ? -yb : 0, z0]) cube([dx + 0.5, yb, z1 - z0]);
    // ramp underneath, so the block prints without support
    hull() {
        translate([bx, sy < 0 ? -yb : yb - 0.02, z0]) cube([dx + 0.5, 0.02, z1 - z0]);
        translate([xi_b, sy < 0 ? -yb - dx : yb + dx, z0]) cube([0.5, 0.02, z1 - z0]);
    }
}

module srv_add(sy) {
    for (sx = [-1, 1]) mirror([sx < 0 ? 1 : 0, 0, 0]) {
        srv_block(sy, shoulder_z + srv_hi, shoulder_z + srv_hi + srv_ear + 1.2 + 2.2);
        srv_block(sy, shoulder_z - srv_lo - srv_ear - 1.2 - 2.2, shoulder_z - srv_lo);
    }
}

module srv_cut() {
    yw = srv_w / 2 + tol;
    for (sx = [-1, 1]) mirror([sx < 0 ? 1 : 0, 0, 0]) {
        // the case
        translate([srv_x_top - 30, -yw, shoulder_z - srv_lo - tol]) cube([30 + 0.2, 2 * yw, srv_len + 2 * tol]);
        // the two ears
        translate([srv_x_ear - srv_ear_t - tol, -yw, shoulder_z - srv_lo - srv_ear - 1.2]) cube([srv_ear_t + 2 * tol, 2 * yw, srv_ear_len + 2.4]);
        // the round boss and the small bump beside it, through the wall
        translate([xi_b - 1, 0, shoulder_z]) rotate([0, 90, 0]) {
            cylinder(d = srv_boss_d + 2 * tol, h = wall + 2);
            hull() for (dz = [0, 8.5]) translate([dz, 0, 0]) cylinder(d = 6.4, h = wall + 2);
        }
    }
}

// =============================================================================================
// Feet inside the body's floor: the base screws up into them.
// =============================================================================================
module foot_add(sy) {
    for (sx = [-1, 1]) {
        y1 = sy * (foot_y + 4.5);
        translate([sx * foot_x - 4.5, min(0, y1), wall - 0.5]) cube([9, abs(y1), foot_h + 0.5]);
        hull() {
            translate([sx * foot_x - 4.5, y1 - (sy < 0 ? 0 : 0.02), wall - 0.5]) cube([9, 0.02, foot_h + 0.5]);
            translate([sx * foot_x - 4.5, y1 + sy * foot_h, wall - 0.5]) cube([9, 0.02, 0.5]);
        }
    }
}

module foot_cut() {
    for (sx = [-1, 1], sy = [-1, 1]) translate([sx * foot_x, sy * foot_y, -1]) cylinder(d = grip, h = wall + foot_h, $fn = 24);
    // slot in the floor for the wires from the base
    translate([0, 0, -1]) linear_extrude(wall + 2) rrect(cable_slot_w, 2 * cable_slot_d, 3);
}

// =============================================================================================
// Neck: a hole through the body's roof and the head's floor, on the seam
// =============================================================================================
module neck_throat_2d(grow = 0) { rrect(neck_w - 2 * neck_wall + 2 * grow, neck_d - 2 * neck_wall + 2 * grow, 7.5 + grow); }

module neck_bore_2d() {
    hw = neck_w / 2 - 2 * neck_wall;
    hd = neck_d / 2 - 2 * neck_wall;
    c = 5;
    polygon([[-hw + c, -hd], [hw - c, -hd], [hw, -hd + c], [hw, hd - c], [hw - c, hd], [-hw + c, hd], [-hw, hd - c], [-hw, -hd + c]]);
}

module neck_solid() {
    z0 = body_h - wall - 0.25 - neck_fl_t;          // under the body's roof
    z3 = head_z + wall + 0.25 + neck_fl_t;          // above the head's floor
    difference() {
        union() {
            translate([0, 0, z0]) linear_extrude(neck_fl_t) rrect(neck_w, neck_d, 10);
            translate([0, 0, z0]) linear_extrude(z3 - z0) neck_throat_2d();
            translate([0, 0, body_h + 0.15]) linear_extrude(neck_gap - 0.3) rrect(neck_w, neck_d, 10);
            translate([0, 0, z3 - neck_fl_t]) linear_extrude(neck_fl_t) rrect(neck_w, neck_d, 10);
        }
        // the way through for the screen and speaker wires. Its corners are cut at 45 degrees so each half prints lying down.
        translate([0, 0, z0 - 1]) linear_extrude(z3 - z0 + 2) neck_bore_2d();
    }
}

module neck_half(sy) {
    intersection() {
        neck_solid();
        translate([-50, sy < 0 ? -50 : 0, 0]) cube([100, 50, 300]);
    }
}

// =============================================================================================
// Body, front half: chest opening, seats for the microphone and the presence sensor
// =============================================================================================
module presence_seat() {
    // same shape as mounts/presence_cradle.scad, grown out of the chest wall
    iw = pres_w + 0.5;
    ih = pres_h + 0.5;
    ht = pres_gap + pres_t + 1.2;
    difference() {
        linear_extrude(ht) rrect(iw + 3.2, ih + 3.2, 1.5);
        translate([0, 0, -1]) linear_extrude(ht + 2) rrect(iw - 2, ih - 2, 0.5);
        translate([0, 0, pres_gap]) linear_extrude(ht) rrect(iw, ih, 0.3);
        translate([-6.5, 0, pres_gap]) cube([13, ih, ht]);
    }
    for (s = [-1, 1]) translate([s * iw / 2, 0, pres_gap + pres_t + 0.3]) rotate([90, 0, 0])
        linear_extrude(5, center = true) polygon([[0, 0], [-s * 0.4, 0.45], [0, 0.9]]);
}

module mic_seat_2d(grow = 0) { circle(d = mic_in + 2 * grow); }

module mic_seat() {
    difference() {
        hull() {
            linear_extrude(mic_seat_h) mic_seat_2d(mic_wall);
            for (s = [-1, 1]) translate([s * mic_lug_x, 0, 0]) cylinder(d = 8, h = mic_seat_h);
        }
        // well for the metal can, pocket for the board, gap for the wires (upwards)
        translate([0, 0, -0.1]) cylinder(d = 6.5, h = mic_seat_h + 1);
        translate([0, 0, mic_can_h]) linear_extrude(mic_seat_h) mic_seat_2d();
        translate([-4.5, 0, mic_can_h]) cube([9, mic_in, mic_seat_h]);
    }
}

// where the three toe clamps of the chest plate screw on: [x, z, and the direction its nose points in]
// (the two upper ones stand either side of the matrix's circuit board, which reaches up between them)
function chest_clamps() = [[22, mx_z + chest_plate / 2 + 4, 0, -1], [-22, mx_z + chest_plate / 2 + 4, 0, -1], [0, mx_z - chest_plate / 2 - 4, 0, 1]];
// and the three of the face plate, in the head: [x, z above the underside of the head]
function face_clamps() = [[0, face_z + face_plate / 2 + 4, 0, -1], [face_plate / 2 + 4, face_z, -1, 0], [-face_plate / 2 - 4, face_z, 1, 0]];

module body_front() {
    difference() {
        union() {
            shell_half(-1, body_front, bevel) body_2d();
            intersection() {
                pillow(-body_front, 0, bevel) body_2d();
                union() {
                    for (sx = [-1, 1]) post_y(sx * joint_x, joint_z, yf_b - 1, 0, 7.5);
                    srv_add(-1);
                    foot_add(-1);
                    for (c = chest_clamps()) post_y(c[0], c[1], yf_b - 1, yf_b + clamp_post_h, 7);
                    on_front_wall(yf_b - 0.01, mic_z) translate([-mic_x, 0, 0]) mic_seat();
                    if (presence) on_front_wall(yf_b - 0.01, pres_z) translate([-pres_x, 0, 0]) presence_seat();
                }
            }
            // tongue that slips inside the back half
            intersection() {
                ext_y(-0.5, lip_h) band(wall - lip_t, wall) body_2d();
                union() {
                    for (sx = [-1, 1]) translate([sx * (body_w / 2 - 5) - 5, -1, body_r + 3]) cube([10, lip_h + 2, shoulder_z - srv_lo - srv_ear - 8 - body_r - 3]);
                    for (sx = [-1, 1]) translate([sx * 26 - 5, -1, body_h - 6]) cube([10, lip_h + 2, 7]);
                }
            }
        }
        // chest opening, wider towards the outside
        translate([0, 0, mx_z]) {
            ext_y(-body_front - 1, yf_b + 1) rrect(chest_open, chest_open, 7);
            hull() {
                ext_y(-body_front - 0.01, -body_front) rrect(chest_open + 2.8, chest_open + 2.8, 8.4);
                ext_y(-body_front + 1.39, -body_front + 1.4) rrect(chest_open, chest_open, 7);
            }
        }
        for (c = chest_clamps()) post_y(c[0], c[1], -body_front + 0.8, 0, grip);
        // microphone: sound hole through the chest, two screw holes for the lid
        post_y(mic_x, mic_z, -body_front - 1, yf_b + 1, 2.0, $fn = 20);
        for (s = [-1, 1]) post_y(mic_x + s * mic_lug_x, mic_z, -body_front + 0.8, 0, grip);
        for (sx = [-1, 1]) post_y(sx * joint_x, joint_z, -14, 1, grip);
        srv_cut();
        foot_cut();
        translate([0, 0, body_h - wall - 1]) linear_extrude(wall + 2) neck_throat_2d(tol / 2 + 0.1);
    }
}

// =============================================================================================
// Body, back half: carries the board. USB-C opening on the robot's right side.
// =============================================================================================
function brd_holes() = [for (sx = [-1, 1], sz = [-1, 1]) [brd_cx + sx * (brd_w / 2 - brd_hole_inset), brd_cz + sz * (brd_h / 2 - brd_hole_inset)]];

module body_back() {
    difference() {
        union() {
            shell_half(1, body_back, bevel) body_2d();
            intersection() {
                pillow(body_back, 0, bevel) body_2d();
                union() {
                    for (sx = [-1, 1]) post_y(sx * joint_x, joint_z, 0, yb_b + 1, 8.4);
                    srv_add(1);
                    foot_add(1);
                    for (h = brd_holes()) post_y(h[0], h[1], brd_y, yb_b + 1, 7);
                }
            }
        }
        // room for the front half's tongue
        intersection() {
            ext_y(-0.5, lip_h + 0.4) band(wall - lip_t - 0.25, wall + 0.5) body_2d();
            union() {
                for (sx = [-1, 1]) translate([sx * (body_w / 2 - 5) - 5, -1, body_r + 2]) cube([10, lip_h + 2, shoulder_z - srv_lo - srv_ear - 8 - body_r - 1]);
                for (sx = [-1, 1]) translate([sx * 26 - 6, -1, body_h - 6]) cube([12, lip_h + 2, 7]);
            }
        }
        for (h = brd_holes()) post_y(h[0], h[1], brd_y - 1, yb_b + 1.4, grip);
        // screws that hold the halves together: head sunk deep into the back
        for (sx = [-1, 1]) {
            post_y(sx * joint_x, joint_z, -1, body_back + 1, 3.4);
            post_y(sx * joint_x, joint_z, well_floor, body_back + 1, 6.4);
        }
        // USB-C plug
        translate([-body_w / 2 - 1, usb_y, brd_cz]) rotate([0, 90, 0]) linear_extrude(wall + 3) rrect(usb_w, usb_h, 2.5);
        // six slots in the back, above the board
        for (i = [-2.5 : 2.5]) translate([i * 6, 0, brd_z + brd_h + 14]) ext_y(yb_b - 1, body_back + 1) rrect(2.6, 14, 1.3);
        srv_cut();
        foot_cut();
        translate([0, 0, body_h - wall - 1]) linear_extrude(wall + 2) neck_throat_2d(tol / 2 + 0.1);
    }
}

// =============================================================================================
// Head. Drawn with z = 0 at its own underside; the assembly lifts it onto the neck.
// =============================================================================================
module head_tongue_zones(grow = 0) {
    for (sx = [-1, 1]) translate([sx * (head_w / 2 - 5) - 5 - grow, -1, head_r + 4 - grow]) cube([10 + 2 * grow, lip_h + 2, head_h - 2 * head_r - 8 + 2 * grow]);
    translate([-20 - grow, -1, head_h - 6]) cube([40 + 2 * grow, lip_h + 2, 7]);
}

module head_front() {
    difference() {
        union() {
            shell_half(-1, head_front, bevel) head_2d();
            intersection() {
                pillow(-head_front, 0, bevel) head_2d();
                union() {
                    for (sx = [-1, 1], sz = [-1, 1]) post_y(sx * hjoint_x, face_z + sz * hjoint_z, yf_h - 1, 0, 7.5);
                    for (c = face_clamps()) post_y(c[0], c[1], yf_h - 1, yf_h + clamp_post_h, 7);
                    // two stops under the face plate
                    for (sx = [-1, 1]) translate([sx * 24 - 4, yf_h - 1, face_z - face_plate / 2 - 0.3 - 1.6]) cube([8, 3.2, 1.6]);
                }
            }
            intersection() {
                ext_y(-0.5, lip_h) band(wall - lip_t, wall) head_2d();
                head_tongue_zones();
            }
        }
        // round opening for the face, wider towards the outside
        translate([0, 0, face_z]) {
            ext_y(-head_front - 1, yf_h + 1) circle(d = face_open_d, $fn = 96);
            hull() {
                ext_y(-head_front - 0.01, -head_front) circle(d = face_open_d + 3.2, $fn = 96);
                ext_y(-head_front + 1.59, -head_front + 1.6) circle(d = face_open_d, $fn = 96);
            }
        }
        for (c = face_clamps()) post_y(c[0], c[1], -head_front + 0.8, 0, grip);
        for (sx = [-1, 1], sz = [-1, 1]) post_y(sx * hjoint_x, face_z + sz * hjoint_z, -12, 1, grip);
        translate([0, 0, -1]) linear_extrude(wall + 2) neck_throat_2d(tol / 2 + 0.1);
    }
}

module head_back() {
    difference() {
        union() {
            shell_half(1, head_back, bevel) head_2d();
            intersection() {
                pillow(head_back, 0, bevel) head_2d();
                for (sx = [-1, 1], sz = [-1, 1]) post_y(sx * hjoint_x, face_z + sz * hjoint_z, 0, head_back - wall + 1, 8.4);
            }
        }
        intersection() {
            ext_y(-0.5, lip_h + 0.4) band(wall - lip_t - 0.25, wall + 0.5) head_2d();
            head_tongue_zones(1);
        }
        for (sx = [-1, 1], sz = [-1, 1]) {
            post_y(sx * hjoint_x, face_z + sz * hjoint_z, -1, head_back + 1, 3.4);
            post_y(sx * hjoint_x, face_z + sz * hjoint_z, well_floor, head_back + 1, 6.4);
        }
        // five slots behind the speaker
        for (i = [-2 : 2]) translate([i * 6, 0, face_z]) ext_y(head_back - wall - 1, head_back + 1) rrect(2.6, 20, 1.3);
        translate([0, 0, -1]) linear_extrude(wall + 2) neck_throat_2d(tol / 2 + 0.1);
    }
}

// =============================================================================================
// The two dark plates. Both are drawn face down, as they print.
// =============================================================================================
// Face plate: sits behind the round opening of the head and carries the screen. It is the "bezel" of
// mounts/screen_speaker_stack.scad on a bigger plate: that file's clamp and speaker cap screw onto it.
module scr_screw_spots() { for (a = [-1, 1], b = [-1, 1]) translate([a * scr_sx, b * scr_sy, 0]) children(); }

module face_plate() {
    difference() {
        union() {
            linear_extrude(plate_t) rrect(face_plate, face_plate, 14);
            linear_extrude(scr_depth) rrect(scr_out_w, scr_out_h, scr_pcb_r + scr_wall);
            hull() scr_screw_spots() cylinder(d = 8.4, h = scr_depth);
        }
        translate([0, scr_glass_offset, -1]) cylinder(d = scr_window_d, h = scr_depth + 2, $fn = 96);
        translate([0, scr_glass_offset, plate_t]) cylinder(d = scr_glass_d + 2 * tol, h = scr_depth, $fn = 96);
        translate([0, 0, plate_t + scr_glass_h]) linear_extrude(scr_depth) rrect(scr_in_w, scr_in_h, scr_pcb_r);
        translate([-scr_cable_w / 2, -scr_out_h, plate_t + scr_glass_h]) cube([scr_cable_w, scr_out_h, scr_depth]);
        scr_screw_spots() translate([0, 0, 0.6]) cylinder(d = grip, h = scr_depth);
    }
}

// Chest plate: sits behind the square opening of the chest and grips the LED block. It is the "frame" of
// mounts/matrix_frame.scad on a bigger plate: that file's strap and diffuser fit it.
module chest_plate() {
    difference() {
        union() {
            linear_extrude(plate_t) rrect(chest_plate, chest_plate, 9);
            linear_extrude(mx_sleeve) rrect(mx_ow, mx_oh, 1);
        }
        translate([0, 0, -1]) linear_extrude(mx_sleeve + 2) rrect(mx_iw - 2 * mx_lip, mx_ih - 2 * mx_lip, 0.5);
        translate([0, 0, mx_lip_t]) linear_extrude(mx_sleeve + 1) rrect(mx_iw, mx_ih, 0.3);
    }
    for (s = [-1, 1]) translate([s * mx_post_x, 0, 0]) difference() {
        cylinder(d = 8, h = mx_post_h);
        translate([0, 0, mx_post_h - 10]) cylinder(d = grip, h = 11);
    }
}

// Toe clamp: holds a plate against the shell. One end sits on a post, the nose presses on the plate.
// Print it upside down (as drawn), six of them.
module toe_clamp() {
    difference() {
        union() {
            translate([-4, -4, 0]) cube([12.5, 8, 2]);
            translate([4.5, -4, 0]) cube([4, 8, 2 + clamp_post_h - plate_t + 0.2]);
        }
        translate([0, 0, -1]) cylinder(d = 3.4, h = 4, $fn = 24);
    }
}

// =============================================================================================
// Arm, shoulder ring and the little cap over the horn screw. Drawn as they print.
// Arm: flat inside face on the bed, shoulder at the origin, hand towards -y.
// =============================================================================================
module arm() {
    difference() {
        intersection() {
            hull() {
                scale([1, 1, arm_t / (arm_w / 2)]) sphere(d = arm_w, $fn = 72);
                translate([0, -arm_len, 0]) scale([1, 1, arm_t / (arm_w / 2 - 1)]) sphere(d = arm_w - 2, $fn = 72);
            }
            translate([-50, -150, 0]) cube([100, 200, 50]);
        }
        // pocket for the servo horn, pointing down the arm
        translate([0, 0, -0.01]) linear_extrude(horn_t + 0.25) hull() {
            circle(d = max(horn_hub_d, horn_w_hub) + 0.4);
            translate([0, -(horn_len - horn_w_tip / 2), 0]) circle(d = horn_w_tip + 0.4);
        }
        // the horn's screw goes in from the outside
        cylinder(d = 5.2, h = arm_t + 1, $fn = 32);
    }
}

// Dark ring between body and arm. Its wide end slips over the servo's round boss.
module shoulder_ring() {
    difference() {
        cylinder(d = 26, h = ring_t, $fn = 72);
        translate([0, 0, -1]) cylinder(d = horn_hub_d + 1.6, h = ring_t + 2, $fn = 40);
        translate([0, 0, ring_t - srv_boss_out - 0.3]) {
            cylinder(d = srv_boss_d + 2 * tol, h = ring_t);
            hull() for (dy = [0, -8.5]) translate([0, dy, 0]) cylinder(d = 6.4, h = ring_t);
        }
    }
}

module arm_cap() {
    cylinder(d = 8, h = 1, $fn = 40);
    cylinder(d1 = 5.35, d2 = 5.0, h = 5, $fn = 32);   // tapered: pushes tight into the 5.2 mm hole
}

// =============================================================================================
// Base. Hollow and open underneath: the power socket, the knob and the four screws into the body
// are reached from below. Drawn the right way up; it prints upside down.
// =============================================================================================
module base_2d() { translate([0, base_cy]) rrect(base_w, base_d, base_r); }

module base() {
    difference() {
        union() {
            // the same soft-edged shell as the body, with its face turned up
            translate([0, 0, -base_h]) rotate([90, 0, 0]) shell_half(1, base_h, bevel) mirror([0, 1]) base_2d();
            intersection() {
                translate([0, 0, -base_h]) rotate([90, 0, 0]) pillow(base_h, 0, bevel) mirror([0, 1]) base_2d();
                union() {
                    // four pads for stick-on rubber feet
                    for (sx = [-1, 1], y = [base_y0 + 16, base_y1 - 16]) translate([sx * (base_w / 2 - 16), y, -base_h]) cylinder(d = 14, h = base_h);
                    // thicker roof around the screws into the body
                    for (sx = [-1, 1]) translate([sx * foot_x, 0, -wall - 1.6]) linear_extrude(wall) rrect(12, 2 * foot_y + 12, 4);
                }
            }
        }
        for (sx = [-1, 1], sy = [-1, 1]) translate([sx * foot_x, sy * foot_y, -wall - 3]) cylinder(d = 3.4, h = wall + 4, $fn = 24);
        translate([0, 0, -wall - 1]) linear_extrude(wall + 2) rrect(cable_slot_w + 4, 2 * cable_slot_d + 4, 4);
        if (inlet == "barrel") translate([0, base_y1 - wall - 2, -base_h / 2]) rotate([-90, 0, 0]) cylinder(d = inlet_d, h = wall + 4);
        if (knob) translate([knob_x, knob_y, -wall - 1]) {
            cylinder(d = knob_bushing_d + 0.4, h = wall + 2);
            if (knob_tab_offset > 0) translate([-knob_tab_offset - 0.7, -1.2, 0]) cube([1.4, 2.4, wall + 2]);
        }
    }
}

// =============================================================================================
// Fit test: one small print with the openings that depend on your parts, to try before the big prints.
// From left to right: servo boss hole and ear slot, face plate window and glass pocket, LED block sleeve.
// =============================================================================================
module fit_test() {
    // a slice of the body's side wall with half a servo pocket
    translate([-45, 0, 0]) rotate([0, -90, 0]) translate([-xi_b + 12, 0, -shoulder_z]) intersection() {
        difference() {
            union() {
                translate([xi_b, -srv_w / 2 - 3, shoulder_z - srv_lo - srv_ear - 4]) cube([wall, srv_w / 2 + 3, srv_ear_len + 8]);
                srv_add(-1);
            }
            srv_cut();
        }
        translate([xi_b - 12, -srv_w / 2 - 3, 0]) cube([20, srv_w / 2 + 3, 200]);
    }
    // screen pocket
    intersection() {
        face_plate();
        linear_extrude(20) rrect(scr_out_w + 2, scr_out_h + 2, 8);
    }
    // LED block sleeve
    translate([55, 0, 0]) intersection() {
        chest_plate();
        linear_extrude(mx_sleeve) rrect(mx_ow + 3, mx_oh + 3, 2);
    }
}

