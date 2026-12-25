# Runs the board tests (boardtests/*.py) against a pretend board: a model of the screen, the
# matrix, the amplifier, the microphone and the servos, wired up right or deliberately wrong, and a
# pretend person who answers each question by looking at what the models show.
#
#   python3 tests/boardtests_sim.py              # every case; exits 1 when one fails
#   python3 tests/boardtests_sim.py screen -v    # only cases whose name has "screen", with the output
#
# Also runs under MicroPython's unix port (micropython tests/boardtests_sim.py), which is how to check
# that a test uses nothing MicroPython lacks.
import gc
import os
import sys
import time

MP = sys.implementation.name == 'micropython'
HERE = __file__.rsplit('/', 1)[0] if '/' in __file__ else '.'
TESTS = HERE + '/../boardtests'

# The FireBeetle's standard wiring: what the tests assume when there is no config.py.
STANDARD = {'lcd_sck': 17, 'lcd_mosi': 15, 'lcd_cs': 18, 'lcd_dc': 3, 'lcd_rst': 38, 'lcd_bl': 21,
            'mx_clk': 12, 'mx_din': 11, 'mx_cs': 10, 'np_pin': 11, 'mic_sck': 13, 'mic_ws': 14, 'mic_sd': 16,
            'amp_bclk': 9, 'amp_lrc': 4, 'amp_din': 5, 'servo_left': 7, 'servo_right': 8, 'talk_button': 0}


class World:
    """What is really soldered where, and what each part has seen so far."""

    def __init__(self, wiring=None, **quirks):
        self.wires = dict(STANDARD)       # part's wire -> the board pin it really sits on
        self.wires.update(wiring or {})
        self.quirks = quirks              # screen_power, matrix_power, max_baud, bgr, rotated, ...
        self.level = {}                   # board pin -> 0 or 1
        self.listeners = {}               # board pin -> [function(level)]
        self.screen = Gc9a01(self)
        self.matrix = Max7219(self)
        self.bl_flips = 0
        self.servo_moves = {}             # board pin -> number of moves
        self.i2s_tx = []                  # (sck, ws, sd) of every amplifier bus opened
        self.listen(self.wires['lcd_bl'], self._backlight)

    def listen(self, pin, fn):
        self.listeners.setdefault(pin, []).append(fn)

    def set(self, pin, level):
        level = 1 if level else 0
        if self.level.get(pin) == level:
            return
        self.level[pin] = level
        for fn in self.listeners.get(pin, ()):
            fn(level)

    def _backlight(self, level):
        self.bl_flips += 1


class Shifter:
    """A part that reads bits on a clock wire while its select wire is low."""

    def clock_edge(self, level):
        if level and self.selected():
            self.bit(self.world.level.get(self.data_pin, 0))


class Gc9a01(Shifter):
    def __init__(self, world):
        self.world = world
        w = world.wires
        self.data_pin = w['lcd_mosi']
        self.cs_pin, self.dc_pin, self.rst_pin, self.sck_pin = w['lcd_cs'], w['lcd_dc'], w['lcd_rst'], w['lcd_sck']
        world.listen(self.sck_pin, self.clock_edge)
        world.listen(self.rst_pin, self.reset_edge)
        self.reset()
        self.fills = []           # colours of whole-screen fills, in order
        self.square = None        # colour of a 60 x 60 box drawn since the last reset

    def reset(self):
        self.shift = 0
        self.count = 0
        self.cmd = None
        self.args = []
        self.awake = False
        self.on = False
        self.inited = False
        self.window = [0, 239, 0, 239]
        self.pixels = 0
        self.first = None
        self.square = None

    def reset_edge(self, level):
        if not level:
            self.reset()

    def selected(self):
        return self.world.level.get(self.cs_pin, 1) == 0

    def bit(self, b):
        self.shift = (self.shift << 1) | b
        self.count += 1
        if self.count == 8:
            self.byte(self.shift & 0xFF, self.world.level.get(self.dc_pin, 0))
            self.shift = 0
            self.count = 0

    def byte(self, value, is_data):
        if not is_data:
            self.finish()
            self.cmd = value
            self.args = []
            if value == 0x11:
                self.awake = True
            elif value == 0x29:
                self.on = True
            elif value == 0xEF:
                self.inited = True
        elif self.cmd == 0x2C:
            self.pixels += 1
            if self.first is None or len(self.first) < 2:
                self.first = (self.first or []) + [value]
        else:
            self.args.append(value)
            if self.cmd == 0x2A and len(self.args) == 4:
                self.window[0:2] = [self.args[0] << 8 | self.args[1], self.args[2] << 8 | self.args[3]]
            elif self.cmd == 0x2B and len(self.args) == 4:
                self.window[2:4] = [self.args[0] << 8 | self.args[1], self.args[2] << 8 | self.args[3]]

    def many(self, data):
        """A whole block of pixel data at once (the fast bus), which is all the same colour."""
        if self.cmd != 0x2C:
            for b in data:
                self.byte(b, 1)
            return
        if self.first is None or len(self.first) < 2:
            self.first = list(data[:2])
        self.pixels += len(data)

    def finish(self):
        """A drawing command just ended: note what it drew."""
        if self.cmd == 0x2C and self.first and self.showing():
            x0, x1, y0, y1 = self.window
            w, h = x1 - x0 + 1, y1 - y0 + 1
            c = self.first[0] << 8 | self.first[1]
            if self.pixels >= w * h * 2:
                if (w, h) == (240, 240):
                    self.fills.append(c)
                elif (w, h) == (60, 60):
                    self.square = c
        self.pixels = 0
        self.first = None

    def showing(self):
        return self.inited and self.awake and self.on and self.world.quirks.get('screen_power', True)


class Max7219(Shifter):
    def __init__(self, world):
        self.world = world
        w = world.wires
        self.data_pin, self.cs_pin, self.clk_pin = w['mx_din'], w['mx_cs'], w['mx_clk']
        world.listen(self.clk_pin, self.clock_edge)
        world.listen(self.cs_pin, self.latch)
        self.shift = 0
        self.lamp_test = False
        self.rows = [0] * 8
        self.on = False

    def selected(self):
        return self.world.level.get(self.cs_pin, 1) == 0

    def bit(self, b):
        self.shift = ((self.shift << 1) | b) & 0xFFFF

    def latch(self, level):
        if not level:
            return
        if not self.world.quirks.get('matrix_power', True):
            return
        reg, val = self.shift >> 8, self.shift & 0xFF
        if reg == 0x0F:
            self.lamp_test = bool(val & 1)
        elif reg == 0x0C:
            self.on = bool(val & 1)
        elif 1 <= reg <= 8:
            self.rows[reg - 1] = val

    def all_lit(self):
        return self.lamp_test and self.world.quirks.get('matrix_power', True)


WORLD = None


# --- the pretend `machine` module ---------------------------------------------------

class Pin:
    IN, OUT, PULL_UP, PULL_DOWN = 0, 1, 2, 3

    def __init__(self, n, mode=None, pull=None, value=None):
        self.n = n
        self.mode = mode
        self.pull = pull
        if mode == Pin.OUT and value is not None:
            WORLD.set(n, value)

    def value(self, v=None):
        if v is None:
            return self.read()
        WORLD.set(self.n, v)

    def __call__(self, v=None):
        if v is None:
            return self.read()
        WORLD.set(self.n, v)

    def read(self):
        script = WORLD.quirks.get('inputs', {})
        if self.n in script:
            return script[self.n](self)
        return 1 if self.pull == Pin.PULL_UP else 0


class SPI:
    def __init__(self, bus, baudrate=0, polarity=0, phase=0, sck=None, mosi=None, miso='unset'):
        if miso != None:    # noqa: E711 (the tests must pass miso=None; see firmware/picobot.py)
            raise ValueError('the screen bus was opened without miso=None, which resets an ESP32-S3')
        self.sck, self.mosi, self.baud = sck.n, mosi.n, baudrate

    def write(self, data):
        s = WORLD.screen
        if not (self.sck == s.sck_pin and self.mosi == s.data_pin and s.selected()):
            return
        if self.baud > WORLD.quirks.get('max_baud', 80000000):
            return        # wires too long for this speed: the screen sees rubbish
        if WORLD.level.get(s.dc_pin, 0) and s.cmd == 0x2C and len(data) > 8:
            s.many(data)
        else:
            for b in data:
                s.byte(b, WORLD.level.get(s.dc_pin, 0))

    def deinit(self):
        pass


class PWM:
    def __init__(self, pin, freq=0, duty_u16=0):
        self.pin = pin.n

    def freq(self, f=None):
        pass

    def duty_ns(self, ns):
        if ns:
            WORLD.servo_moves[self.pin] = WORLD.servo_moves.get(self.pin, 0) + 1

    def duty_u16(self, v):
        pass

    def deinit(self):
        pass


class I2S:
    RX, TX, MONO, STEREO = 0, 1, 0, 1

    def __init__(self, bus, sck=None, ws=None, sd=None, mode=0, bits=16, format=0, rate=16000, ibuf=0):
        self.pins = (sck.n, ws.n, sd.n)
        self.mode = mode
        self.n = 0
        w = WORLD.wires
        if mode == I2S.TX:
            WORLD.i2s_tx.append(self.pins)
            self.right = self.pins == (w['amp_bclk'], w['amp_lrc'], w['amp_din'])
        else:
            self.right = self.pins == (w['mic_sck'], w['mic_ws'], w['mic_sd'])

    def write(self, data):
        return len(data)

    def readinto(self, buf):
        loud = WORLD.quirks.get('mic_level', 3000) if self.right and WORLD.quirks.get('mic_power', True) else 0
        if loud and (self.n // 16000) % 2 == 0:
            loud = max(1, loud // 60)        # a quiet second, then a loud one
        for i in range(0, len(buf), 4):
            self.n += 1
            v = (loud << 15) * (1 if (self.n // 7) % 2 else -1) if loud else 0
            v &= 0xFFFFFFFF
            buf[i], buf[i + 1], buf[i + 2], buf[i + 3] = v & 0xFF, (v >> 8) & 0xFF, (v >> 16) & 0xFF, (v >> 24) & 0xFF
        return len(buf)

    def deinit(self):
        pass


class Machine:
    Pin, SPI, PWM, I2S = Pin, SPI, PWM, I2S
    PWRON_RESET, HARD_RESET, WDT_RESET, DEEPSLEEP_RESET, SOFT_RESET = 1, 2, 3, 4, 5

    @staticmethod
    def reset_cause():
        return 1


class Network:
    STA_IF = 0
    STAT_WRONG_PASSWORD, STAT_NO_AP_FOUND = 202, 201

    class WLAN:
        def __init__(self, which):
            self.up = False

        def active(self, on=None):
            return True

        def disconnect(self):
            self.up = False

        def scan(self):
            return WORLD.quirks.get('networks', [(b'Home', b'', 6, -52, 3, False), (b'Neighbour', b'', 11, -80, 3, False)])

        def connect(self, ssid, password):
            self.up = ssid == WORLD.quirks.get('ssid', 'Home') and password == WORLD.quirks.get('password', 'secret')
            self.bad = Network.STAT_NO_AP_FOUND if ssid != WORLD.quirks.get('ssid', 'Home') else Network.STAT_WRONG_PASSWORD

        def isconnected(self):
            return self.up

        def status(self):
            return 1010 if self.up else self.bad

        def ifconfig(self):
            return ('192.168.1.77', '255.255.255.0', '192.168.1.1', '192.168.1.1')


class NeoPixel:
    def __init__(self, pin, n):
        self.n = pin.n
        self.px = [(0, 0, 0)] * n

    def __setitem__(self, i, v):
        self.px[i] = v

    def write(self):
        WORLD.quirks['neo'] = (self.n, list(self.px))


class Module:
    pass


neopixel = Module()
neopixel.NeoPixel = NeoPixel


# --- the pretend person -------------------------------------------------------------

def answer(question):
    """What someone looking at the pretend parts would type."""
    q = question.lower()
    w, s, m = WORLD, WORLD.screen, WORLD.matrix
    yes = False
    if 'glow switch on and off' in q:
        yes = w.bl_flips >= 5 and w.quirks.get('screen_power', True)
    elif 'glowing now' in q:
        yes = w.quirks.get('screen_power', True)
    elif 'red, then green, then blue' in q:
        s.finish()
        yes = s.fills[-4:-1] == [0xF800, 0x07E0, 0x001F] and not w.quirks.get('bgr')
    elif 'another order' in q:
        s.finish()
        yes = s.fills[-4:-1] == [0xF800, 0x07E0, 0x001F] and bool(w.quirks.get('bgr'))
    elif 'colours show this time' in q:
        s.finish()
        yes = s.fills[-4:-1] == [0xF800, 0x07E0, 0x001F]
    elif 'coloured square' in q:
        s.finish()
        yes = s.square is not None and s.showing()
    elif '64 leds lit' in q:
        yes = m.all_lit()
    elif 'arrow point up' in q:
        yes = not w.quirks.get('rotated') and m.rows[0] == 0b10011000
    elif 'colour panel' in q:
        yes = bool(w.quirks.get('ws2812'))
    elif 'panel turn red' in q:
        yes = w.quirks.get('neo', (None,))[0] == w.wires['np_pin']
    elif 'notes going up' in q:
        yes = bool(w.i2s_tx) and w.i2s_tx[-1] == (w.wires['amp_bclk'], w.wires['amp_lrc'], w.wires['amp_din']) and w.quirks.get('amp_power', True)
    elif 'which arm moved' in q:
        moved = [k for k in ('servo_left', 'servo_right') if w.servo_moves.get(w.wires[k])]
        w.servo_moves.clear()
        reply = 'n' if not moved or not w.quirks.get('servo_power', True) else moved[0][6]
        print(question + reply)
        return reply
    elif 'name of your wi-fi' in q:
        print(question)
        return ''
    else:
        raise AssertionError('a question the pretend person has no answer for: ' + question)
    print(question + ('y' if yes else ''))
    return 'y' if yes else ''


# --- running one test ---------------------------------------------------------------

class Catcher:
    def __init__(self):
        self.lines = []

    def write(self, text):
        self.lines.append(text)

    def text(self):
        return ''.join(self.lines)


def run(test, wiring=None, config=None, **quirks):
    """Runs boardtests/<test>.py on a board wired as given; returns everything it printed."""
    global WORLD
    WORLD = World(wiring, **quirks)
    import builtins
    names = {'machine': Machine, 'network': Network, 'neopixel': neopixel}
    if config is not None:
        cfg = Module()
        for k, v in config.items():
            setattr(cfg, k, v)
        names['config'] = cfg
    else:
        sys.modules.pop('config', None)
    if not MP:
        mp = Module()
        mp.native = lambda f: f
        mp.viper = lambda f: f
        names['micropython'] = mp
    saved = {}
    for name, mod in names.items():
        saved[name] = sys.modules.get(name)
        sys.modules[name] = mod
    lines = []
    real_print, real_input = builtins.print, getattr(builtins, 'input', None)

    def fake_print(*args, **kw):
        lines.append(' '.join(str(a) for a in args))

    builtins.print = fake_print
    builtins.input = answer
    try:
        with open('%s/%s.py' % (TESTS, test)) as f:
            source = f.read()
        try:
            exec(compile(source, test + '.py', 'exec'), {'__name__': '__main__'})
        except SystemExit:
            pass
    finally:
        builtins.print = real_print
        builtins.input = real_input
        for name, mod in saved.items():
            if mod is None:
                sys.modules.pop(name, None)
            else:
                sys.modules[name] = mod
    return '\n'.join(lines)


def swapped(a, b):
    return {a: STANDARD[b], b: STANDARD[a]}


def setup_host():
    """Under ordinary Python: the handful of MicroPython names the tests use."""
    if MP:
        return
    start = time.time()
    time.sleep_ms = lambda ms: None                 # no need to really wait
    time.ticks_ms = lambda: int((time.time() - start) * 1000) + CLOCK[0]
    time.ticks_add = lambda a, b: a + b
    time.ticks_diff = lambda a, b: a - b
    real_sleep = time.sleep
    time.sleep = lambda s: None
    del real_sleep
    gc.mem_free = lambda: 8000000
    sys.implementation._machine = 'pretend board'
    sys.platform = 'esp32'
    sys.print_exception = lambda e, f=None: (f or sys.stdout).write('%s: %s\n' % (type(e).__name__, e))


CLOCK = [0]     # extra milliseconds, so that "watch for 40 seconds" loops end at once
CASES = []


def case(name):
    def add(fn):
        CASES.append((name, fn))
        return fn
    return add


def has(out, *needles):
    for n in needles:
        assert n in out, 'expected "%s" in:\n%s' % (n, out)


def hasnt(out, *needles):
    for n in needles:
        assert n not in out, 'did not expect "%s" in:\n%s' % (n, out)


# --- the cases ----------------------------------------------------------------------

@case('screen: wired right')
def _():
    out = run('03_screen')
    has(out, 'RESULT: the screen works.')
    hasnt(out, 'Step 4')


@case('screen: no power')
def _():
    out = run('03_screen', screen_power=False)
    has(out, 'No light at all', 'SOLDERED')
    hasnt(out, 'Step 2')


@case('screen: red and blue swapped')
def _():
    has(run('03_screen', bgr=True), 'LCD_MADCTL = 0x00')


@case('screen: wires too long for full speed')
def _():
    has(run('03_screen', max_baud=8000000), 'LCD_BAUD = 20_000_000')


@case('screen: every pair of swapped wires is found and named')
def _():
    keys = ('lcd_sck', 'lcd_mosi', 'lcd_cs', 'lcd_dc', 'lcd_rst')
    label = {'lcd_sck': 'SCL', 'lcd_mosi': 'SDA', 'lcd_cs': 'CS', 'lcd_dc': 'DC', 'lcd_rst': 'RST'}
    for i in range(len(keys)):
        for j in range(i + 1, len(keys)):
            a, b = keys[i], keys[j]
            out = run('03_screen', swapped(a, b))
            has(out, 'RESULT: found it. The screen\'s %s and %s wires are swapped.' % (label[a], label[b]),
                "'%s': %d," % (a, STANDARD[b]), "'%s': %d," % (b, STANDARD[a]))


@case('screen: the numbers it suggests really fix it')
def _():
    wiring = swapped('lcd_cs', 'lcd_dc')
    fixed = dict(STANDARD)
    fixed.update(wiring)
    out = run('03_screen', wiring, config={'PINS': fixed})
    has(out, 'config.py on the board', 'RESULT: the screen works.')


@case('screen: a wire that goes nowhere')
def _():
    out = run('03_screen', {'lcd_mosi': 40})
    has(out, 'RESULT: no picture in any order', 'SOLDERED')


@case('matrix: wired right')
def _():
    out = run('04_matrix')
    has(out, 'RESULT: the matrix works and is the right way up.')
    hasnt(out, 'Step 2')


@case('matrix: CLK and CS swapped (what happened to Carel)')
def _():
    out = run('04_matrix', swapped('mx_clk', 'mx_cs'))
    has(out, 'RESULT: found it.', 'the module\'s CLK wire sits on IO10 (A4)', 'the module\'s CS wire sits on IO12 (D12)',
        "'mx_clk': 10,", "'mx_cs': 12,")


@case('matrix: every other wrong order is found')
def _():
    k = ('mx_clk', 'mx_din', 'mx_cs')
    p = [STANDARD[x] for x in k]
    for o in ((0, 2, 1), (1, 0, 2), (1, 2, 0), (2, 0, 1)):
        wiring = {k[0]: p[o[0]], k[1]: p[o[1]], k[2]: p[o[2]]}
        out = run('04_matrix', wiring)
        has(out, 'RESULT: found it.', "'mx_clk': %d," % wiring['mx_clk'], "'mx_din': %d," % wiring['mx_din'], "'mx_cs': %d," % wiring['mx_cs'])


@case('matrix: level shifter without power')
def _():
    out = run('04_matrix', matrix_power=False)
    has(out, 'stays dark in every order', 'level shifter', 'pin 14 to 5 V')


@case('matrix: mounted turned')
def _():
    has(run('04_matrix', rotated=True), 'mounted turned or mirrored', 'Face & chest')


@case('matrix: colour panel')
def _():
    has(run('04_matrix', ws2812=True), 'RESULT: the panel works.')
    has(run('04_matrix', {'np_pin': 33}, ws2812=True), 'RESULT: the panel does not follow.')


@case('speaker: wired right, swapped, and dead')
def _():
    has(run('05_speaker'), 'RESULT: the speaker works.')
    out = run('05_speaker', swapped('amp_bclk', 'amp_din'))
    has(out, 'RESULT: found it.', "'amp_bclk': 5,", "'amp_din': 9,")
    has(run('05_speaker', amp_power=False), 'RESULT: no sound in any order')


@case('microphone: wired right, swapped, quiet, and dead')
def _():
    has(run('06_mic'), 'RESULT: the microphone works')
    out = run('06_mic', swapped('mic_ws', 'mic_sd'))
    has(out, 'RESULT: found it.', "'mic_ws': 16,", "'mic_sd': 14,")
    has(run('06_mic', mic_power=False), 'RESULT: the microphone sends nothing', '5 V destroys')
    has(run('06_mic', mic_level=40), 'very little')
    has(run('06_mic', mic_level=40000), 'too sensitive')


@case('servos: right, swapped, and one dead')
def _():
    has(run('07_servos'), 'RESULT: both arms work and are on the right pins.')
    has(run('07_servos', swapped('servo_left', 'servo_right')), 'left and right are swapped', "'servo_left': 8,")
    has(run('07_servos', {'servo_right': 33}), 'The right arm did not move.')
    hasnt(run('07_servos', {'servo_right': 33}), 'The left arm did not move.')


@case('inputs: a pressed button and a turned knob are reported')
def _():
    presses = {'n': 0}

    def button(pin):
        presses['n'] += 1
        CLOCK[0] += 400              # every look at the button moves the clock on, so 40 s pass at once
        return 0 if 20 < presses['n'] < 40 else 1

    turn = {'n': 0}
    gray = ((1, 1), (0, 1), (0, 0), (1, 0), (1, 1))

    def clk(pin):
        turn['n'] += 1
        return gray[min(4, turn['n'] // 8)][0]

    def dt(pin):
        return gray[min(4, turn['n'] // 8)][1]

    out = run('08_inputs', inputs={0: button, 6: clk, 47: dt})
    has(out, 'the talk button: PRESSED', 'the talk button: let go', 'the knob: one click', 'RESULT:')
    has(out, 'shares IO1 (SDA) with the presence sensor')


@case('inputs: the touch buttons, one of them resting the wrong way round')
def _():
    looks = {'n': 0}

    def touched(pin):
        looks['n'] += 1
        CLOCK[0] += 400
        return 1 if 20 < looks['n'] < 40 else 0

    out = run('08_inputs', inputs={0: lambda pin: 1, 43: touched, 44: lambda pin: 1})
    has(out, 'the left touch button: TOUCHED', 'the left touch button: let go', 'the right touch button shares IO0 (D9) with the talk button',
        'It reads as touched already', 'switch "rests high" on for it')


@case('find a pin: names a touched pin and what the robot uses it for')
def _():
    looks = {'n': 0}

    def touched(pin):
        looks['n'] += 1
        CLOCK[0] += 300
        return 0 if 30 < looks['n'] < 60 else 1

    out = run('09_find_pin', inputs={12: touched, 44: lambda pin: 0})
    has(out, '-> IO12 (D12)   (the robot uses it for mx_clk)', 'Already low', 'IO44 (RX)', 'RESULT: 1 touches named.')


@case('board: reports missing files and too little memory')
def _():
    out = run('01_board')
    has(out, 'RESULT')
    if not MP:
        has(out, 'PSRAM) is in use')
        gc.mem_free = lambda: 300000
        try:
            has(run('01_board'), 'SPIRAM_OCT')
        finally:
            gc.mem_free = lambda: 8000000


@case('wifi: a misspelt name, a wrong password, and a server that is not there')
def _():
    base = {'WIFI_SSID': 'Home', 'WIFI_PASSWORD': 'secret', 'SERVER_URL': 'http://127.0.0.1:9', 'PINS': {}}
    out = run('02_wifi', config=dict(base, WIFI_SSID='home'))
    has(out, 'NOT in the list', 'But "Home" is', 'could not join')
    has(run('02_wifi', config=dict(base, WIFI_PASSWORD='wrong')), 'the password is wrong')
    has(run('02_wifi', config=base), 'Connected.', 'did not answer')
    has(run('02_wifi', networks=[]), 'No network was found at all', 'stopped before connecting')


def main():
    setup_host()
    wanted = [a for a in sys.argv[1:] if not a.startswith('-')]
    verbose = '-v' in sys.argv
    failed = 0
    for name, fn in CASES:
        if wanted and not any(w in name for w in wanted):
            continue
        CLOCK[0] = 0
        try:
            fn()
            print('ok    ' + name)
        except Exception as e:
            failed += 1
            print('FAIL  ' + name)
            if MP:
                sys.print_exception(e)
            else:
                import traceback
                traceback.print_exc()
    if failed:
        print('%d failed' % failed)
        sys.exit(1)
    print('all board test cases pass (%s)' % ('MicroPython' if MP else 'Python'))


main()
