# Building the robot

From a bag of parts to a robot that shows a pairing code. The order below is chosen so that
every step can be checked before the next one: when something doesn't work, it is the thing you
did last.

The portal's **Build & flash** page has the same steps with your own board's pins filled in, and
the **Help** page hands out the board tests. This page is the version you can read before the
server is even installed.

- [Parts](#parts) · [Tools](#tools)
- [1. Solder the header pins](#1-solder-the-header-pins)
- [2. Install the server and Thonny](#2-install-the-server-and-thonny)
- [The short way: from the browser](#the-short-way-from-the-browser)
- [3. Put MicroPython on the board](#3-put-micropython-on-the-board)
- [4. Wire one part, test it, wire the next](#4-wire-one-part-test-it-wire-the-next)
- [5. Copy the robot's files](#5-copy-the-robots-files)
- [6. Start it and pair it](#6-start-it-and-pair-it)

## Parts

| Part | Which | Needed? |
| --- | --- | --- |
| Board | DFRobot FireBeetle 2 ESP32-S3 (DFR0975, recommended), Raspberry Pi Pico W or Pico 2 W, or another ESP32-S3 with 8 MB PSRAM (N16R8) | yes |
| Face | GC9A01 1.28" round 240x240 SPI screen | yes |
| Chest | 8x8 LED matrix: a MAX7219 module (one colour) or a WS2812 panel (full colour) | yes |
| Microphone | INMP441 (I2S) | to talk to it |
| Sound | MAX98357A amplifier (I2S) and a 4 or 8 ohm speaker of 2 to 3 W | to hear it |
| Arms | 2 small servos (SG90 or MG90S) and a 470 to 1000 µF capacitor | optional |
| Touch | TTP223 touch pad, or a screen sold as "touch" (CST816S) | optional |
| Presence | Ai-Thinker RD-04 radar sensor | optional |
| Volume knob | KY-040 rotary encoder | optional |
| Touch buttons | 3 TTP223 touch pads for the base, and two resistors of about 1 k | optional |
| Power | a 5 V 2 A USB supply and a USB **data** cable | yes |

A plain Raspberry Pi Pico without the "W" has no Wi-Fi and can't be used.

The robot works with any subset: only a screen and a matrix already gives you the face, the
clock and the weather. Tick what you fitted on Build & flash and the rest is left alone. Parts
can also be added to a finished robot later, from its page in the portal.

## Tools

A soldering iron with a fine tip, thin solder (0.5 to 0.8 mm, with flux core), a breadboard and
jumper wires for trying things out, and a computer with a USB port. Helpful: a multimeter, side
cutters, and something to hold the board while you solder.

## 1. Solder the header pins

Boards, screens, microphones and amplifiers often arrive with their rows of pins loose in the
bag, or pushed through the holes but not soldered. **Pins that are only pushed through do not
connect.** They touch now and then at best, and whatever hangs on them stays dark or silent, or
works until you move it. This is the most common reason a first build shows nothing at all.

How to tell: look at the side of the board where the short ends of the pins poke through. Every
pin should sit in its own small, shiny cone of solder. A bare gold ring around a pin means it is
not soldered.

How to do it:

1. Push the long ends of the pin row into a breadboard and lay the board on the short ends. The
   breadboard holds the pins straight.
2. Touch the iron to the pin **and** the gold ring together for two seconds, then feed solder
   into the joint (not onto the iron) until it flows around the pin, and take the iron away.
3. Do one corner pin first, check the board sits flat, then the rest.

A good joint is a shiny cone. A dull ball sitting on the pin has not flowed onto the ring: heat
it again. Check that no solder bridges two pins.

Do this for the board and for every part that came with loose pins (the screen, the microphone,
the amplifier, the level shifter if you use one).

## 2. Install the server and Thonny

- The server: see [Installing the server](install.md). You need it for the robot's files, which
  are made for your Wi-Fi, board and parts.
- Thonny, the free editor that talks to the board: download it from
  [thonny.org](https://thonny.org) (Windows, Mac or Linux). You need version 4.1 or newer;
  **Help → About Thonny** shows yours.

## The short way: from the browser

In **Chrome** or **Edge** on a computer (not a phone, Firefox or Safari) the portal does steps 3 and
5 for you, without Thonny:

1. Open **Build & flash**, pick the board, and fill in the name, the Wi-Fi and the parts you fitted.
2. Browsers only let a secure (https) page use the USB cable. If the page says so, press **Switch it
   on** and then **Open the secure address**. Your browser warns that the certificate was signed by
   nobody: that is this server's own, so choose *Advanced* and go on. What you filled in comes along,
   except the Wi-Fi password.
3. Plug the board in with a USB **data** cable, press **Set up the board** and pick it from the
   browser's list. A new FireBeetle is called *USB JTAG/serial debug unit*.
4. On a new board it wipes the memory and puts the right MicroPython on. The board then restarts and
   your computer sees it as another device, so the browser asks you to **pick it once more**.
5. It copies the robot's files, checks each one, and starts the robot. The page follows it: Wi-Fi,
   server, and a **Pair it** button when the code is there.

If it can't reach the chip, the page asks you to hold **BOOT**, tap **RST** and let go of BOOT. A Pico
W needs MicroPython put on by hand first (step 3); the files then go on the same way. A robot that is
already on the board is recognised, and you choose what it keeps.

You can do this before anything is wired, and again later. The **USB cable** page shows what a robot
says while it starts, explains what holds it up, and runs the board tests and the check-up with
buttons instead of a shell.

Doesn't it work, or would you rather see every step? The rest of this page does it with Thonny.

## 3. Put MicroPython on the board

Use a USB **data** cable. Many cables that come with chargers and lamps only carry power, and
then the computer never sees the board. If nothing happens when you plug in, try another cable
before anything else.

### FireBeetle 2 ESP32-S3, or another ESP32-S3

1. On [micropython.org/download/ESP32_GENERIC_S3](https://micropython.org/download/ESP32_GENERIC_S3/),
   under **Support for Octal-SPIRAM**, download the newest `ESP32_GENERIC_S3-SPIRAM_OCT-….bin`.
   That build uses the board's 8 MB of extra memory. Thonny's own list doesn't offer it, which
   is why you download it yourself.
2. Plug the board in. Put it in download mode: hold **BOOT**, tap **RST**, let go of BOOT.
3. In Thonny: **Tools → Options → Interpreter**, choose *MicroPython (ESP32)*, then click
   **Install or update MicroPython (esptool)**.
4. Choose the board's port under **Target port**. Open the **≡** menu next to the Install button
   and choose **Select local MicroPython image…**, then pick the file you downloaded. If Thonny
   asks for the family, choose *ESP32-S3*. Press **Install**.
5. When it says Done, close the window and press **RST** on the board. The board comes back as a
   new port (on Windows, another COM number): leave Thonny's port on *Try to detect port
   automatically*, or pick the new one.

"Failed to connect" during install means the board was not in download mode: hold BOOT, tap RST,
let go, and press Install again.

### Raspberry Pi Pico W or Pico 2 W

1. Hold the white **BOOTSEL** button while you plug the Pico into the computer, then let go. It
   appears as a USB drive called RPI-RP2 (RP2350 for a Pico 2 W).
2. In Thonny: **Tools → Options → Interpreter**, choose *MicroPython (Raspberry Pi Pico)*, click
   **Install or update MicroPython**, pick the variant *Raspberry Pi • Pico W / Pico WH* (or
   *Pico 2 W*) and press **Install**.

### Check it

In Thonny's bottom-right corner pick the board's port. The Shell at the bottom shows `>>>`. If it
doesn't, press the red **Stop** button once. Type `print('hello')` and press Enter: it answers
hello.

On an ESP32-S3, also type `import gc; gc.mem_free()`. About 8 000 000 is right. Around 300 000
means the plain build went on instead of the SPIRAM_OCT one: repeat the steps with the right
file, or the robot runs out of memory later.

Then run **board test 1** ([`01_board.py`](../boardtests/01_board.py)): it reports the MicroPython version,
the memory and the storage, and blinks the board's light. How to run a test is under
[Board tests](troubleshooting.md#board-tests): paste it into Thonny and press Run.

## 4. Wire one part, test it, wire the next

**Unplug the board from USB whenever you change a wire.**

The pins for each part and board are in [Wiring, part by part](wiring.md). **Build & flash** draws
them as a picture of the board: turn it so the USB plug is where yours is, and click a wire's name
to give it the colour of the wire you're using. Start on a breadboard
with jumper wires; solder the final wiring only when everything has passed its test.

| Order | Part | Test | It passes when |
| --- | --- | --- | --- |
| 1 | Face screen | [`03_screen.py`](../boardtests/03_screen.py) | the screen turns red, green and blue, then shows a white square |
| 2 | Chest matrix | [`04_matrix.py`](../boardtests/04_matrix.py) | all 64 lights come on, then an arrow points up |
| 3 | Amplifier and speaker | [`05_speaker.py`](../boardtests/05_speaker.py) | you hear four rising notes |
| 4 | Microphone | [`06_mic.py`](../boardtests/06_mic.py) | the bar moves when you speak or clap |
| 5 | Servos | [`07_servos.py`](../boardtests/07_servos.py) | each arm moves in turn |
| 6 | Touch, touch buttons, presence sensor, knob | [`08_inputs.py`](../boardtests/08_inputs.py) | each one is seen when you touch, move or turn it |
| 7 | Wi-Fi | [`02_wifi.py`](../boardtests/02_wifi.py) | it joins your network and reaches the server |

The tests need nothing on the board but MicroPython. Each asks what you see or hear and then
says, in plain words, what is wrong. When two wires are swapped the test names them, and tells
you the two numbers to type on Build & flash instead of moving the wires.

What goes wrong most:

- **A part stays completely dark or silent.** Its power or ground. Check it has both, and from
  the right pin: the screen and microphone take 3V3, the matrix, amplifier and servos take 5 V.
  Then look at the solder joints again (step 1).
- **CLK and CS swapped** on the matrix or the screen. They sit next to each other. Tests 3 and 4
  find this.
- **A level shifter without power.** If you put a level-shifter chip between the board and a
  5 V part, the chip itself needs 5 V on its supply pin and GND on its ground pin, and its
  enable pins tied to GND. Unpowered, it passes nothing and the part stays dark. Details are in
  the notes for the chest matrix in [Wiring](wiring.md). A MAX7219 module usually works without
  a level shifter.
- **Both displays dark with a FireBeetle 2.** Check the 5 V parts take their power from the
  **VCC** pin, and that the camera is unplugged if you use the pins it shares.

Two more tests help when you are lost: [`09_find_pin.py`](../boardtests/09_find_pin.py) tells you
which pin a wire is really on, and [`10_find_crash.py`](../boardtests/10_find_crash.py) starts the
robot's program piece by piece and names the piece that fails.

More symptoms and fixes: [When something doesn't work](troubleshooting.md).

## 5. Copy the robot's files

1. In the portal open **Build & flash**. Pick your board, type your Wi-Fi name and password,
   tick the parts you fitted, and correct any pin you wired differently.
2. Press **Download** and **unzip** the file. On Windows: right-click, *Extract all*. Opening the
   zip and looking inside is not enough.
3. In Thonny, press the red **Stop** button, then open **View → Files**. The top half is your
   computer, the bottom half the board.
4. In the top half go into the unzipped folder, select every `.py` file (click the first,
   shift-click the last), right-click and choose **Upload to /**.

When it finishes, the bottom half lists the files loose, not inside a folder. There is nothing
else to install: every driver is in the zip.

## 6. Start it and pair it

Unplug the robot from the computer and plug it into its 5 V supply. Thonny pauses the robot's
program whenever it connects, so the robot won't start by itself while Thonny has hold of it.

It plays a three-second show with a chime, its eyes open, and the chest shows the Wi-Fi
animation while it connects (up to half a minute). Then **PAIR** and a 4-digit code appear on its
face. In the portal open **Add a robot** and type the code.

If it shows a QR code instead, it couldn't join your Wi-Fi: scan the code with your phone and
choose the network there. ESP32 and Pico W boards only use 2.4 GHz Wi-Fi.

If it keeps restarting, hold **BOOT** during the first three seconds after it starts and it
waits, so Thonny can connect; the file `error.log` on the board says what went wrong. After three
crashes in a row it stops restarting by itself and shows **RESCUE MODE**: it then only joins the
Wi-Fi, so that it can be updated or restarted from the portal, and Thonny can connect.

### One last check of every part

With the robot's files on the board there is also a guided check-up that uses the robot's own
program and settings. In the portal it is **USB cable → Check everything**. With Thonny: plug the
robot into the computer, press **Stop**, and type in the Shell:

```python
import checkup
checkup.run()
```

It shows or plays something on each part in turn, says what you should see or hear, records the
microphone and plays it back, and for a part that fails lists which wire goes to which pin.
`checkup.run('mic')` checks one part: `screen`, `chest`, `speaker`, `mic`, `arms`, `sensor`,
`knob`, `touch`, `buttons` or `button`. The robot page's **Run a self-test** does the same without the
questions and puts what it measured on the Diagnostics page.

The board tests of step 4 and this check-up overlap on purpose. The board tests need nothing on
the board and hunt for swapped wires; the check-up proves the finished robot.

Next: [Living with the robot](user-guide.md).
