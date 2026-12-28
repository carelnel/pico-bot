# Pico-Bot board test 10: find the crash.
# Starts the robot one part at a time, writing each step to diag.log first, so that even a
# board that drops off USB leaves a note of the step that did it.
#
# Run it from Thonny. Nothing is saved on the board:
#   1. Press the red Stop button, so the robot's own program pauses.
#   2. File > New, paste this whole file, and press the green Run button (F5).
#   3. Answer in the Shell at the bottom: y and Enter for yes, Enter alone for no.

import gc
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


say('', 'Pico-Bot board test 10: find the crash. Needs the robot\'s files on the board.', '',
    'I start the robot one part at a time and write each step to diag.log BEFORE trying it. If the board',
    'drops off USB or restarts, reconnect (Stop/Restart in Thonny) and type:',
    '    print(open(\'diag.log\').read())',
    'The last line there is the step that knocked it over.', '')

if config is None:
    say('RESULT: config.py is not on the board. Copy the robot\'s files first (Build & flash, step 4).')
    raise SystemExit


def step(msg):
    gc.collect()
    line = '%6d ms  %s  (free %d)' % (time.ticks_ms(), msg, gc.mem_free())
    print(line)
    with open('diag.log', 'a') as f:
        f.write(line + '\n')
    time.sleep_ms(300)   # time for USB to send the line before the next try


with open('diag.log', 'w') as f:
    f.write('reset cause %s, %s\n' % (machine.reset_cause(), sys.implementation))

P = config.PINS
try:
    step('1 load the robot\'s modules (gc9a01, face, chest, net)')
    import gc9a01
    import face
    import chest
    import net
    step('2 the screen\'s bus: SPI(%d) on %s and %s' % (config.LCD_SPI_ID, pin('lcd_sck'), pin('lcd_mosi')))
    # miso=None matters on an ESP32-S3: left out, the bus takes a pin that belongs to the board's memory.
    spi = machine.SPI(config.LCD_SPI_ID, baudrate=config.LCD_BAUD, polarity=0, phase=0,
                      sck=machine.Pin(P['lcd_sck']), mosi=machine.Pin(P['lcd_mosi']), miso=None)
    step('3 the screen itself (GC9A01)')
    d = gc9a01.GC9A01(spi, P['lcd_cs'], P['lcd_dc'], P['lcd_rst'], P.get('lcd_bl', -1), config.LCD_MADCTL)
    d.fill(0)
    step('4 a face')
    f = face.Face(d, config.DEFAULTS['face'], config.NEURAL_SIZE)
    f.set('happy')
    for _ in range(20):
        f.tick()
        time.sleep_ms(20)
    step('5 the chest matrix (%s)' % config.MATRIX)
    if config.MATRIX == 'max7219':
        chest.Max7219(P['mx_clk'], P['mx_din'], P['mx_cs'])
    elif config.MATRIX == 'ws2812':
        chest.NeoMatrix(P['np_pin'])
    del f, d, spi
    gc.collect()
    step('6 the whole robot (screen, chest, sound, servos, touch, knob, sensor)')
    import picobot
    r = picobot.Robot()
    step('7 the power-on show')
    import startup
    startup.play(r, r.cfg.get('startup'))
    step('8 Wi-Fi on')
    import network
    w = network.WLAN(network.STA_IF)
    w.active(True)
    step('9 join "%s"' % config.WIFI_SSID)
    if config.WIFI_SSID:
        w.connect(config.WIFI_SSID, config.WIFI_PASSWORD)
        for _ in range(150):
            if w.isconnected():
                break
            time.sleep_ms(100)
        step('10 joined: %s' % (w.isconnected(),))
    step('ALL STEPS PASSED')
    say('', 'RESULT: every part starts. If the robot still stops, type "import main" here: it then runs with its',
        'log in this Shell, and the last lines before it stops say why.')
except Exception as e:
    sys.print_exception(e)
    with open('diag.log', 'a') as f:
        sys.print_exception(e, f)
    say('', 'RESULT: it failed at the last numbered step above, with the error shown. The same lines are in',
        'diag.log. A MemoryError on an ESP32-S3 means the plain MicroPython build is on it (run test 1); an',
        'ImportError means a file is missing (run test 1); anything else usually names a pin that is used twice.')
