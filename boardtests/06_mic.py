# Pico-Bot board test 6: the microphone (INMP441).
# A loudness bar for six seconds, a verdict on what it heard, and on an ESP32-S3 a hunt for
# swapped wires that needs no answers.
#
# Run it from Thonny. Nothing is saved on the board:
#   1. Press the red Stop button, so the robot's own program pauses.
#   2. File > New, paste this whole file, and press the green Run button (F5).
#   3. Answer in the Shell at the bottom: y and Enter for yes, Enter alone for no.

import struct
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


say('', 'Pico-Bot board test 6: the microphone (INMP441).', 'Pins from ' + FROM + ':',
    '  microphone SCK -> board %s' % pin('mic_sck'),
    '  microphone WS  -> board %s' % pin('mic_ws'),
    '  microphone SD  -> board %s' % pin('mic_sd'),
    '  microphone VDD -> 3V3 (never 5 V), GND -> GND, L/R -> GND', '')

RATE = 16000
SHIFT = getattr(config, 'MIC_SHIFT', 14) if config else 14


def listen(sck, ws, sd, ms):
    """Returns the loudness of each tenth of a second (0 to 32767), and how many readings were exactly zero or stuck."""
    mic = I2S(0, sck=Pin(sck), ws=Pin(ws), sd=Pin(sd), mode=I2S.RX, bits=32, format=I2S.MONO, rate=RATE, ibuf=16384)
    raw = bytearray(1600 * 4)
    levels = []
    zeros = 0
    stuck = 0
    total = 0
    try:
        mic.readinto(raw)   # the first block holds the switch-on click
        for _ in range(ms // 100):
            mic.readinto(raw)
            low, high = 0x7FFFFFFF, -0x80000000
            for i in range(0, len(raw), 16):   # every fourth reading is plenty
                v = struct.unpack_from('<i', raw, i)[0]
                total += 1
                if v == 0:
                    zeros += 1
                elif v == -1:
                    stuck += 1
                if v < low:
                    low = v
                if v > high:
                    high = v
            levels.append(min(32767, (high - low) >> (SHIFT + 1)))
            bar(levels[-1])
    finally:
        mic.deinit()
    return levels, zeros, stuck, total


def bar(level):
    if QUIET:
        return
    width = min(40, level * 40 // 12000)
    print('  |%s%s| %5d' % ('#' * width, ' ' * (40 - width), level))


def alive(result):
    levels, zeros, stuck, total = result
    return total and zeros + stuck < total * 0.9 and max(levels) > 3


want = (PINS['mic_sck'], PINS['mic_ws'], PINS['mic_sd'])
QUIET = False
say('Step 1: listening for 6 seconds. Talk, clap or tap the microphone, and watch the bar move.')
result = None
try:
    result = listen(want[0], want[1], want[2], 6000)
except Exception as e:
    say('  The board refused these pins: %s' % e)
    if sys.platform == 'rp2':
        say('  On a Pico, WS must be on the pin right after SCK (SCK on GP16 means WS on GP17).')

say('')
if result and alive(result):
    levels = result[0]
    loud, quiet = max(levels), min(levels)
    if loud < 150:
        say('RESULT: the microphone sends something, but very little (loudest %d). Was there any sound? If you' % loud,
            '  talked and it stayed this low: check that L/R goes to GND and VDD to 3V3, and that the small hole',
            '  on the microphone is not covered. Then make it more sensitive: MIC_SHIFT = %d in config.py.' % max(10, SHIFT - 2))
    elif quiet > 6000:
        say('RESULT: the microphone hears loud noise all the time (never below %d). Usual causes: the speaker or a' % quiet,
            '  servo wire right next to it, or L/R left unconnected. In a quiet room the bar should nearly empty.')
    elif loud > 30000:
        say('RESULT: the microphone works, and is set too sensitive (it hits the top). In config.py on the board',
            '  set MIC_SHIFT = %d (a higher number is quieter).' % min(18, SHIFT + 1))
    else:
        say('RESULT: the microphone works (quietest %d, loudest %d). If the robot still mishears you, speak from' % (quiet, loud),
            '  about half a metre, and try the Whisper model "small" on the portal\'s Voice page.')
else:
    found = None
    if sys.platform != 'rp2':
        say('Nothing sensible arrived. Step 2: looking for swapped wires (no need to answer anything).')
        QUIET = True
        for o in ((0, 2, 1), (1, 0, 2), (2, 1, 0), (1, 2, 0), (2, 0, 1)):
            order = (want[o[0]], want[o[1]], want[o[2]])
            try:
                if alive(listen(order[0], order[1], order[2], 400)):
                    found = order
                    break
            except Exception:
                pass
    if found:
        say('RESULT: found it. The wires are in another order than listed:')
        for i, name in enumerate(('SCK', 'WS', 'SD')):
            if found[i] != want[i]:
                say('  the microphone\'s %s wire sits on %s (the list says %s)' % (name, pin(found[i]), pin(want[i])))
        say('  Either move those wires, or keep them and change the numbers in config.py on the board, under PINS:',
            "      'mic_sck': %d," % found[0], "      'mic_ws': %d," % found[1], "      'mic_sd': %d," % found[2])
    else:
        say('RESULT: the microphone sends nothing, in any order. Check, most likely first:',
            '  1. VDD on 3V3 and GND on GND. 5 V destroys an INMP441.',
            '  2. L/R connected to GND. Left loose, the microphone may answer on the other channel or not at all.',
            '  3. The six header pins soldered to the little round board: test 9 (find a pin) proves each wire.',
            '  4. SD is the data wire: it must reach %s.' % pin('mic_sd'))
