# Pico-Bot board test 4: the chest matrix (MAX7219 or WS2812).
# Lights every LED, tries every order of CLK, DIN and CS to find swapped wires, and shows an
# arrow to see which way up the matrix is mounted.
#
# Run it from Thonny. Nothing is saved on the board:
#   1. Press the red Stop button, so the robot's own program pauses.
#   2. File > New, paste this whole file, and press the green Run button (F5).
#   3. Answer in the Shell at the bottom: y and Enter for yes, Enter alone for no.

import time

from machine import Pin

# --- board (the portal's Help page fills this in for your board) ---
BOARD_NAME = 'FireBeetle 2 ESP32-S3'
PREFIX = 'IO'
SILK = {0: 'D9', 1: 'SDA', 2: 'SCL', 3: 'D2', 4: 'A0', 5: 'A1', 6: 'A2', 7: 'D5', 8: 'A3', 9: 'D7', 10: 'A4', 11: 'A5', 12: 'D12', 13: 'D11', 14: 'D10', 15: 'MOSI', 16: 'MISO', 17: 'SCK', 18: 'D6', 21: 'D13', 38: 'D3', 43: 'TX', 44: 'RX', 47: 'D14'}
HEADER = (17, 15, 16, 2, 1, 0, 9, 18, 7, 38, 3, 43, 44, 47, 11, 10, 8, 6, 5, 4, 21, 12, 13, 14)
PINS = {'lcd_sck': 17, 'lcd_mosi': 15, 'lcd_cs': 18, 'lcd_dc': 3, 'lcd_rst': 38, 'lcd_bl': 21, 'mx_clk': 12, 'mx_din': 11, 'mx_cs': 10, 'np_pin': 11, 'mic_sck': 13, 'mic_ws': 14, 'mic_sd': 16, 'amp_bclk': 9, 'amp_lrc': 4, 'amp_din': 5, 'servo_left': 7, 'servo_right': 8, 'touch_pin': 1, 'touch_sda': 1, 'touch_scl': 2, 'talk_button': 0, 'presence_pin': 1, 'enc_clk': 6, 'enc_dt': 47, 'enc_sw': 2, 'btn_left': 43, 'btn_center': 44, 'btn_right': 0}
LCD_SPI_ID = 2
FILES = ('main.py', 'picobot.py', 'net.py', 'gc9a01.py', 'face.py', 'life.py', 'decor.py', 'chest.py', 'audio.py', 'motion.py', 'touch.py', 'wake.py', 'clock.py', 'startup.py', 'setup.py', 'inputs.py', 'diag.py', 'ota.py', 'rescue.py', 'show.py', 'checkup.py', 'probe.py', 'speed.py', 'picture.py', 'playing.py', 'ticker.py', 'sketch.py', 'chest_frames.py', 'face_data.py', 'moves_data.py', 'season_data.py', 'clock_data.py', 'startup_data.py', 'setup_data.py', 'roots.py', 'version.py', 'config.py')
# --- end board ---

try:
    import config    # the robot's own settings, when its files are on the board already
    PINS.update(config.PINS)
    FROM = 'config.py on the board'
except ImportError:
    config = None
    FROM = 'the standard wiring for the ' + BOARD_NAME


def pin(key):
    """How a wire's pin is printed on the board: 'IO17 (SCK)' or 'GP10'."""
    n = PINS.get(key, -1) if isinstance(key, str) else key
    if n is None or n < 0:
        return 'no pin'
    return '%s%d (%s)' % (PREFIX, n, SILK[n]) if n in SILK else '%s%d' % (PREFIX, n)


def ask(question):
    """True for yes. Enter alone means no."""
    return input(question + ' [y/N] ').strip().lower().startswith('y')


def say(*lines):
    for line in lines:
        print(line)


say('', 'Pico-Bot board test 4: the chest matrix.', '')
kind = getattr(config, 'MATRIX', '') if config else ''
if kind not in ('max7219', 'ws2812'):
    kind = 'ws2812' if ask('Is it a colour panel (WS2812 / NeoPixel, three pins)? Enter alone = the red MAX7219 module') else 'max7219'


def send(clk, din, cs, reg, val):
    word = (reg << 8) | val
    cs(0)
    for i in range(15, -1, -1):
        clk(0)
        din((word >> i) & 1)
        clk(1)
    clk(0)
    cs(1)


def start(order):
    clk = Pin(order[0], Pin.OUT, value=0)
    din = Pin(order[1], Pin.OUT, value=0)
    cs = Pin(order[2], Pin.OUT, value=1)
    for reg, val in ((0x0F, 0), (0x09, 0), (0x0B, 7), (0x0C, 1), (0x0A, 3)):
        send(clk, din, cs, reg, val)
    return clk, din, cs


def all_on(order, on):
    clk, din, cs = start(order)
    # The chip's own lamp test: every LED on, whatever else it was told.
    send(clk, din, cs, 0x0F, 1 if on else 0)
    if not on:
        for row in range(8):
            send(clk, din, cs, row + 1, 0)


def picture(order, rows):
    clk, din, cs = start(order)
    for row in range(8):
        send(clk, din, cs, row + 1, rows[row])


def max7219():
    want = (PINS['mx_clk'], PINS['mx_din'], PINS['mx_cs'])
    say('Pins from ' + FROM + ':',
        '  module CLK -> board %s' % pin(want[0]),
        '  module DIN -> board %s' % pin(want[1]),
        '  module CS  -> board %s' % pin(want[2]),
        '  module VCC -> 5 V (%s), module GND -> GND' % ('VBUS' if PREFIX == 'GP' else 'VCC'),
        '',
        'Step 1: every LED on for a moment, with the wires as listed.')
    all_on(want, True)
    found = None
    if ask('Are all 64 LEDs lit?'):
        found = want
    else:
        all_on(want, False)
        say('', 'Step 2: looking for swapped wires. I try the other five orders of CLK, DIN and CS.')
        names = ('CLK', 'DIN', 'CS')
        orders = ((0, 2, 1), (1, 0, 2), (2, 1, 0), (1, 2, 0), (2, 0, 1))
        for n, o in enumerate(orders):
            order = (want[o[0]], want[o[1]], want[o[2]])
            all_on(order, True)
            if ask('  Try %d of 5: all 64 LEDs lit now?' % (n + 1)):
                found = order
                break
            all_on(order, False)
    if not found:
        say('', 'RESULT: the matrix stays dark in every order, so it is not swapped wires. Check, most likely first:',
            '  1. Power. The MAX7219 needs 5 V on its VCC pin, not 3V3: on 3V3 it stays dark or flickers.',
            '     With a multimeter: 4.5 to 5.2 V between the module\'s VCC and GND pins.',
            '  2. The right end of the module. It has two rows of five pins: the wires go on the IN side',
            '     (its middle pin is marked DIN), not the OUT side (marked DOUT).',
            '  3. A level shifter (a 74HCT125 or 74AHCT125 chip between the board and the module): it needs power',
            '     too. Its pin 14 to 5 V, pin 7 to GND, and the enable pins 1, 4, 10 and 13 to GND. Without power',
            '     it passes nothing on, and the matrix stays dark with every wire in the right place.',
            '  4. Header pins that are not soldered, or a loose jumper wire: test 9 (find a pin) proves each one.',
            '  5. The LED block pushed into its socket the wrong way round: pull it gently, turn it half a turn.')
        return
    if found != want:
        say('', 'RESULT: found it. The wires are in another order than listed:')
        for i, name in enumerate(('CLK', 'DIN', 'CS')):
            if found[i] != want[i]:
                say('  the module\'s %s wire sits on %s (the list says %s)' % (name, pin(found[i]), pin(want[i])))
        say('  Either move those wires to the listed pins, or keep them and change the numbers:',
            '  in config.py on the board, under PINS, set',
            "      'mx_clk': %d," % found[0], "      'mx_din': %d," % found[1], "      'mx_cs': %d," % found[2],
            '  then restart the robot.', '')
    all_on(found, False)
    say('Step 3: which way up? An arrow, with one dot in a corner.')
    picture(found, (0b10011000, 0b00111100, 0b01111110, 0b00011000, 0b00011000, 0b00011000, 0b00011000, 0b00000000))
    if ask('Does the arrow point UP, with the single dot at the top LEFT?'):
        say('', 'RESULT: the matrix works and is the right way up.')
    else:
        say('', 'RESULT: the matrix works, but it is mounted turned or mirrored. No need to re-solder:',
            '  on the portal\'s Face & chest page, under the chest, set "Turned" (90, 180 or 270 degrees) and',
            '  "Mirrored" until the preview matches. The arrow\'s direction now tells you how far it is turned.')
    time.sleep(3)
    picture(found, bytes(8))


def ws2812():
    import neopixel
    n = PINS['np_pin']
    say('Pins from ' + FROM + ':', '  panel DIN -> board %s' % pin(n), '  panel 5V -> 5 V, panel GND -> GND', '')
    np = neopixel.NeoPixel(Pin(n), 64)
    for colour, name in (((24, 0, 0), 'RED'), ((0, 24, 0), 'GREEN'), ((0, 0, 24), 'BLUE')):
        say('  all 64 lights dim ' + name)
        for i in range(64):
            np[i] = colour
        np.write()
        time.sleep_ms(1200)
    for i in range(64):
        np[i] = (0, 0, 0)
    np[0] = (24, 24, 24)
    np.write()
    if not ask('Did the whole panel turn red, green and blue, and is one white light on now?'):
        say('', 'RESULT: the panel does not follow. Check, most likely first:',
            '  1. The wire goes to the panel\'s DIN (data IN) corner, not DOUT.',
            '  2. 5 V and GND reach the panel (it draws more than a 3V3 pin can give).',
            '  3. Some panels ignore a 3.3 V signal: a level shifter (74AHCT125) on the data wire fixes that.',
            '  4. Wrong colours but the right lights: the panel is fine, tell me (GRB and RGB panels differ).')
        return
    say('', 'RESULT: the panel works. The white light marks its first LED, which should be at the top left.',
        '  If it is elsewhere, set "Turned" and "Mirrored" under the chest on the portal\'s Face & chest page;',
        '  if every second row runs backwards, switch on "Zig-zag" there.')
    time.sleep(3)
    np[0] = (0, 0, 0)
    np.write()


if kind == 'ws2812':
    ws2812()
else:
    max7219()
