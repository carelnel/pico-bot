# A pretend `machine` for running the robot's firmware under MicroPython's unix port (see
# tests/firmware/README.md). It models what the firmware relies on, including the ways the real
# chips are awkward: a screen that only accepts pixels inside its 240 x 240, a speaker that plays in
# real time and drops what is still waiting when it is switched off, and restarts that end the run.
import io
from array import array
import os
import time

# Which chip to behave like: the reset reasons differ (an ESP32 has no way to tell machine.reset()
# from a crash: both are HARD_RESET; a Pico only knows "power" and "watchdog").
PLATFORM = os.getenv('BENCH_PLATFORM') or 'esp32'
PWRON_RESET = 1
WDT_RESET = 3
if PLATFORM == 'esp32':
    HARD_RESET = 2
    DEEPSLEEP_RESET = 4
    SOFT_RESET = 5

started = time.ticks_ms()       # when the board got power
log = []            # things a test may want to look at: ('reset',), ('pwm', pin, ns), ...


class Reset(BaseException):
    """machine.reset(): on a board nothing comes after it. The runner turns it into exit code 42."""


class Panic(BaseException):
    """The chip itself fell over (a bad pin, no power): exit code 99, nothing gets tidied up."""


def reset():
    log.append(('reset',))
    raise Reset()


def panic():
    raise Panic()


def reset_cause():
    return int(os.getenv('BENCH_RESET_CAUSE') or PWRON_RESET)


def unique_id():
    return b'\xbe\x4c\x00\x01'


def freq(*a):
    return 240000000


def disable_irq():
    return 0


def enable_irq(state):
    pass


# --- pins ------------------------------------------------------------------------------------

pins = {}
# Pins that restart a real board the moment something else takes them (flash, PSRAM, USB).
FORBIDDEN = tuple(range(26, 38)) + (19, 20) if PLATFORM == 'esp32' else (23, 24, 25, 29)
# A test can add pins that take this particular board down (BENCH_BAD_PINS=45,46).
FORBIDDEN += tuple(int(x) for x in (os.getenv('BENCH_BAD_PINS') or '').split(',') if x)


class Pin:
    IN = 1
    OUT = 3
    PULL_UP = 2
    PULL_DOWN = 1
    IRQ_RISING = 1
    IRQ_FALLING = 2

    def __new__(cls, n, *a, **k):
        if n in pins:
            return pins[n]
        self = super().__new__(cls)
        pins[n] = self
        self.n = n
        self.level = 0
        self.handler = None
        self.mode = None
        return self

    def __init__(self, n, mode=None, pull=None, value=None):
        if n in FORBIDDEN and os.getenv('BENCH_STRICT_PINS') != '0':
            panic()
        if mode is not None:
            self.mode = mode
            if mode == Pin.IN:
                self.level = 1 if pull == Pin.PULL_UP else 0 if pull == Pin.PULL_DOWN else self.level
                if n in held:
                    self.level = held[n]
        if value is not None:
            self.level = value

    def value(self, v=None):
        if v is None:
            if plan:
                _due()      # a press that was planned for this moment has happened by now
            if self.mode == Pin.IN:
                if self.n in answering:
                    return answering[self.n]()
                for a, b in bridged:
                    if self.n in (a, b):
                        other = pins.get(b if self.n == a else a)
                        if other and other.mode == Pin.OUT:
                            return other.level
            return self.level
        self.level = 1 if v else 0

    __call__ = value

    def irq(self, handler=None, trigger=3):
        self.handler = handler

    def init(self, mode=None, pull=None, value=None):
        self.__init__(self.n, mode, pull, value)


answering = {}      # {pin number: what it reads, asked every time}: a chip that sends something back
bridged = []        # [(pin, pin)]: wires that touch each other
held = {}   # what the outside world puts on an input pin: {pin number: level}


plan = []   # [(when in ticks_ms, pin, level)]: presses that happen while the robot is busy speaking


def later(ms, n, level):
    plan.append((time.ticks_add(time.ticks_ms(), ms), n, level))


def _due():
    # On a slow computer a press can come late, with its release already due as well. A finger still
    # stays on for as long as was planned, so what follows moves along by as much. (That also keeps
    # the press's own interrupt, which reads the pin and so comes by here, from finding the release.)
    while plan:
        item = min(plan, key=lambda p: time.ticks_diff(p[0], plan[0][0]))
        late = time.ticks_diff(time.ticks_ms(), item[0])
        if late < 0:
            return
        plan.remove(item)
        plan[:] = [(time.ticks_add(at, late), n, level) for at, n, level in plan]
        set_pin(item[1], item[2])


def set_pin(n, level):
    """The test presses a button, turns the knob, walks past the sensor."""
    held[n] = level
    p = pins.get(n)
    if p and p.level != level:
        p.level = level
        if p.handler:
            p.handler(p)


class PWM:
    def __init__(self, pin, freq=None, **k):
        if str(pin.n) in (os.getenv('BENCH_PWM_FAILS') or '').split(','):
            raise ValueError('out of PWM channels')
        self.pin = pin
        self.ns = 0
        self.u16 = 0

    def freq(self, f=None):
        pass

    def duty_ns(self, ns=None):
        if ns is None:
            return self.ns
        self.ns = ns
        log.append(('pwm', self.pin.n, ns, time.ticks_ms()))

    def duty_u16(self, v=None):
        if v is None:
            return self.u16
        self.u16 = v

    def deinit(self):
        pass


class ADC:
    def __init__(self, *a):
        pass

    def read_u16(self):
        return 14000


class RTC:
    last = None

    def datetime(self, t=None):
        if t is None:
            return time.localtime()
        RTC.last = t


class I2C:
    def __init__(self, *a, **k):
        pass

    reads = 0

    def readfrom_mem(self, addr, reg, n):
        I2C.reads += 1
        # BENCH_I2C_SLOW=50: nothing is on the wires, and every question takes that long to give up.
        slow = int(os.getenv('BENCH_I2C_SLOW') or 0)
        if slow:
            time.sleep_ms(slow)
            raise OSError(116)
        raise OSError(19)

    def scan(self):
        return []


class Timer:
    def __init__(self, *a, **k):
        pass

    def init(self, *a, **k):
        pass

    def deinit(self):
        pass


# --- the screen ------------------------------------------------------------------------------

class Screen:
    """What a GC9A01 would be showing: follows the window and pixel commands sent over SPI."""

    def __init__(self):
        self.px = bytearray(240 * 240 * 2)
        self.cmd = None
        self.args = bytearray()
        self.win = [0, 239, 0, 239]
        self.at = 0
        self.bytes = 0          # pixel bytes sent: at 40 MHz, 5000 of them take a millisecond
        self.errors = []
        self.on = False
        self.count_only = False     # for measuring memory: check and count what is sent, keep no picture

    def command(self, c):
        self.cmd = c
        self.args = bytearray()
        if c == 0x2C:
            self.at = 0
        elif c == 0x29:
            self.on = True

    def data(self, buf):
        c = self.cmd
        if c == 0x2A or c == 0x2B:
            self.args.extend(buf)
            if len(self.args) == 4:
                a = self.args
                lo, hi = (a[0] << 8) | a[1], (a[2] << 8) | a[3]
                if lo > hi or hi > 239:
                    self.errors.append('window %s %d..%d' % ('x' if c == 0x2A else 'y', lo, hi))
                    lo, hi = min(lo, 239), min(max(lo, hi), 239)
                if c == 0x2A:
                    self.win[0], self.win[1] = lo, hi
                else:
                    self.win[2], self.win[3] = lo, hi
        elif c == 0x2C:
            x0, x1, y0, y1 = self.win
            w = (x1 - x0 + 1) * 2
            total = w * (y1 - y0 + 1)
            n = len(buf)
            self.bytes += n
            if self.at + n > total:
                self.errors.append('%d bytes too many for a %d x %d window' % (self.at + n - total, w // 2, y1 - y0 + 1))
                n = total - self.at
            if self.count_only:
                self.at += n
                return
            src = memoryview(buf)
            done = 0
            while done < n:
                row, col = divmod(self.at, w)
                take = min(w - col, n - done)
                start = ((y0 + row) * 240 + x0) * 2 + col
                self.px[start:start + take] = src[done:done + take]
                done += take
                self.at += take

    def save(self, path):
        """A PPM picture of the screen (convert to PNG outside)."""
        out = bytearray(240 * 240 * 3)
        px = self.px
        for i in range(240 * 240):
            c = (px[2 * i] << 8) | px[2 * i + 1]
            out[3 * i] = (c >> 8) & 0xF8
            out[3 * i + 1] = (c >> 3) & 0xFC
            out[3 * i + 2] = (c << 3) & 0xF8
        with open(path, 'wb') as f:
            f.write(b'P6 240 240 255\n')
            f.write(out)

    def lit(self):
        """How many pixels differ from the top-left one: a quick "is anything drawn"."""
        px = self.px
        a, b = px[0], px[1]
        n = 0
        for i in range(0, len(px), 2):
            if px[i] != a or px[i + 1] != b:
                n += 1
        return n


screen = Screen()


class SPI:
    def __init__(self, bus, baudrate=1000000, polarity=0, phase=0, sck=None, mosi=None, miso=0, **k):
        if miso is not None and PLATFORM == 'esp32':
            panic()     # the default MISO of SPI(2) is an octal PSRAM pin
        self.dc = None

    def write(self, buf):
        if self.dc is None:
            import config
            self.dc = pins[config.PINS['lcd_dc']]
        if self.dc.level:
            screen.data(buf)
        else:
            for c in buf:
                screen.command(c)


# --- sound -----------------------------------------------------------------------------------

class Sound:
    """What went to the speaker, and what the microphone 'hears'."""
    written = 0         # bytes handed to the speaker
    played = 0          # bytes that had time to come out before it was switched off
    opens = 0
    tone = 440          # Hz the microphone hears; 0 = silence (a mic that isn't wired up)
    mic_reads = 0
    hears = None        # (sck, ws, sd): an amplifier and speaker on these pins, which the microphone hears
    whine = False       # that speaker makes one steady sound whenever it is on, whatever it is sent
    airborne = []       # what is on its way out of that speaker: (from ms, to ms, samples)
    fail = None         # an exception to raise when a part is opened (a wrong pin)
    busy = set()


sound = Sound


class I2S(io.IOBase):
    RX = 0
    TX = 1
    MONO = 0
    STEREO = 1

    def __init__(self, bus, sck=None, ws=None, sd=None, mode=0, bits=16, format=0, rate=16000, ibuf=8192):
        if Sound.fail:
            raise Sound.fail
        if bus in Sound.busy:
            raise OSError('I2S %d is in use' % bus)
        Sound.busy.add(bus)
        self.bus = bus
        self.mode = mode
        self.rate = rate
        self.width = bits // 8
        self.ibuf = ibuf
        self.queue = []         # (bytes, ) waiting in the speaker's buffer, with when they start playing
        self.free_at = time.ticks_ms()
        self.phase = 0
        self.last = time.ticks_ms()
        self.audible = mode == I2S.TX and Sound.hears == (sck and sck.n, ws and ws.n, sd and sd.n)
        if mode == I2S.TX:
            Sound.opens += 1
            Sound.airborne = []

    # speaker: plays in real time; write() only waits while the buffer is full
    def write(self, buf):
        _due()
        n = len(buf) * (2 if isinstance(buf, array) else 1)     # (an array counts samples, not bytes)
        ms = n * 1000 // (self.rate * self.width)
        now = time.ticks_ms()
        if time.ticks_diff(self.free_at, now) < 0:
            self.free_at = now
        ahead = time.ticks_diff(self.free_at, now)
        room_ms = self.ibuf * 1000 // (self.rate * self.width)
        if ahead + ms > room_ms:
            time.sleep_ms(ahead + ms - room_ms)
        if self.audible:
            Sound.airborne.append((self.free_at, time.ticks_add(self.free_at, ms), array('h', buf)))
            del Sound.airborne[:-12]
        self.free_at = time.ticks_add(self.free_at, ms)
        Sound.written += n
        self.sent = getattr(self, 'sent', 0) + n
        return n

    # microphone: a tone (or silence), as 24 bits in the top of 32
    def readinto(self, buf):
        n = len(buf) // 4
        due = time.ticks_add(self.last, n * 1000 // self.rate)
        wait = time.ticks_diff(due, time.ticks_ms())
        if wait > 0:
            time.sleep_ms(wait)
        self.last = time.ticks_ms() if wait < -200 else due
        Sound.mic_reads += 1
        mv = memoryview(buf)
        if Sound.airborne and Sound.tone:
            # What the robot's own speaker plays right now, over a room that is never quite silent.
            now = time.ticks_add(time.ticks_ms(), -n * 500 // self.rate)      # (halfway through what was recorded)
            for since, till, samples in Sound.airborne:
                if time.ticks_diff(now, since) >= 0 and time.ticks_diff(till, now) > 0:
                    for i in range(n):
                        v = 16384 + (samples[i % len(samples)] >> 3) + ((i * 7919) % 61)
                        mv[4 * i] = 0
                        mv[4 * i + 1] = (v << 6) & 0xFF
                        mv[4 * i + 2] = (v >> 2) & 0xFF
                        mv[4 * i + 3] = (v >> 10) & 0xFF
                    return len(buf)
        if Sound.tone:
            top = 0x18000000 if Sound.whine and 1 in Sound.busy else 0x10000000 if not Sound.whine else 0x00180000
            period = max(2, self.rate // Sound.tone)
            for i in range(n):
                # a square-ish wave, always positive so the 64-bit test machine reads it like the chip
                v = top if (self.phase + i) % period < period // 2 else 0x00100000
                mv[4 * i] = v & 0xFF
                mv[4 * i + 1] = (v >> 8) & 0xFF
                mv[4 * i + 2] = (v >> 16) & 0xFF
                mv[4 * i + 3] = (v >> 24) & 0xFF
            self.phase += n
        else:
            for i in range(len(buf)):
                mv[i] = 0
        return len(buf)

    def ioctl(self, req, arg):
        if req == 3:    # poll: always something to read, always room to write
            return arg & 5
        return -1       # (anything else, such as "which file are you?": not known here)

    def deinit(self):
        Sound.busy.discard(self.bus)
        if self.mode == I2S.TX:
            # What was still waiting in the buffer never comes out.
            unplayed_ms = max(0, time.ticks_diff(self.free_at, time.ticks_ms()))
            unplayed = min(getattr(self, 'sent', 0), unplayed_ms * self.rate * self.width // 1000)
            Sound.played += getattr(self, 'sent', 0) - unplayed
            self.sent = 0
