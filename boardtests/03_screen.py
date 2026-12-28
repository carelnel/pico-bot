# Pico-Bot board test 3: the face screen (GC9A01).
# Backlight, colours at full and at low speed, and then a hunt for two swapped wires: it finds
# out which two, and tells you the two numbers to change if you would rather not re-solder.
#
# Run it from Thonny. Nothing is saved on the board:
#   1. Press the red Stop button, so the robot's own program pauses.
#   2. File > New, paste this whole file, and press the green Run button (F5).
#   3. Answer in the Shell at the bottom: y and Enter for yes, Enter alone for no.

import time

import micropython
from machine import Pin, SPI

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


say('', 'Pico-Bot board test 3: the face screen (GC9A01).', 'Pins from ' + FROM + ':')
WIRES = (('lcd_sck', 'SCL (also printed SCK or CLK)'), ('lcd_mosi', 'SDA (also printed MOSI or DIN)'), ('lcd_cs', 'CS'),
         ('lcd_dc', 'DC'), ('lcd_rst', 'RST (also printed RES)'), ('lcd_bl', 'BL (also printed BLK)'))
for key, label in WIRES:
    say('  screen %-32s -> board %s' % (label, pin(key)))
say('  screen VCC -> 3V3, screen GND -> GND', '')

BAUD = getattr(config, 'LCD_BAUD', 40000000) if config else 40000000
MADCTL = getattr(config, 'LCD_MADCTL', 0x08) if config else 0x08

# The screen's start-up commands, the same ones the robot sends (firmware/gc9a01.py).
INIT = (
    (0xEF, b''), (0xEB, b'\x14'), (0xFE, b''), (0xEF, b''), (0xEB, b'\x14'),
    (0x84, b'\x40'), (0x85, b'\xff'), (0x86, b'\xff'), (0x87, b'\xff'), (0x88, b'\x0a'),
    (0x89, b'\x21'), (0x8A, b'\x00'), (0x8B, b'\x80'), (0x8C, b'\x01'), (0x8D, b'\x01'),
    (0x8E, b'\xff'), (0x8F, b'\xff'), (0xB6, b'\x00\x20'), (0x3A, b'\x05'),
    (0x90, b'\x08\x08\x08\x08'), (0xBD, b'\x06'), (0xBC, b'\x00'), (0xFF, b'\x60\x01\x04'),
    (0xC3, b'\x13'), (0xC4, b'\x13'), (0xC9, b'\x22'), (0xBE, b'\x11'), (0xE1, b'\x10\x0e'),
    (0xDF, b'\x21\x0c\x02'), (0xF0, b'\x45\x09\x08\x08\x26\x2a'), (0xF1, b'\x43\x70\x72\x36\x37\x6f'),
    (0xF2, b'\x45\x09\x08\x08\x26\x2a'), (0xF3, b'\x43\x70\x72\x36\x37\x6f'), (0xED, b'\x1b\x0b'),
    (0xAE, b'\x77'), (0xCD, b'\x63'), (0x70, b'\x07\x07\x04\x0e\x0f\x09\x07\x08\x03'), (0xE8, b'\x34'),
    (0x62, b'\x18\x0d\x71\xed\x70\x70\x18\x0f\x71\xef\x70\x70'),
    (0x63, b'\x18\x11\x71\xf1\x70\x70\x18\x13\x71\xf3\x70\x70'),
    (0x64, b'\x28\x29\xf1\x01\xf1\x00\x07'),
    (0x66, b'\x3c\x00\xcd\x67\x45\x45\x10\x00\x00\x00'),
    (0x67, b'\x00\x3c\x00\x00\x00\x01\x54\x10\x32\x98'),
    (0x74, b'\x10\x85\x80\x00\x00\x4e\x00'), (0x98, b'\x3e\x07'), (0x35, b''), (0x21, b''),
)


@micropython.native
def _clock_out(sck, mosi, data):
    for b in data:
        for _ in range(8):
            mosi(b & 0x80)
            sck(1)
            sck(0)
            b <<= 1


class SlowWire:
    """Sends bytes by switching two ordinary pins by hand: slow, but any two pins will do."""

    def __init__(self, sck, mosi):
        self.sck = Pin(sck, Pin.OUT, value=0)
        self.mosi = Pin(mosi, Pin.OUT, value=0)

    def write(self, data):
        _clock_out(self.sck, self.mosi, data)


class Screen:
    def __init__(self, bus, cs, dc, rst):
        self.bus = bus
        self.cs = Pin(cs, Pin.OUT, value=1)
        self.dc = Pin(dc, Pin.OUT, value=0)
        self.rst = Pin(rst, Pin.OUT, value=1)
        time.sleep_ms(10)
        self.rst(0)
        time.sleep_ms(10)
        self.rst(1)
        time.sleep_ms(120)
        for cmd, data in INIT:
            self.cmd(cmd, data)
        self.cmd(0x36, bytes([MADCTL]))
        self.cmd(0x11)
        time.sleep_ms(120)
        self.cmd(0x29)
        time.sleep_ms(20)

    def cmd(self, cmd, data=b''):
        self.cs(0)
        self.dc(0)
        self.bus.write(bytes([cmd]))
        if data:
            self.dc(1)
            self.bus.write(data)
        self.cs(1)

    def box(self, x, y, w, h, rgb):
        """A filled box; rgb is (red, green, blue), each 0 to 255."""
        c = ((rgb[0] & 0xF8) << 8) | ((rgb[1] & 0xFC) << 3) | (rgb[2] >> 3)
        row = bytes([c >> 8, c & 0xFF]) * w
        self.cmd(0x2A, bytes([x >> 8, x & 0xFF, (x + w - 1) >> 8, (x + w - 1) & 0xFF]))
        self.cmd(0x2B, bytes([y >> 8, y & 0xFF, (y + h - 1) >> 8, (y + h - 1) & 0xFF]))
        self.cs(0)
        self.dc(0)
        self.bus.write(b'\x2c')
        self.dc(1)
        for _ in range(h):
            self.bus.write(row)
        self.cs(1)


def fast_bus(baud):
    # miso=None matters on an ESP32-S3: left out, the bus takes a pin that belongs to the board's memory.
    return SPI(LCD_SPI_ID, baudrate=baud, polarity=0, phase=0, sck=Pin(PINS['lcd_sck']), mosi=Pin(PINS['lcd_mosi']), miso=None)


def colours(baud):
    bus = fast_bus(baud)
    try:
        screen = Screen(bus, PINS['lcd_cs'], PINS['lcd_dc'], PINS['lcd_rst'])
        for name, rgb in (('RED', (255, 0, 0)), ('GREEN', (0, 255, 0)), ('BLUE', (0, 0, 255))):
            say('  the whole screen is now ' + name)
            screen.box(0, 0, 240, 240, rgb)
            time.sleep_ms(1300)
        screen.box(0, 0, 240, 240, (0, 0, 0))
        screen.box(90, 90, 60, 60, (255, 255, 255))
    finally:
        try:
            bus.deinit()
        except Exception:
            pass


def checklist():
    say('',
        'What to check, most likely first:',
        '  1. Are the header pins SOLDERED to the screen and to the board? Pins that are only pushed through',
        '     the holes touch now and then at best. Every pin needs its own small shiny cone of solder.',
        '     Test 9 (find a pin) proves each pin and wire in a minute.',
        '  2. Screen VCC on 3V3 and GND on GND? With power and the backlight wire off, nothing shows.',
        '  3. Each wire on the pin listed at the top. The names differ per screen: SCL = SCK = CLK,',
        '     SDA = MOSI = DIN, RES = RST, BLK = BL.',
        '  4. Jumper wires that slide on loosely: push them home, or swap one for another.',
        '  5. A FireBeetle with a screen on its own display connector AND one on these pins: unplug one.')


# --- 1: the backlight -------------------------------------------------------------------
bl = PINS.get('lcd_bl', -1)
glow = True
if bl is not None and bl >= 0:
    light = Pin(bl, Pin.OUT)
    say('Step 1: the backlight. Watch the screen: it should glow grey and go dark, three times.')
    for _ in range(3):
        light(1)
        time.sleep_ms(700)
        light(0)
        time.sleep_ms(700)
    light(1)
    if ask('Did the glow switch on and off?'):
        say('  Good: the screen has power and the BL wire is right.')
    elif ask('Is the screen glowing now (a dim grey that you see best in a dark room)?'):
        say('  It has power, but %s does not switch the light. Either the BL wire is on another pin, or this screen' % pin('lcd_bl'),
            '  has no BL pin and is always lit. Both are fine for now.')
    else:
        glow = False
        say('  No light at all: the screen has no power, or its BL wire does not reach %s.' % pin('lcd_bl'),
            '  A picture can\'t show without the light, so fix this first.')
        checklist()
else:
    say('Step 1 skipped: no backlight pin is set, so the screen should be glowing all the time.')

# --- 2: the way the robot drives it -------------------------------------------------------
done = False
if glow:
    say('', 'Step 2: colours, sent the way the robot sends them (%d MHz).' % (BAUD // 1000000))
    colours(BAUD)
    if ask('Did the screen turn red, then green, then blue, and end black with a white square in the middle?'):
        say('', 'RESULT: the screen works. If the robot\'s face still stays dark, the screen is not the cause:',
            '  run test 1 (it shows the robot\'s last crash) and test 10 (find the crash).')
        done = True
    elif ask('Did you see three colours, but in another order or the wrong ones (blue first, or yellow and cyan)?'):
        say('', 'RESULT: the screen works, with red and blue swapped. In config.py on the board set',
            '    LCD_MADCTL = 0x00',
            '  (Thonny: View > Files, double-click config.py, change the line, save, restart the robot).')
        done = True
    else:
        say('', 'Step 3: the same, ten times slower. Long or loose wires can\'t keep up at full speed.')
        colours(4000000)
        if ask('Did the colours show this time?'):
            say('', 'RESULT: the wires are right, but they are too long or too loose for full speed.',
                '  Shorten them (under 15 cm), or in config.py on the board set',
                '    LCD_BAUD = 20_000_000',
                '  and if speckles remain, 8_000_000. The face then draws a little slower.')
            done = True

# --- 3: are two wires swapped? ------------------------------------------------------------
if glow and not done:
    say('', 'Step 4: looking for swapped wires. I pretend two wires are swapped and draw a small coloured square.',
        'The rest of the screen may be speckled or black. Each try takes a few seconds.')
    keys = ('lcd_sck', 'lcd_mosi', 'lcd_cs', 'lcd_dc', 'lcd_rst')
    label = {'lcd_sck': 'SCL', 'lcd_mosi': 'SDA', 'lcd_cs': 'CS', 'lcd_dc': 'DC', 'lcd_rst': 'RST'}
    tries = [(None, None)]
    for i in range(len(keys)):
        for j in range(i + 1, len(keys)):
            tries.append((keys[i], keys[j]))
    shades = ((255, 255, 255), (255, 0, 0), (0, 255, 0), (0, 0, 255), (255, 255, 0), (255, 0, 255), (0, 255, 255),
              (255, 128, 0), (128, 0, 255), (0, 128, 255), (128, 255, 0))
    for n, (a, b) in enumerate(tries):
        p = dict((k, PINS[k]) for k in keys)
        if a:
            p[a], p[b] = p[b], p[a]
        say('  Try %d of %d: %s' % (n + 1, len(tries), 'the wires as listed, sent slowly' if not a else 'as if %s and %s were swapped' % (label[a], label[b])))
        try:
            screen = Screen(SlowWire(p['lcd_sck'], p['lcd_mosi']), p['lcd_cs'], p['lcd_dc'], p['lcd_rst'])
            screen.box(90, 90, 60, 60, shades[n])
        except Exception as e:
            say('    (this board can\'t try that one: %s)' % e)
            continue
        if not ask('    A coloured square in the middle?'):
            continue
        if not a:
            say('', 'RESULT: the wires are right, but the fast way of sending does not work on these pins.',
                '  On a Pico, the screen\'s SCL must be on GP10 or GP14 and its SDA on GP11 or GP15.',
                '  On another board, check LCD_SPI_ID in config.py (%d here).' % LCD_SPI_ID)
        else:
            say('', 'RESULT: found it. The screen\'s %s and %s wires are swapped.' % (label[a], label[b]),
                '  Its %s wire sits on %s and its %s wire on %s.' % (label[a], pin(PINS[b]), label[b], pin(PINS[a])),
                '  Either swap those two wires on the board, or leave them and swap the two numbers:',
                '  in config.py on the board, under PINS, set',
                "      '%s': %d," % (a, PINS[b]),
                "      '%s': %d," % (b, PINS[a]),
                '  then restart the robot.')
        done = True
        break
    if not done:
        say('', 'RESULT: no picture in any order, so this is not two swapped wires.')
        checklist()
