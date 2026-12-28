# Pico-Bot board test 9: find a pin.
# Touch a wire from GND to any pin, or to the far end of any wire, and it names the pin. Proves
# that header pins are soldered and that a wire is whole and in the right hole.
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


say('', 'Pico-Bot board test 9: find a pin. Proves that a header pin is soldered and a wire is whole.', '',
    'Take one loose jumper wire. Hold one end on a GND pin of the board (or on the metal of the USB plug).',
    'Touch the other end to:',
    '  - the top of a header pin on the board: I name the pin, so you know it is soldered and which one it is;',
    '  - the far end of a wire that is plugged into the board (at the screen, the matrix, ...): I name the pin',
    '    it comes from, so you know the wire is whole and where it goes.',
    'No name appears? Then that pin is not soldered, or that wire is broken or in the wrong hole.',
    '', 'Unplug the parts\' power first if you can: a connected part may hold its wire low by itself.',
    'I listen for 90 seconds. Press Ctrl+C (or Thonny\'s Stop) to end sooner.', '')

role = {}
for key, n in PINS.items():
    if n is not None and n >= 0:
        role.setdefault(n, []).append(key)

pins = []
for n in HEADER:
    try:
        pins.append((n, Pin(n, Pin.IN, Pin.PULL_UP)))
    except Exception as e:
        say('  (%s can\'t be tested: %s)' % (pin(n), e))
time.sleep_ms(50)

held = [n for n, p in pins if p.value() == 0]
if held:
    say('Already low before you touched anything (a connected part holds them, or they touch GND):')
    for n in held:
        say('  %s%s' % (pin(n), '   used for ' + ', '.join(role[n]) if n in role else ''))
    say('I ignore those until they let go.', '')

low = dict((n, n in held) for n, p in pins)
count = 0
end = time.ticks_add(time.ticks_ms(), 90000)
try:
    while time.ticks_diff(end, time.ticks_ms()) > 0:
        for n, p in pins:
            v = p.value() == 0
            if v and not low[n]:
                time.sleep_ms(15)             # a real touch lasts; a crackle doesn't
                if p.value() == 0:
                    count += 1
                    say('  -> %s%s' % (pin(n), '   (the robot uses it for ' + ', '.join(role[n]) + ')' if n in role else '   (not used by the robot)'))
                    low[n] = True
            elif not v and low[n]:
                low[n] = False
        time.sleep_ms(10)
except KeyboardInterrupt:
    pass

say('', 'RESULT: %d touches named.' % count,
    'Every pin of the header answering means the board\'s header is soldered well. A pin that never answers',
    'needs its solder joint redone: heat the pin and the ring around it together for two seconds, then feed',
    'in solder until it forms a small shiny cone.')
