# pico-bot hardware

Two things live here:

- [`board/`](board/): a circuit board that replaces the hand-wired perfboard in the body. The FireBeetle plugs into it, and every other part connects with its own labelled plug.
- [`mounts/`](mounts/): 3D-printable holders for the board, screen, speaker, matrix, microphone, servos, presence sensor and knob. They are separate small parts that you screw, glue or merge into your own body design.
- [`body/`](body/): a complete 3D-printable robot around those two: head, chest, two arms, neck and base, with assembly steps. It has its own [README](body/README.md).

> **Nothing in this folder has been built, printed or switched on.** The board passes KiCad's rule checks and a simulation, and the holders render without errors, but no copy exists yet. Read [Measure before you order or print](#measure-before-you-order-or-print) first, and treat the first board and the first prints as prototypes.

![The board as KiCad draws it](board/docs/board-3d.png)

## The board

88 × 48 mm, two layers, through-hole parts except the two power transistors (SO-8, big enough to solder by hand). Four M3 holes, 3.5 mm in from each corner.

| File | What it is |
|---|---|
| [`board/docs/schematic.pdf`](board/docs/schematic.pdf) | Circuit diagram |
| [`board/docs/board-top.pdf`](board/docs/board-top.pdf), [`board-bottom.pdf`](board/docs/board-bottom.pdf), [`board-placement.pdf`](board/docs/board-placement.pdf) | Copper and part positions |
| [`board/docs/parts-list.md`](board/docs/parts-list.md) | What to buy |
| [`board/fab/pico-bot-board-gerbers.zip`](board/fab/pico-bot-board-gerbers.zip) | Manufacturing files (Gerber and drill) for a board house |
| [`board/fab/pico-bot-board-bom.csv`](board/fab/pico-bot-board-bom.csv), [`pico-bot-board-positions.csv`](board/fab/pico-bot-board-positions.csv) | Parts list and part positions as spreadsheets |
| [`board/docs/pico-bot-board.step`](board/docs/pico-bot-board.step) | 3D model of the board, to drop into your body design |
| `board/pico-bot-board.kicad_pro` | The KiCad 9 project (schematic and board) |

Board house settings: 2 layers, 1.6 mm, 1 oz copper, any colour. Smallest track 0.3 mm, smallest gap 0.2 mm, smallest hole 0.4 mm, so the cheapest standard service will do.

### What is on it

- **FireBeetle 2 ESP32-S3** in two socket strips (1×18 and 1×14). Its USB-C end hangs 2.6 mm over the board's left edge so the plug has room. Low parts sit underneath it.
- **Power input** (J3, 5 V from the base): a 3 A self-resetting fuse, then two transistors that block a reversed plug and switch off above about 5.9 V, so a wrong adapter does not reach the amplifier, matrix or servos. A green LED shows that 5 V got through.
- **1N5819 diode** from the 5 V rail to the FireBeetle's VCC pin, as on the perfboard: USB and the 5 V supply can both be connected.
- **74AHCT125** to lift the three matrix signals from 3.3 V to 5 V, with pull-down resistors so the matrix stays dark while the ESP32 starts.
- **MAX98357A amplifier** breakout in a 7-pin socket, with its two speaker holes brought to a plug.
- Two large capacitors for the servos and amplifier, test pads for 5 V, 3.3 V and ground.

### Plugs

Pin 1 has the square pad. Power is always on pins 1 and 2. The GPIO numbers are the ones in `shared/boards.ts` for the board key `firebeetle2_s3`.

| Plug | Type | Pins, 1 first |
|---|---|---|
| J3 5V IN | JST-XH 4 | 5 V, 5 V, GND, GND |
| J1 SCREEN | JST-XH 8 | 3V3, GND, SCL (IO17), SDA (IO15), DC (IO3), CS (IO18), RST (IO38), BL (IO21) |
| J4 MATRIX | JST-XH 5 | 5 V, GND, DIN (IO11), CS (IO10), CLK (IO12), all three at 5 V level |
| J5 MIC | JST-XH 6 | 3V3, GND, SCK (IO13), WS (IO14), SD (IO16), L/R (tied to GND) |
| J6 PRESENCE | JST-XH 3 | 3V3, GND, OUT (IO1) |
| J7 KNOB | JST-XH 5 | 3V3 (the pin marked +), GND, SW (IO2), DT (IO47), CLK (IO6) |
| J2 SPEAKER | JST-XH 2 | speaker +, speaker − |
| J9 ARM L, J10 ARM R | 3-pin header | GND, 5 V, signal (IO7, IO8): the order of a servo plug |
| J8 TALK | 2-pin header | IO0, GND: an optional talk button, same as the BOOT button |

Amplifier socket: LRC IO4, BCLK IO9, DIN IO5. TX, RX, RST and the USB pins are left free. The camera ribbon must stay unplugged, because IO1, 2 and 4 to 8 are shared with it.

### Building one

1. Solder the two SO-8 transistors first (Q1, Q2), then resistors and diodes, then the taller parts. Mind the stripe on D1 and D2, the flat side of Q3 and U3, the notch of U2, and the + of C3 and C4.
2. **Before plugging in anything expensive:** connect 5 V to J3 with nothing else fitted. The LED should light and the 5V test pad should read within 0.2 V of the supply. Swap the supply wires: nothing should light and nothing should get warm. If you have an adjustable supply, turn it up slowly: the LED should go out near 5.9 V.
3. Fit the FireBeetle alone and check the 3V3 pad. Then add one plug at a time and use the portal's check-up page.

## The holders

Each `.scad` file opens in [OpenSCAD](https://openscad.org) with its sizes listed in the Customizer panel (Window, then Customizer). Ready-made STL files with the default sizes are in [`mounts/stl/`](mounts/stl/), pictures in [`mounts/preview/`](mounts/preview/). Every holder also has a **gauge**: a thin outline that prints in a few minutes, to hold against the real part before printing the full holder.

| File | Holds | Parts to print |
|---|---|---|
| `board_tray.scad` | the body board | tray (or four loose posts to merge into your body) |
| `screen_speaker_stack.scad` | round screen with the speaker behind it, in the head | bezel, clamp, speaker cap |
| `matrix_frame.scad` | 8×8 matrix, behind the chest opening | frame, strap, optional diffuser |
| `mic_holder.scad` | INMP441 microphone, low in the body | cup, lid |
| `servo_bracket.scad` | one SG90 or MG90S arm servo | bracket (print two) |
| `presence_cradle.scad` | RD-04 presence sensor | cradle |
| `knob_bracket.scad` | KY-040 volume knob | bracket (not needed if your wall is 3 mm or thinner) |
| `cable_clips.scad` | wire looms | clip, saddle, comb |

All screws are M3. Holes are sized for a screw to cut its own thread in the plastic; set `use_inserts = true` for brass heat-set inserts. Fixing ears have slotted holes so each holder can slide a few millimetres. `tol` is the extra room around a part: 0.3 mm by default, lower it for a well-tuned printer.

Things the holders take care of:

- **Presence sensor:** Ai-Thinker asks for the antenna side to sit 3 to 5 mm behind the shell with no metal near it. The cradle's height sets that gap (`shell_gap`, 4 mm) and its screws are well away from the board.
- **Microphone:** the cup has a 2 mm sound hole that must line up with the hole in the microphone's metal can and with a hole in your body wall.
- **Speaker:** it sits behind the screen with its cone facing backwards into the head, so the head needs a few openings for the sound to get out.
- **Matrix:** the frame grips the 32 mm LED block, so the long module with the chip beside the block fits as well as the square one.

To rebuild the STL files after changing sizes: `mounts/build.sh`.

## Measure before you order or print

### Before ordering the board

| Measure | The design assumes | Where it came from |
|---|---|---|
| FireBeetle: distance between its two pin rows | 22.86 mm | DFRobot dimension drawing V1.3 |
| FireBeetle: USB-C edge to the first pin (RST) | 11.62 mm, measured off the drawing, so allow ±0.1 mm | same drawing |
| FireBeetle: VCC pin sits opposite the 5th pin of the long row, and both rows end level at the antenna end | yes | same drawing |
| Clearance under the FireBeetle with your socket strips | about 11 mm with 8.5 mm tall strips; the tallest part under it is the TO-92 transistors at about 5 mm | not checked on a real board |
| Amplifier breakout: 7 pins in the order LRC, BCLK, DIN, GAIN, SD, GND, Vin | Adafruit 3006 layout | Adafruit's board files |
| Amplifier breakout: the two speaker holes are 3.5 mm apart and 12.95 mm from the pin row | Adafruit 3006 layout; copies often differ, and then you wire the speaker to the amplifier's own terminal instead | Adafruit's board files |
| Your TL431's pin order | Reference, Anode, Cathode, flat side facing you | varies by maker: check its datasheet |
| Your P-channel transistors | SO-8 with pins S S S G D D D D, on-resistance given at −4.5 V gate drive | part numbers in the parts list are from memory: check the datasheet of what you buy |
| Your 5 V supply | 3 A or more | the budget below |

The easiest overall check: print [`board-top.pdf`](board/docs/board-top.pdf) at 100 % on paper and push the FireBeetle's pins and the amplifier through it.

### Before printing the holders

| Holder | Measure on your part | Default |
|---|---|---|
| Screen | glass diameter, board width and height, corner radius, thickness, where the pins leave, whether the glass is centred on the board | 36 mm glass, 38 × 45 mm board: **a guess, these modules differ a lot** |
| Speaker | diameter and full height | 28 mm, 5 mm: **a guess** |
| Matrix | LED block width and height, height above its board, total depth of the module | 32 × 32 × 6.5 mm, 20 mm deep |
| Microphone | board shape and size, where the sound hole is | round, 14.2 mm, hole in the middle |
| Servo | body length and width, distance between the ear holes, ear to bottom | 22.8 × 12.4 mm, 27.8 mm, 16 mm (usual SG90 figures) |
| Presence sensor | board size and thickness | 15 × 15 × 1.0 mm (Ai-Thinker specification V1.1.1) |
| Knob | bushing diameter, position of the anti-turn tab | 7.0 mm, 6 mm from centre |
| Your body | wall thickness, and the flat areas where each holder sits | unknown: the holders only assume a flat surface |

## What was checked, and how

1. **Electrical rules** (KiCad 9 `sch erc`): 0 findings.
2. **Board rules** (KiCad 9 `pcb drc` with schematic comparison): 0 violations, 0 unconnected pads, 0 differences between schematic and board.
3. **Pin by pin against the firmware** (`board/tools/check.py`): both FireBeetle pin rows match the silk names in `shared/boards.ts`, all 22 firmware pins reach the right plug pin, TX and RX are unused.
4. **Current budget** (same script, datasheet figures): 5 V rail 0.83 A typical, 3.44 A with both servos stalled, the matrix fully lit and the amplifier at full volume. 3.3 V rail 0.06 A typical, 0.16 A peak. Voltage lost in fuse, transistors and copper at that peak: 0.49 V.
5. **Protection circuit simulation** (`board/sim/protection.cir`, ngspice, generic part models): 5 V switches on after about 7 ms and delivers 4.91 V at 0.5 A; 12 V in gives 0 V out; a reversed 12 V gives 0 V out and 0.1 mA; a slow ramp switches off at 6.0 V; a jump from 5 V to 12 V peaks at 6.0 V.
6. **Dimensions from maker documents:** FireBeetle from DFRobot's drawing V1.3, RD-04 from Ai-Thinker's specification V1.1.1, amplifier from Adafruit's board files, plugs and parts from KiCad's standard library.

Known limits:

- How much current the FireBeetle's 3.3 V regulator can give is not in DFRobot's documents. The board draws up to 0.16 A from it besides the ESP32 itself.
- The simulation uses generic models, so the real switch-off voltage will sit somewhere between 5.6 and 6.1 V.
- On USB power alone the 5 V rail is off: screen, microphone and knob work, but the matrix, amplifier and servos do not.
- Thin tracks cross under the FireBeetle's antenna on the bottom side of the board, about 12 mm below it. Copper fill is kept out of that area on both sides.
- The board is 88 × 48 mm, larger than the 5 × 7 cm perfboard.

## Changing the board

The whole board is written by scripts from one file, [`board/tools/design.py`](board/tools/design.py): parts, connections, positions and the hand-drawn power tracks. Change it there and run:

```
cd hardware/board
tools/build.sh                                            # needs KiCad 9
FREEROUTING_JAR=/path/to/freerouting-1.9.0.jar tools/build.sh   # after moving parts: routes the signal tracks again
```

The script stops if any check fails. You can also open the project in KiCad and edit by hand, but then do not run the scripts again: they overwrite the schematic and board.

## Licence

Hardware in this folder: CERN Open Hardware Licence Version 2, Permissive ([`LICENSE`](LICENSE)).
