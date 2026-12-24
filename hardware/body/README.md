# pico-bot body

A complete printable robot for the parts in this folder's neighbours: the [body board](../board/) and the [holders](../mounts/). Head with the round screen and the speaker, chest with the 8×8 matrix and the microphone, two servo arms, a fixed neck and a base with the power socket and the volume knob.

> **Nothing here has been printed.** The shapes were checked by a script for collisions, overhangs and wall thickness (see [What was checked](#what-was-checked)), but no real part has been held against them. The sizes of your screen, speaker, matrix, servos and horns are guesses. Print the [fit test](#print-the-fit-test-first) and read [Measure before you print](#measure-before-you-print) before the big parts.

![The robot from the front](pictures/front.png)

| From behind | Pulled apart | Cut through the middle |
|---|---|---|
| ![Back](pictures/back.png) | ![Exploded](pictures/exploded.png) | ![Cut](pictures/cut-side.png) |

Size as drawn: 126 mm wide, 94 mm deep, 218 mm tall. The biggest part is 126 × 94 mm on the bed, so a 180 mm printer is enough.

## How it is built

- **Head and body are each two halves**, front and back, joined on a seam through the middle. The servos and the neck lie on that seam, so they drop into the front half and the back half closes over them. Nothing has to be threaded through a hole.
- **The board hangs on the inside of the body's back half.** Take out two screws at the back and two under the base, and the back comes off with the board on it and every plug in reach.
- **Two dark plates carry the screen and the matrix.** They sit behind the openings in the face and the chest and are held by small toe clamps, so a plate for a different screen or matrix can be swapped without reprinting a shell.
- **The neck is two half tubes** trapped between the four shell halves. The screen and speaker wires lie in it.
- **The base is hollow and open underneath.** The power socket sits in its back, the volume knob in its top at the front right, and the four screws into the body are reached from below.
- **No supports anywhere.** Every shell prints with its outside face on the bed. The soft edge around each face is a 45° arc for that reason.

Holders this body replaces with seats of its own: board tray, servo brackets, screen bezel, matrix frame, microphone cup, presence cradle and knob bracket. Holders it still uses, exported for you into `stl/` with the sizes from `sizes.scad`: screen clamp, speaker cap, matrix strap and diffuser, microphone lid, cable clip and comb.

## Assumptions

| About | Assumed | If yours differs |
|---|---|---|
| Printer | 0.4 mm nozzle, 0.2 mm layers, bed 180 mm or more | walls are 2.4 mm, change `wall` for another nozzle |
| Screen | 1.28" GC9A01 on a 38 × 45 mm board, 36 mm glass, pins at the bottom edge pointing back | set the `scr_` sizes |
| Speaker | 28 mm across, 5 mm tall | set `spk_d`, `spk_h` |
| Matrix | MAX7219 module with a 32 mm LED block and the chip beside it, about 50 mm long, mounted chip end up | set the `mx_` sizes. The square module also fits |
| Servos | SG90 or MG90S, the single-arm horn from its bag | set the `srv_` and `horn_` sizes |
| Power socket | panel-mount 5.5 × 2.1 mm barrel socket with an 8 mm thread | set `inlet_d`, or `inlet = "none"` and drill |
| Knob and presence sensor | KY-040 and RD-04, both optional | `knob = false`, `presence = false` leave them out |
| Existing body | none | this is a body of its own, not an insert for another one |

## Measure before you print

Open [`sizes.scad`](sizes.scad): every line marked MEASURE is one of these.

| Part | Measure | Assumed |
|---|---|---|
| Screen | glass diameter, board width, height and corner radius, glass height above the board, whether the glass is centred, where the pins are | 36, 38 × 45, 6, 1.8, centred, bottom edge |
| Speaker | diameter, full height | 28, 5 |
| Matrix | LED block width and height, its height above its board, depth of the whole module, length of board beyond the block | 32 × 32, 6.5, 20, 18 |
| Microphone | board diameter | 14.2 (round board) |
| Servo | case length and width, length across the ears, ear thickness, ear top to case top, shaft centre to the near end of the case, boss diameter and height | 22.8 × 12.4, 32.5, 2.5, 4.3, 6.0, 11.8, 4.0 |
| Servo horn | hub diameter, length from centre to tip, width at hub and tip, thickness, how far the hub reaches below the arm | 7.2, 19.5, 6.0, 4.2, 1.6, 2.6 |
| Barrel socket | thread diameter | 8 (hole 8.2) |
| Knob | bushing diameter, distance of the small tab from the centre | 7.0, 6.0 |
| USB-C cable | size of the plug's grip | up to 13 × 7.5 fits the 14 × 8.5 opening |

## Print the fit test first

`stl/fit_test.stl` is one small print (about 25 minutes) with the three openings most likely to be wrong: half a servo pocket, the screen's pocket and the sleeve for the LED block. Push your servo, screen and matrix into it. If one is tight or loose, change its sizes (or `tol`) in `sizes.scad` and run `./build.sh`.

## What to print

![Every printed part, lying as it prints](pictures/parts.png)

| File in `stl/` | How many | Colour | Notes |
|---|---|---|---|
| `body_front`, `body_back` | 1 each | light | outside face on the bed |
| `head_front`, `head_back` | 1 each | light | outside face on the bed |
| `base` | 1 | light | upside down |
| `arm` | 2 | light | flat side on the bed |
| `face_plate`, `chest_plate` | 1 each | black | face on the bed. A smooth bed sheet gives the shiny look |
| `neck_front`, `neck_back` | 1 each | dark | |
| `shoulder_ring`, `arm_cap` | 2 each | dark | |
| `toe_clamp` | 6 | any | |
| `holder-screen_speaker_stack-clamp`, `-speaker_cap` | 1 each | any | |
| `holder-matrix_frame-strap` | 1 | any | `-diffuser` is optional, in white |
| `holder-mic_holder-lid` | 1 | any | |
| `holder-cable_clips-clip`, `-comb` | as needed | any | |

PLA or PETG, 0.2 mm layers, 3 walls, 15 % infill, no supports. About 250 g of plastic in all.

Screws, all M3 pan head, cutting their own thread (or set `use_inserts = true` for brass inserts):

| Length | How many | Where |
|---|---|---|
| 14 mm | 4 | speaker cap and screen clamp onto the face plate |
| 12 mm | 6 | head halves (4), body halves (2) |
| 10 mm | 4 | base into the body |
| 8 mm | 8 | toe clamps (6), matrix strap (2) |
| 6 mm | 4 | board |
| 5 mm | 2 | microphone lid |

Also four stick-on rubber feet up to 14 mm across, and the small screw that comes with each servo horn.

## Putting it together

Flash the firmware and test every part on the bench first (the portal's check-up page), because the wires are easier to reach there.

**1. Chest.** Lay `body_front` face down. Push the LED block into the chest plate from behind, chip end towards the top of the robot, and screw the strap across its back. Lay the plate over the square opening and fix it with three toe clamps. Put the microphone into its round seat with the sound hole of its metal can facing the chest, and screw the lid on. Snap the presence sensor into its square seat, antenna side facing the chest.

The matrix's input pins end 6 mm under the roof. Bend them straight back or solder the wires on; a plug pointing up does not fit.

![Step 1](pictures/step1.png)

**2. Servos and neck.** Drop a servo into each side pocket, shaft outwards and at the top, ears into the slots. Lay `neck_front` into the notch in the roof.

![Step 2](pictures/step2.png)

**3. Head.** Lay `head_front` face down. Put the screen into the face plate, glass first, then the clamp, the speaker (magnet towards the screen) and the cap, and drive the four long screws through all of it. Lay the plate over the round opening, resting on the two stops at the bottom, and fix it with three toe clamps.

![Step 3](pictures/step3.png)

**4. Head onto the neck.** Slide the head's notch over the upper end of the neck half. Lay the screen and speaker wires through the neck's channel into the body.

![Step 4](pictures/step4.png)

**5. Board.** Screw the board onto the four posts in `body_back`, USB-C end towards the opening in the side. Lay the back half next to the front half and plug everything in: screen J1, speaker J2, matrix J4, microphone J5, presence J6, arms J9 and J10. Leave about 15 cm of wire on each so the back can fold open later.

![Step 5](pictures/step5.png)

**6. Close.** Lay `neck_back` onto `neck_front`. Lower `body_back` and `head_back` onto their front halves and check that no wire is caught in the seam. Two screws at the top of the body's back, four in the head's.

![Step 6](pictures/step6.png)

**7. Base.** Fit the barrel socket in the back of the base and the knob through the top (its nut goes on from above). Lead their wires up through the slot, plug them into J3 and J7, then screw the base on from below with four screws. Stick the rubber feet on the four pads.

![Step 7](pictures/step7.png)

**8. Arms.** Push a shoulder ring over each servo's round boss. Press a horn into the pocket of each arm. Switch the robot on so the servos go to their rest position, push each arm onto its shaft pointing down, drive the horn's small screw in through the hole in the arm and close the hole with a cap.

![Step 8](pictures/step8.png)

## Cable paths

| From | To | Path |
|---|---|---|
| Screen, speaker (head) | J1, J2 | down the neck's channel (20 × 16 mm), then down the back of the chest |
| Matrix | J4 | from the top of its board, back and down |
| Microphone, presence sensor | J5, J6 | from the bottom of the chest straight back to the board's lower row |
| Servos | J9, J10 | from the lower end of each servo down the side wall |
| Power socket, knob (base) | J3, J7 | up through the slot in the body's floor (26 × 14 mm, on the seam) |

The seam passes through the neck channel, the floor slot and both servo pockets, so every wire is laid in, never threaded.

## USB and the antenna

- **USB-C** comes out on the robot's right side, low down, 30 mm above the base. The right arm hangs in front of it: turn the arm forwards by hand to plug in. USB is only needed for the first flash and for rescue; day-to-day power goes through the barrel socket.
- **Antenna.** The FireBeetle's antenna sits near the middle of the body, facing forwards. The matrix is placed so that its lowest edge is above the antenna, and the nearest metal (a servo) is 24 mm away. The check script fails if any metal part comes within 8 mm.

## What was checked

`tools/check.py` runs at the end of `./build.sh` and writes [`check-report.md`](check-report.md). On the sizes as committed:

- all 13 printed shapes are closed solids, lie flat on the bed and fit 180 mm;
- no surface overhangs more than 45° except short bridges, the longest 10 mm (inside the neck);
- walls are 2.4 mm, the thinnest plastic anywhere is 0.8 mm (the lip in front of the LEDs);
- 25 printed parts and 13 stand-ins for bought parts stand in place without overlapping, in 703 pairs;
- both arms turn a full circle without touching anything;
- 7 mm above every plug on the board is free, and a USB-C plug reaches its socket.

What the script cannot know: whether your parts match the stand-ins, how tight the press fits come out on your printer, how the speaker sounds through five slots, and how well the radio and the presence sensor work inside the shell.

## Changing it

```
./build.sh        # STL files, checks, pictures
./build.sh stl    # STL files only
```

Needs OpenSCAD. The checks need Python 3 with `numpy trimesh manifold3d networkx` (and `embreex` for speed), the pictures need `pillow`. To look around, open `assembly.scad` in OpenSCAD and change `view`.

| File | What it is |
|---|---|
| `sizes.scad` | every size |
| `parts.scad` | the shapes |
| `body.scad` | exports one part, lying as it prints |
| `assembly.scad` | the robot put together, with stand-ins for the bought parts |
| `tools/` | check and picture scripts |

Licence: CERN Open Hardware Licence Version 2, Permissive ([`LICENSE`](../LICENSE)).
