# Pico-Bot board test 1: is the board alive?
# MicroPython version, memory (is the PSRAM build on?), storage, which of the robot's files
# are there, the robot's last crash, and a blinking light.
#
# Run it from Thonny. Nothing is saved on the board:
#   1. Press the red Stop button, so the robot's own program pauses.
#   2. File > New, paste this whole file, and press the green Run button (F5).
#   3. Answer in the Shell at the bottom: y and Enter for yes, Enter alone for no.

import gc
import os
import sys
import time

import machine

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


say('', 'Pico-Bot board test 1: is the board alive?', '')
problems = []

# --- MicroPython itself
version = sys.implementation.version
say('MicroPython %d.%d.%d on %s' % (version[0], version[1], version[2], sys.implementation._machine))
if tuple(version[:2]) < (1, 22):
    problems.append('MicroPython is older than 1.22. Install a newer one (Build & flash, step 2).')

# --- memory
gc.collect()
free = gc.mem_free()
say('Memory free: %d KB' % (free // 1024))
if sys.platform == 'esp32':
    if free > 2000000:
        say('  The 8 MB of extra memory (PSRAM) is in use. Good.')
    else:
        problems.append('Only %d KB of memory: the plain ESP32-S3 build of MicroPython is on this board, which '
                        'ignores its 8 MB of PSRAM. Flash the SPIRAM_OCT build instead (Build & flash, step 2). '
                        'The robot runs out of memory without it.' % (free // 1024))
elif free < 100000:
    problems.append('Very little memory is free. Unplug the board, plug it in again and run this test first.')

# --- storage
try:
    s = os.statvfs('/')
    say('Storage free: %d KB of %d KB' % (s[0] * s[3] // 1024, s[0] * s[2] // 1024))
    if s[0] * s[3] < 150000:
        problems.append('The board\'s storage is nearly full. Delete files you don\'t need in Thonny\'s Files view '
                        '(error.old.log, diag.log, old .py files).')
except Exception as e:
    say('Storage: could not be read (%s)' % e)

# --- why it last started
try:
    cause = machine.reset_cause()
    names = {}
    for name in ('PWRON_RESET', 'HARD_RESET', 'WDT_RESET', 'DEEPSLEEP_RESET', 'SOFT_RESET'):
        if hasattr(machine, name):
            names[getattr(machine, name)] = name
    say('Last start: %s' % names.get(cause, cause))
except Exception:
    pass

# --- the robot's files
have = set(os.listdir())
missing = [f for f in FILES if f not in have]
if len(missing) == len(FILES):
    say('The robot\'s files are not on the board yet. That is fine for these tests;',
        'copy them when the parts work (Build & flash, step 4).')
elif missing:
    problems.append('These robot files are missing from the board: %s. Upload the whole unzipped folder again '
                    '(Build & flash, step 4).' % ', '.join(missing))
else:
    say('All %d robot files are on the board.' % len(FILES))
    try:
        import version as v
        say('  Program version: %s' % v.VERSION)
    except Exception:
        pass
if config:
    say('  config.py: board %s, Wi-Fi "%s", server %s' % (getattr(config, 'BOARD', '?'), getattr(config, 'WIFI_SSID', ''), getattr(config, 'SERVER_URL', '?')))

# --- crashes the robot wrote down
if 'boot_fails' in have:
    try:
        n = int(open('boot_fails').read() or 0)
        if n >= 3:
            problems.append('The robot crashed %d times in a row and stopped starting by itself. The reason is in '
                            'error.log (below). After fixing it, type: import main' % n)
    except Exception:
        pass
if 'error.log' in have:
    say('', 'The end of error.log (the robot\'s last crash):')
    try:
        text = open('error.log').read()
        for line in text.split('\n')[-12:]:
            say('    ' + line)
    except Exception as e:
        say('    could not be read: %s' % e)

# --- a light to look at
try:
    if sys.platform == 'rp2':
        led = machine.Pin('LED', machine.Pin.OUT)
        where = 'the green light next to the USB plug'
    else:
        led = machine.Pin(PINS.get('lcd_bl', 21), machine.Pin.OUT)
        where = 'the small green light on the board (and the screen\'s backlight, when it is wired)'
    say('', 'Blinking %s five times...' % where)
    for _ in range(5):
        led.value(1)
        time.sleep_ms(300)
        led.value(0)
        time.sleep_ms(300)
except Exception as e:
    say('No light to blink here (%s).' % e)

say('')
if problems:
    say('RESULT: %d thing(s) to fix:' % len(problems))
    for p in problems:
        say('  - ' + p)
else:
    say('RESULT: the board is fine. Next: test 2 (Wi-Fi) or the test for the part that misbehaves.')
