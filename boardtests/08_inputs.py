# Pico-Bot board test 8: talk button, touch buttons, touch pad, volume knob, presence sensor.
# Prints every change for 40 seconds while you press, touch, turn and walk about.
#
# Run it from Thonny. Nothing is saved on the board:
#   1. Press the red Stop button, so the robot's own program pauses.
#   2. File > New, paste this whole file, and press the green Run button (F5).
#   3. Answer in the Shell at the bottom: y and Enter for yes, Enter alone for no.

import sys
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


say('', 'Pico-Bot board test 8: buttons, touch, the volume knob and the presence sensor.', '',
    'For 40 seconds I print every change. Press the talk button and the three touch buttons, touch the head, turn and press the knob,',
    'walk away from the sensor and come back. Parts you have not fitted simply stay quiet.', '')

watch = []      # (name, read function, words for 0 and 1)


def add(name, key, pull, off, on):
    n = PINS.get(key, -1)
    if n is None or n < 0:
        return None
    for w in watch:
        if w[4] == n:
            say('  (%s shares %s with %s: only fit one of them there)' % (name, pin(n), w[0]))
            return None
    try:
        p = Pin(n, Pin.IN, pull) if pull is not None else Pin(n, Pin.IN)
    except Exception as e:
        say('  %s on %s can\'t be read: %s' % (name, pin(n), e))
        return None
    watch.append((name, p.value, off, on, n))
    say('  watching %-28s on %s' % (name, pin(n)))
    return p


talk = PINS.get('talk_button', -1)
if talk is not None and talk >= 0:
    add('the talk button', 'talk_button', Pin.PULL_UP, 'PRESSED', 'let go')
elif sys.platform == 'rp2':
    import rp2
    watch.append(('the BOOTSEL (talk) button', rp2.bootsel_button, 'let go', 'PRESSED', -1))
    say('  watching the BOOTSEL (talk) button')
add('the knob\'s push button (SW)', 'enc_sw', Pin.PULL_UP, 'PRESSED', 'let go')
clk = add('the knob\'s CLK', 'enc_clk', Pin.PULL_UP, '0', '1')
dt = add('the knob\'s DT', 'enc_dt', Pin.PULL_UP, '0', '1')
add('the presence sensor (OUT)', 'presence_pin', Pin.PULL_DOWN, 'nobody there', 'SOMEONE THERE')

# The three touch buttons on the base. Most rest low; one with its AHLB pad bridged, or a plain
# button to GND, rests high: how each is now is taken as "nobody is touching it".
high = getattr(config, 'BUTTONS_HIGH', ()) if config else ()
for name in ('left', 'center', 'right'):
    n = PINS.get('btn_' + name, -1)
    if n is None or n < 0:
        continue
    if n == talk:
        say('  (the %s touch button shares %s with the talk button: either one shows as the talk button)' % (name, pin(n)))
        continue
    up = name in high or n == 0
    p = add('the %s touch button' % name, 'btn_' + name, Pin.PULL_UP if up else Pin.PULL_DOWN, 'TOUCHED' if up else 'let go', 'let go' if up else 'TOUCHED')
    if p and p.value() != (1 if up else 0):
        say('    It reads as touched already. If nothing touches it, it rests %s: bridge or open its AHLB pad,' % ('low' if up else 'high'),
            '    or switch "rests high" %s for it in the portal.' % ('off' if up else 'on'))
add('the touch pad (OUT)', 'touch_pin', Pin.PULL_DOWN, 'not touched', 'TOUCHED')
say('')

last = [w[1]() for w in watch]
seen = [False] * len(watch)
turns = 0
state = (clk.value() << 1 | dt.value()) if clk and dt else 0
STEP = (0, -1, 1, 0, 1, 0, 0, -1, -1, 0, 0, 1, 0, 1, -1, 0)
end = time.ticks_add(time.ticks_ms(), 40000)
while time.ticks_diff(end, time.ticks_ms()) > 0:
    for i, w in enumerate(watch):
        v = w[1]()
        if v != last[i]:
            last[i] = v
            seen[i] = True
            if not w[0].startswith('the knob\'s CLK') and not w[0].startswith('the knob\'s DT'):
                say('  %s: %s' % (w[0], w[3] if v else w[2]))
    if clk and dt:
        now = clk.value() << 1 | dt.value()
        if now != state:
            turns += STEP[state << 2 | now]
            state = now
            if now == 3 and turns:
                say('  the knob: one click %s' % ('clockwise (louder)' if turns > 0 else 'anticlockwise (quieter)'))
                turns = 0
    time.sleep_ms(2)

say('', 'RESULT:')
for i, w in enumerate(watch):
    if w[0].startswith('the knob\'s CLK') or w[0].startswith('the knob\'s DT'):
        if not seen[i]:
            say('  %s never changed. If you turned the knob: that wire does not reach %s, or the knob has no power' % (w[0], pin(w[4])),
                '    (its + pin goes to 3V3, GND to GND).')
        continue
    say('  %-30s %s' % (w[0] + ':', 'works' if seen[i] else 'never changed (not fitted, not used, or not connected)'))
say('',
    'Notes: a knob that counts the wrong way round has CLK and DT swapped: swap the two wires, or tick',
    '"reversed" for it on the robot\'s page in the portal. A presence sensor (RD-04) needs a few seconds after',
    'power-on, keeps saying "someone" for a while after you leave, and sees through thin walls and desks.')
