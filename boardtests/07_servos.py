# Pico-Bot board test 7: the arm servos.
# Moves each arm a little and asks which one moved.
#
# Run it from Thonny. Nothing is saved on the board:
#   1. Press the red Stop button, so the robot's own program pauses.
#   2. File > New, paste this whole file, and press the green Run button (F5).
#   3. Answer in the Shell at the bottom: y and Enter for yes, Enter alone for no.

import time

from machine import PWM, Pin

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


say('', 'Pico-Bot board test 7: the arm servos.', 'Pins from ' + FROM + ':',
    '  left arm servo signal (orange or yellow wire)  -> board %s' % pin('servo_left'),
    '  right arm servo signal (orange or yellow wire) -> board %s' % pin('servo_right'),
    '  both: red wire -> 5 V, brown or black wire -> GND', '',
    'Keep fingers and wires clear of the arms.', '')


def sweep(n):
    servo = PWM(Pin(n))
    servo.freq(50)
    try:
        for angle in (90, 60, 120, 90):
            servo.duty_ns(int(500000 + angle * 2000000 / 180))
            time.sleep_ms(600)
    finally:
        servo.duty_ns(0)     # let go, so it doesn't hum
        time.sleep_ms(100)
        servo.deinit()


results = {}
for key, name in (('servo_left', 'LEFT'), ('servo_right', 'RIGHT')):
    say('Moving the %s arm (the robot\'s own %s) a little each way...' % (name, name.lower()))
    sweep(PINS[key])
    answer = input('  Which arm moved? Type l (left), r (right) or n (none), then Enter: ').strip().lower()[:1]
    results[key] = answer

say('')
left, right = results['servo_left'], results['servo_right']
if left == 'l' and right == 'r':
    say('RESULT: both arms work and are on the right pins. How far they swing is set on the portal\'s',
        '  Face & chest page (arm positions), not here.')
elif left == 'r' and right == 'l':
    say('RESULT: both arms work, but left and right are swapped. Either swap the two servo plugs, or change',
        '  the numbers in config.py on the board, under PINS:',
        "      'servo_left': %d," % PINS['servo_right'], "      'servo_right': %d," % PINS['servo_left'])
else:
    for key, name in (('servo_left', 'left'), ('servo_right', 'right')):
        if results[key] == 'n' or results[key] == '':
            say('The %s arm did not move. Its signal wire should be on %s.' % (name, pin(key)))
    say('RESULT: check, most likely first:',
        '  1. The plug the right way round: brown or black to GND, red in the middle to 5 V, orange or yellow',
        '     to the signal pin. Turned around, nothing happens (and nothing breaks).',
        '  2. Red on 5 V, not 3V3: on 3V3 a servo twitches or does nothing.',
        '  3. Did the board restart or Thonny lose it when the arm tried to move? The power supply dips:',
        '     use a 5 V 2 A supply and put a 470 to 1000 uF capacitor across 5 V and GND near the servos.',
        '  4. On a FireBeetle: is the camera ribbon unplugged? The camera shares these pins.',
        '  5. A humming servo that does not turn is blocked: free the arm, or the horn is on too tight.')
