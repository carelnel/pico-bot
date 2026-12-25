<!-- Written from shared/boards.ts by tests/docs.test.ts. Don't edit by hand: change that file, then run UPDATE_DOCS=1 pnpm test docs -->

# Wiring, part by part

Which wire goes where on each board. These are the standard pins; any of them can be changed on the portal's **Build & flash** page, which also draws them on a picture of your board and warns when a pin is used twice.

Wire one part, test it with its [board test](troubleshooting.md#board-tests), then wire the next.

## Power

| Board | 5 V for the matrix, amplifier and servos | 3V3 for the screen, microphone, touch, knob and sensor |
| --- | --- | --- |
| Raspberry Pi Pico W | VBUS (pin 40) | 3V3 pin |
| Raspberry Pi Pico 2 W | VBUS (pin 40) | 3V3 pin |
| ESP32-S3 N16R8 | 5V pin | 3V3 pin |
| FireBeetle 2 ESP32-S3 | VCC pin, the USB 5 V | 3V3 pin |

Every part's GND goes to a GND pin of the board. Use a 5 V 2 A USB supply: a computer's USB socket is enough for the screen and the matrix, not for servos and a loud speaker.

## Face screen (GC9A01, 1.28" round)

**Power:** VCC to 3V3, GND to GND.

| Its pin | Raspberry Pi Pico W | Raspberry Pi Pico 2 W | ESP32-S3 N16R8 | FireBeetle 2 ESP32-S3 |
| --- | --- | --- | --- | --- |
| SCL / SCK | GP10 | GP10 | GPIO 12 | SCK · IO17 |
| SDA / DIN | GP11 | GP11 | GPIO 11 | MOSI · IO15 |
| CS | GP9 | GP9 | GPIO 10 | D6 · IO18 |
| DC | GP8 | GP8 | GPIO 9 | D2 · IO3 |
| RST | GP12 | GP12 | GPIO 14 | D3 · IO38 |
| BL (backlight) | GP13 | GP13 | GPIO 21 | D13 · IO21 |

- Screens print different names for the same pins: SCL is also SCK or CLK, SDA is also MOSI or DIN, RES is RST, BLK is BL.
- Keep its wires under 15 cm. Longer ones need a lower LCD_BAUD in config.py.

## Chest matrix (MAX7219 8x8 module)

**Power:** VCC to 5 V, GND to GND.

| Its pin | Raspberry Pi Pico W | Raspberry Pi Pico 2 W | ESP32-S3 N16R8 | FireBeetle 2 ESP32-S3 |
| --- | --- | --- | --- | --- |
| CLK | GP2 | GP2 | GPIO 6 | D12 · IO12 |
| DIN | GP3 | GP3 | GPIO 7 | A5 · IO11 |
| CS | GP1 | GP1 | GPIO 5 | A4 · IO10 |

- Use the row of pins on the IN side (its middle pin says DIN), not the OUT side (DOUT).
- CLK and CS sit next to each other and are the pair most often swapped. Board test 4 finds that.
- It needs 5 V: on 3V3 it stays dark or flickers.
- If you put a level shifter (74HCT125 or 74AHCT125) between the board and the module, the chip needs power too: pin 14 to 5 V, pin 7 to GND, enable pins 1, 4, 10 and 13 to GND.

## Chest matrix (WS2812 8x8 colour panel)

**Power:** 5V to 5 V, GND to GND.

| Its pin | Raspberry Pi Pico W | Raspberry Pi Pico 2 W | ESP32-S3 N16R8 | FireBeetle 2 ESP32-S3 |
| --- | --- | --- | --- | --- |
| DIN | GP7 | GP7 | GPIO 4 | A5 · IO11 |

- The wire goes to the DIN (data in) corner, not DOUT.
- At full white the panel can draw over 2 A; the robot keeps it to about a third.

## Microphone (INMP441)

**Power:** VDD to 3V3, GND to GND, L/R to GND.

| Its pin | Raspberry Pi Pico W | Raspberry Pi Pico 2 W | ESP32-S3 N16R8 | FireBeetle 2 ESP32-S3 |
| --- | --- | --- | --- | --- |
| SCK | GP16 | GP16 | GPIO 15 | D11 · IO13 |
| WS | GP17 | GP17 | GPIO 16 | D10 · IO14 |
| SD | GP18 | GP18 | GPIO 17 | MISO · IO16 |

- Never 5 V: it destroys the microphone.
- L/R must go to GND; left loose, it may send nothing.
- Mount it away from the speaker, with its small hole facing out.

## Speaker amplifier (MAX98357A) and speaker

**Power:** Vin to 5 V, GND to GND. Speaker on the two output terminals (+ and -).

| Its pin | Raspberry Pi Pico W | Raspberry Pi Pico 2 W | ESP32-S3 N16R8 | FireBeetle 2 ESP32-S3 |
| --- | --- | --- | --- | --- |
| BCLK | GP20 | GP20 | GPIO 40 | D7 · IO9 |
| LRC | GP21 | GP21 | GPIO 41 | A0 · IO4 |
| DIN | GP22 | GP22 | GPIO 42 | A1 · IO5 |

- Neither speaker wire goes to GND.
- Leave SD and GAIN unconnected.
- A 4 or 8 ohm speaker of 2 to 3 W, 28 to 40 mm across.

## Arm servos (2x SG90 or MG90S)

**Power:** Red to 5 V, brown (or black) to GND, orange (or yellow) to the pin.

| Its pin | Raspberry Pi Pico W | Raspberry Pi Pico 2 W | ESP32-S3 N16R8 | FireBeetle 2 ESP32-S3 |
| --- | --- | --- | --- | --- |
| Signal | GP15 | GP15 | GPIO 2 | D5 · IO7 |
| Signal | GP27 | GP27 | GPIO 47 | A3 · IO8 |

- Put a 470 to 1000 µF capacitor across 5 V and GND close to the servos (the leg by the stripe goes to GND).
- Use a 5 V 2 A supply. A computer's USB socket dips when the arms move, and the board restarts.

## Touch pad (TTP223)

**Power:** VCC to 3V3, GND to GND, I/O (or SIG, OUT) to the pin.

| Its pin | Raspberry Pi Pico W | Raspberry Pi Pico 2 W | ESP32-S3 N16R8 | FireBeetle 2 ESP32-S3 |
| --- | --- | --- | --- | --- |
| OUT | GP28 | GP28 | GPIO 13 | SDA · IO1 |

- It works through 2 to 3 mm of plastic, so it can sit inside the head.

## Touch screen (CST816S, on screens sold as "touch")

**Power:** Shares the screen's VCC and GND.

| Its pin | Raspberry Pi Pico W | Raspberry Pi Pico 2 W | ESP32-S3 N16R8 | FireBeetle 2 ESP32-S3 |
| --- | --- | --- | --- | --- |
| SDA | GP4 | GP4 | GPIO 8 | SDA · IO1 |
| SCL | GP5 | GP5 | GPIO 18 | SCL · IO2 |

- Its INT and RST pins stay unconnected.

## Presence sensor (Ai-Thinker RD-04)

**Power:** VIN to 3V3, GND to GND, OUT to the pin.

| Its pin | Raspberry Pi Pico W | Raspberry Pi Pico 2 W | ESP32-S3 N16R8 | FireBeetle 2 ESP32-S3 |
| --- | --- | --- | --- | --- |
| OUT | GP26 | GP26 | GPIO 1 | SDA · IO1 |

- SDA, SCL and IIC_EN stay unconnected.
- Radar sees through plastic, thin wood and desks: aim it at your chair.

## Volume knob (KY-040 rotary encoder)

**Power:** + to 3V3 (not 5 V), GND to GND.

| Its pin | Raspberry Pi Pico W | Raspberry Pi Pico 2 W | ESP32-S3 N16R8 | FireBeetle 2 ESP32-S3 |
| --- | --- | --- | --- | --- |
| CLK | GP6 | GP6 | GPIO 39 | A2 · IO6 |
| DT | GP14 | GP14 | GPIO 38 | D14 · IO47 |
| SW | GP19 | GP19 | GPIO 48 | SCL · IO2 |

- Turning the wrong way is a switch on the robot's page, not a re-solder.

## Touch buttons (3x TTP223)

**Power:** VCC to 3V3 (not 5 V: the pins take 3.3 V), GND to GND, I/O to the pin.

| Its pin | Raspberry Pi Pico W | Raspberry Pi Pico 2 W | ESP32-S3 N16R8 | FireBeetle 2 ESP32-S3 |
| --- | --- | --- | --- | --- |
| I/O | GP0 | GP0 | GPIO 8 | TX · IO43 |
| I/O | GP4 | GP4 | GPIO 18 | RX · IO44 |
| I/O | GP5 | GP5 | GPIO 0 | D9 · IO0 |

- What each one does is set on the portal's Buttons page. Left and right are as you look at the robot.
- A TTP223 rests low as it is sold. On an ESP32-S3, the one on IO0 must rest high instead, or the board waits for new firmware at power-on: bridge its AHLB pad (usually marked A) and leave "rests high" on for it. It then works together with the BOOT button.
- Leave the TOG pad (usually marked B) open, or every touch counts as half a press.
- Put a resistor of about 1 k in the wires to IO0 and IO43. IO43 sends text while the board starts, and pressing BOOT joins IO0 to GND; the resistor keeps the two sides from fighting.
- Don't touch the button on IO0 while you switch the robot on.
- They feel for changes from how things were at power-on, so mount them before you judge them. After about 12 seconds without a touch the first one can take a fifth of a second to be felt.

## Talk button

Nothing to wire: the board's own button does it (BOOT on a FireBeetle 2 or ESP32-S3, BOOTSEL on a Pico). Hold it while you speak. For a bigger button, wire one from any free pin to GND and type that pin on Build & flash.

## Notes per board

### Raspberry Pi Pico W

- Needs the "W" (wireless) model. A plain Raspberry Pi Pico has no Wi-Fi, so it cannot talk to the server.
- GP23, GP24, GP25 and GP29 are used by the Wi-Fi chip; leave them free.
- The BOOTSEL button doubles as the talk button once the robot is running.
- Memory is tight (264 KB). Precompiling the firmware with mpy-cross helps if you see MemoryError.

### Raspberry Pi Pico 2 W

- Same pins as the Pico W, with twice the memory (520 KB), so animations can be bigger.
- GP23, GP24, GP25 and GP29 are used by the Wi-Fi chip; leave them free.
- The BOOTSEL button doubles as the talk button once the robot is running.

### ESP32-S3 N16R8

- Flash the SPIRAM_OCT ("Octal-SPIRAM") build of MicroPython: the N16R8 has octal PSRAM.
- GPIO 35, 36 and 37 belong to the PSRAM, and GPIO 19/20 are the USB port; leave them free.
- GPIO 0 is the BOOT button, which doubles as the talk button once the robot is running.
- Plenty of memory, so the neural network animation is drawn larger.

### FireBeetle 2 ESP32-S3

- Flash the SPIRAM_OCT ("Octal-SPIRAM") build of MicroPython: its ESP32-S3-WROOM-1-N16R8 module has 8 MB of octal PSRAM.
- The screen goes on the same pins as the board's GDI display connector. The backlight shares IO21 with the little green LED, so the small onboard LED lights up with the screen.
- Speaker, arm servos and touch use pins that also go to the camera connector. Unplug the camera if you fit any of them; the face screen, chest matrix and microphone never touch the camera's pins. IO6 (A2) is spare.
- The BOOT button (IO0) doubles as the talk button once the robot is running. TX and RX (IO43/44) are only used by the touch buttons.
- A volume knob goes on IO6, IO47 and IO2, a presence sensor on IO1: the last free pins. IO1 is also where a touch pad would go, so a robot with both needs the arm-servo pins (IO7/IO8) for one of them.
- Power the MAX7219, amplifier and servos from VCC, and everything else from 3V3. One USB-C port does power, flashing and Thonny.
- Pins SDA · IO1, SCL · IO2, A0 · IO4, A1 · IO5, A2 · IO6, D5 · IO7, A3 · IO8 are shared with the camera connector (CAM): pico-bot doesn't use the camera. Unplug its ribbon cable (flip up the dark latch on the CAM connector, slide the cable out) before you wire these, or the camera fights the speaker, servos and touch for the pins.
