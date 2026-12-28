# Pico-Bot board test 5: the speaker (MAX98357A amplifier).
# Plays four rising notes, and on an ESP32-S3 tries every order of the three wires.
#
# Run it from Thonny. Nothing is saved on the board:
#   1. Press the red Stop button, so the robot's own program pauses.
#   2. File > New, paste this whole file, and press the green Run button (F5).
#   3. Answer in the Shell at the bottom: y and Enter for yes, Enter alone for no.

import math
import sys
import time

from machine import I2S, Pin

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


say('', 'Pico-Bot board test 5: the speaker (MAX98357A amplifier).', 'Pins from ' + FROM + ':',
    '  amplifier BCLK -> board %s' % pin('amp_bclk'),
    '  amplifier LRC  -> board %s' % pin('amp_lrc'),
    '  amplifier DIN  -> board %s' % pin('amp_din'),
    '  amplifier Vin -> 5 V, GND -> GND, speaker on the two screw terminals (+ and -)', '')

RATE = 16000


def tune(volume):
    notes = (523, 659, 784, 1047)
    out = bytearray()
    for f in notes:
        n = RATE // 5
        for i in range(n):
            fade = min(1.0, i / 200, (n - i) / 200)
            v = int(volume * fade * math.sin(2 * math.pi * f * i / RATE))
            out.append(v & 0xFF)
            out.append((v >> 8) & 0xFF)
    return out


def play(bclk, lrc, din, sound):
    amp = I2S(1, sck=Pin(bclk), ws=Pin(lrc), sd=Pin(din), mode=I2S.TX, bits=16, format=I2S.MONO, rate=RATE, ibuf=8192)
    try:
        amp.write(sound)
        amp.write(bytes(3200))   # a little silence, so the last note isn't cut off
        time.sleep_ms(300)
    finally:
        amp.deinit()


def checklist():
    say('  1. Amplifier Vin on 5 V (it works on 3V3, but much quieter) and GND on GND.',
        '  2. The speaker on the amplifier\'s two output terminals only. Neither speaker wire goes to GND.',
        '  3. The SD pin left unconnected (or tied to Vin). SD tied to GND switches the amplifier off.',
        '  4. Header pins on the amplifier that are not soldered: test 9 (find a pin) proves each wire.',
        '  5. On a FireBeetle: is the camera ribbon unplugged? The camera shares these pins.')


sound = tune(9000)
want = (PINS['amp_bclk'], PINS['amp_lrc'], PINS['amp_din'])
say('Step 1: four rising notes, with the wires as listed.')
found = None
try:
    play(want[0], want[1], want[2], sound)
    if ask('Did you hear four notes going up?'):
        found = want
except Exception as e:
    say('  The board refused these pins: %s' % e)
    if sys.platform == 'rp2':
        say('  On a Pico, LRC must be on the pin right after BCLK (BCLK on GP20 means LRC on GP21).')

if not found and sys.platform != 'rp2':
    say('', 'Step 2: looking for swapped wires. I try the other five orders of BCLK, LRC and DIN.')
    for n, o in enumerate(((0, 2, 1), (1, 0, 2), (2, 1, 0), (1, 2, 0), (2, 0, 1))):
        order = (want[o[0]], want[o[1]], want[o[2]])
        try:
            play(order[0], order[1], order[2], sound)
        except Exception as e:
            say('  Try %d of 5 can\'t be done on these pins (%s)' % (n + 1, e))
            continue
        if ask('  Try %d of 5: four clear notes going up?' % (n + 1)):
            found = order
            break

say('')
if not found:
    say('RESULT: no sound in any order, so it is not swapped wires. Check, most likely first:')
    checklist()
elif found != want:
    say('RESULT: found it. The wires are in another order than listed:')
    for i, name in enumerate(('BCLK', 'LRC', 'DIN')):
        if found[i] != want[i]:
            say('  the amplifier\'s %s wire sits on %s (the list says %s)' % (name, pin(found[i]), pin(want[i])))
    say('  Either move those wires, or keep them and change the numbers in config.py on the board, under PINS:',
        "      'amp_bclk': %d," % found[0], "      'amp_lrc': %d," % found[1], "      'amp_din': %d," % found[2])
else:
    say('RESULT: the speaker works. Too quiet? Check that Vin is on 5 V. Crackling or the board restarting on',
        '  loud sounds? The power supply is too weak: use a 5 V 2 A supply, not a computer\'s USB port.')
