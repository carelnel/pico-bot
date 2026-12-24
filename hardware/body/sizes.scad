// Every size of the pico-bot body in one place. The other files in this folder read it.
// Change a number here, then run ./build.sh (or open body.scad in OpenSCAD and press F6).
// Lines marked MEASURE are guesses about YOUR parts: check them with a caliper before printing.
// All sizes in millimetres. Nothing here has been printed yet. Licence: CERN-OHL-P v2.

// ---- Printer ----------------------------------------------------------------------------
// extra room around every bought part and between printed parts. 0.2 for a well tuned printer, 0.4 if parts come out tight
tol = 0.3;
// wall of every shell. 2.4 = six lines of a 0.4 mm nozzle
wall = 2.4;
// true = holes for M3 brass heat-set inserts, false = M3 screws cut their own thread
use_inserts = false;
insert_d = 4.0;

// ---- Body (chest) -----------------------------------------------------------------------
// The board is 88 mm wide and decides the width. Do not go below 100.
body_w = 100;
body_h = 102;
// depth in front of and behind the seam. The servos and the neck sit on the seam.
body_front = 30;
body_back = 30;
// corner radius seen from the front, and the soft edge around the front and back faces
body_r = 13;
bevel = 6;

// ---- Head -------------------------------------------------------------------------------
head_w = 100;
head_h = 92;
head_front = 23;
head_back = 23;
head_r = 24;
// width of the dark round opening for the face
face_open_d = 64;
// the dark plate behind that opening (it carries the screen)
face_plate = 70;

// ---- Neck (fixed, no servo) ------------------------------------------------------------
// gap between body and head
neck_gap = 8;
neck_w = 30;
neck_d = 26;

// ---- Base -------------------------------------------------------------------------------
base_w = 126;
base_d = 94;
base_h = 16;
base_r = 22;
// how far the base sticks out behind the body. The rest of the extra depth is in front, for the knob.
base_behind = 6;
// power socket in the back of the base: "barrel" = round panel socket, "none" = no hole (drill your own)
inlet = "barrel"; // [barrel, none]
// MEASURE: thread of your panel-mount 5.5 x 2.1 mm barrel socket (8 mm and 11 mm are common)
inlet_d = 8.2;
// hole for the KY-040 volume knob in the top of the base, front right
knob = true;

// ---- Round screen, GC9A01 1.28" (same names and defaults as mounts/screen_speaker_stack.scad) ----
// MEASURE all of these
scr_window_d = 33.0;
scr_glass_d = 36.0;
scr_glass_h = 1.8;
scr_pcb_w = 38.0;
scr_pcb_h = 45.0;
scr_pcb_r = 6.0;
scr_pcb_t = 1.6;
// how far the middle of the glass sits above the middle of its circuit board
scr_glass_offset = 0.0;
// gap for the pins or cable, at the bottom edge
scr_cable_w = 22;
// how far the pins and their plug stick out behind the screen's board (only used for the collision check)
scr_plug = 22;

// ---- Speaker (mounts/screen_speaker_stack.scad) ----
// MEASURE
spk_d = 28.0;
spk_h = 5.0;

// ---- 8x8 matrix (mounts/matrix_frame.scad) ----
// MEASURE
mx_block_w = 32.0;
mx_block_h = 32.0;
mx_block_z = 6.5;
// thickness of the whole module, from the face of the LED block to the tallest thing on its back
mx_module_z = 20.0;
// length of the circuit board beyond the LED block on the chip side (0 for the square module)
mx_tail = 18;
// height of the middle of the matrix above the bottom of the body
mx_z = 56;
// the opening in the chest, and the dark plate behind it
chest_open = 48;
chest_plate = 54;

// ---- Microphone, INMP441 (mounts/mic_holder.scad) ----
// MEASURE
mic_d = 14.2;
mic_board_t = 1.2;
mic_can_h = 1.2;
// where it sits in the chest (from the middle, and above the bottom of the body)
mic_x = 24;
mic_z = 14;

// ---- Presence sensor, RD-04 (mounts/presence_cradle.scad). Optional part. ----
presence = true;
pres_w = 15.0;
pres_h = 15.0;
pres_t = 1.0;
// gap between the sensor and the inside of the chest: Ai-Thinker asks for 3 to 5 mm
pres_gap = 4.0;
pres_x = -18;
pres_z = 13;

// ---- Arm servos, SG90 or MG90S ----
// MEASURE: body seen from the shaft end (long side, short side)
srv_len = 22.8;
srv_w = 12.4;
// full length across the two ears, and the thickness of an ear
srv_ear_len = 32.5;
srv_ear_t = 2.5;
// from the top of the ears up to the top of the case (not the round boss)
srv_above_ears = 4.3;
// from the underside of the ears down to the bottom of the servo
srv_below_ears = 16.0;
// round boss around the shaft: diameter and height above the case
srv_boss_d = 11.8;
srv_boss_h = 4.0;
// from the middle of the shaft to the nearer end of the case
srv_shaft_end = 6.0;
// height of the shoulders above the bottom of the body
shoulder_z = 78;

// ---- Servo horn: the single arm that comes in the servo's bag ----
// MEASURE: these differ between brands
horn_hub_d = 7.2;
// length from the middle of the shaft to the tip
horn_len = 19.5;
horn_w_hub = 6.0;
horn_w_tip = 4.2;
horn_t = 1.6;
// how far the horn's hub reaches towards the servo, below the flat arm
horn_hub_below = 2.6;

// ---- Arms ----
arm_w = 24;
arm_t = 14;
// from the shoulder down to the middle of the round hand
arm_len = 56;

// ---- Body board (hardware/board). Change only if you change the board. ----
brd_w = 88;
brd_h = 48;
brd_hole_inset = 3.5;
// the FireBeetle's USB-C end hangs over the board's left edge
brd_usb_over = 2.62;
// gap under the board for the solder joints
brd_post_h = 5;
// bottom edge of the board above the bottom of the body, and its shift sideways
brd_z = 6.5;
brd_x = 1.3;
// height of the socket strips the FireBeetle sits in
brd_socket_h = 8.5;
// opening for the USB-C plug in the side of the body (width along the plug, height)
usb_w = 14;
usb_h = 8.5;

// ---- Knob, KY-040 (mounts/knob_bracket.scad) ----
knob_bushing_d = 7.0;
knob_tab_offset = 6.0;
