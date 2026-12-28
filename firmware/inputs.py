# Extra inputs a robot can have: a presence sensor (is somebody there?), a rotary knob (turn for
# volume, press to mute) and up to three touch buttons (single, double and triple taps, and holding).
# All are optional; picobot.py asks them a few times a second.
import time
from machine import Pin, disable_irq, enable_irq


def pins_in_use(config):
    """{pin number: what uses it} for the parts this robot was built with."""
    p = config.PINS
    groups = [('the screen', ('lcd_sck', 'lcd_mosi', 'lcd_cs', 'lcd_dc', 'lcd_rst', 'lcd_bl'))]
    if config.MATRIX == 'max7219':
        groups.append(('the chest lights', ('mx_clk', 'mx_din', 'mx_cs')))
    elif config.MATRIX == 'ws2812':
        groups.append(('the chest lights', ('np_pin',)))
    if config.AUDIO:
        groups.append(('the microphone', ('mic_sck', 'mic_ws', 'mic_sd')))
        groups.append(('the speaker', ('amp_bclk', 'amp_lrc', 'amp_din')))
    if config.SERVOS:
        groups.append(('the arms', ('servo_left', 'servo_right')))
    if config.TOUCH == 'pad':
        groups.append(('the touch pad', ('touch_pin',)))
    elif config.TOUCH == 'cst816s':
        groups.append(('the touch screen', ('touch_sda', 'touch_scl')))
    groups.append(('the talk button', ('talk_button',)))
    used = {}
    for what, keys in groups:
        for k in keys:
            n = p.get(k, -1)
            if n is not None and n >= 0:
                used[n] = what
    return used


# What the portal can switch on or off after the robot was built: (its name there, in config.py, the wires, the values).
SWITCHES = (('audio', 'AUDIO', ('mic_sck', 'mic_ws', 'mic_sd', 'amp_bclk', 'amp_lrc', 'amp_din'), (True, False)),
            ('servos', 'SERVOS', ('servo_left', 'servo_right'), (True, False)),
            ('matrix', 'MATRIX', {'max7219': ('mx_clk', 'mx_din', 'mx_cs'), 'ws2812': ('np_pin',)}, ('max7219', 'ws2812', 'none')),
            ('touch', 'TOUCH', {'pad': ('touch_pin',), 'cst816s': ('touch_sda', 'touch_scl')}, ('pad', 'cst816s', 'none')))


def switch(config, parts):
    """Parts switched on or off from the portal, kept in robot.json as [now, what config.py said then].
    When config.py says something else by now (it was made again), that is newer and counts."""
    if not hasattr(config, 'BUILT'):
        config.BUILT = {key: getattr(config, name, None) for key, name, _wires, _values in SWITCHES}
    for key, name, _wires, values in SWITCHES:
        v = parts.get(key)
        if isinstance(v, list) and len(v) == 2 and v[0] in values and v[1] == config.BUILT[key]:
            setattr(config, name, v[0])


def switch_trouble(config, asked, fitted):
    """Why the parts in `asked` can't be switched on, or None: their wires have pins of their own in
    config.py, and something that was fitted since may be on one of them."""
    taken = pins_in_use(config)
    for key, what in (('presence_pin', 'the presence sensor'), ('enc_clk', 'the knob'), ('enc_dt', 'the knob'), ('enc_sw', 'the knob'),
                      ('btn_left', 'the left touch button'), ('btn_center', 'the center touch button'), ('btn_right', 'the right touch button')):
        n = fitted.get(key, -1)
        if n is not None and n >= 0:
            taken[n] = what
    for key, name, wires, values in SWITCHES:
        if key not in asked:
            continue
        v = asked[key]
        if v not in values:
            return 'it does not know that part'
        now = getattr(config, name, None)
        if isinstance(wires, dict):
            old, wires = wires.get(now, ()), wires.get(v, ())
        else:
            old, wires = wires if now else (), wires if v else ()
        for k in old:       # (what makes way for it is no trouble)
            taken.pop(config.PINS.get(k, -1), None)
        for k in wires:
            n = config.PINS.get(k, -1)
            if n is None or n < 0:
                return 'its config.py has no pin for %s' % k
            if n in taken:
                return 'pin %d is already used by %s' % (n, taken[n])
    return None


def pin_trouble(n, taken, board=''):
    """Why a pin can't be given to a sensor or knob, or None when it can. Some pins belong to the
    board itself: taking one stops it dead (its memory, its USB port), at every start."""
    import sys
    if n in taken:
        return 'pin %d is already used by %s' % (n, taken[n])
    if sys.platform == 'rp2':
        if n in (23, 24, 25, 29):
            return 'pin %d belongs to the Wi-Fi chip' % n
        if n > 28:
            return 'there is no pin %d' % n
    elif sys.platform == 'esp32' or 's3' in board:
        if 26 <= n <= 37:
            return "pin %d belongs to the board's own memory" % n
        if n in (19, 20):
            return 'pin %d is the USB port' % n
        if n > 48:
            return 'there is no pin %d' % n
    return None


def button_trouble(n, high, taken, board=''):
    """The same for a touch button. It may sit on the talk button's pin (BOOT), and then stands in
    for it. On an ESP32 a low IO0 at power-on means "wait for new firmware", so there it has to rest high."""
    if n == 0 and not high and pin_trouble(26, {}, board):      # (pin 26: only trouble on an ESP32-S3)
        return 'pin 0 has to rest high, or the board would not start: make this button active low'
    if taken.get(n) == 'the talk button':
        return None if high else 'pin %d is the talk button, which rests high: make this button active low' % n
    return pin_trouble(n, taken, board)


class Presence:
    """A presence sensor's OUT pin: high while it sees someone. Made for the Ai-Thinker RD-04
    radar; an LD2410 or a PIR module's OUT pin behaves the same way."""

    def __init__(self, pin, settle_ms=4000):
        self.pin = Pin(pin, Pin.IN, Pin.PULL_DOWN)
        self.present = False
        self.since = time.ticks_ms()    # when `present` last changed
        self.settle_ms = settle_ms      # how long OUT must stay low before "nobody there"
        self._low_at = None

    def poll(self):
        """Returns 'arrived', 'left' or None."""
        now = time.ticks_ms()
        if self.pin.value():
            self._low_at = None
            if not self.present:
                self.present = True
                self.since = now
                return 'arrived'
        elif self.present:
            if self._low_at is None:
                self._low_at = now
            elif time.ticks_diff(now, self._low_at) > self.settle_ms:
                self.present = False
                self.since = now
                return 'left'
        return None

    def away_ms(self):
        """How long nobody has been there (0 while somebody is)."""
        if self.present:
            return 0
        away = time.ticks_diff(time.ticks_ms(), self.since)
        if away < 0:
            # Nobody for most of a week: the chip's clock has come round. Still "a long time".
            away = 1 << 28
            self.since = time.ticks_add(time.ticks_ms(), -away)
        return away


# What each change of the two knob pins means: +1 one way, -1 the other, 0 for a bounce.
_STEP = (0, -1, 1, 0, 1, 0, 0, -1, -1, 0, 0, 1, 0, 1, -1, 0)


class Knob:
    """A KY-040 style rotary encoder: CLK and DT for turning, SW for the push button.
    Wire its + to 3V3 (not 5 V) and GND to GND."""

    def __init__(self, clk, dt, sw=-1, per_click=4, reverse=False):
        self.clk = Pin(clk, Pin.IN, Pin.PULL_UP)
        self.dt = Pin(dt, Pin.IN, Pin.PULL_UP)
        self.sw = Pin(sw, Pin.IN, Pin.PULL_UP) if sw is not None and sw >= 0 else None
        self.per_click = per_click
        self.reverse = reverse
        self._last = (self.clk.value() << 1) | self.dt.value()
        self._count = 0
        self._down_at = None
        self._was_down = False
        edges = Pin.IRQ_RISING | Pin.IRQ_FALLING
        self.clk.irq(self._turned, edges)
        self.dt.irq(self._turned, edges)

    def _turned(self, _pin):
        now = (self.clk.value() << 1) | self.dt.value()
        self._count += _STEP[(self._last << 2) | now]
        self._last = now

    def take(self):
        """Clicks turned since the last call: positive is clockwise."""
        state = disable_irq()
        n = self._count
        per = self.per_click
        if self._last == 3:
            # Resting in a notch: round to whole clicks, what is left over was contact bounce.
            clicks = (n + per // 2) // per if n >= 0 else -((-n + per // 2) // per)
            self._count = 0
        else:
            clicks = n // per if n >= 0 else -((-n) // per)
            self._count = n - clicks * per
        enable_irq(state)
        return -clicks if self.reverse else clicks

    def button(self):
        """Returns 'press' (a short push, on letting go), 'hold' (held for most of a second) or None."""
        if not self.sw:
            return None
        now = time.ticks_ms()
        down = self.sw.value() == 0
        if down:
            if self._down_at is None:
                self._down_at = now
            elif self._down_at != -1 and time.ticks_diff(now, self._down_at) > 800:
                self._down_at = -1
                return 'hold'
            return None
        was = self._down_at
        self._down_at = None
        # Shorter than 30 ms is a bounce, not a finger.
        if was is not None and was != -1 and time.ticks_diff(now, was) > 30:
            return 'press'
        return None


class Button:
    """A touch button: a TTP223's I/O pin, or a plain push button to GND (that one rests high).
    Every change is noted the moment it happens, with its time, so quick taps are told apart however
    busy the robot is; poll() makes "tap", "double", "triple" and "hold" out of them."""

    BOUNCE = 20     # ms: shorter than this is a contact bouncing, not a finger
    STUCK = 20000   # ms: held for this long is not a finger either

    def __init__(self, name, pin, high=False):
        self.name = name
        self.pin_no = pin
        self.rest = 1 if high else 0
        self.pin = Pin(pin, Pin.IN, Pin.PULL_UP if high else Pin.PULL_DOWN)
        self._at = [0] * 16         # the newest changes: when...
        self._to = [False] * 16     # ...and whether that was a finger arriving
        self._w = 0                 # changes noted (only the interrupt counts this up)
        self._r = 0                 # changes dealt with (only poll does)
        self._level = self.down()
        self._skip = self._level    # this touch is dealt with (or was there at power-on): nothing until it lifts
        self._down_at = time.ticks_ms() if self._level else None
        self._up_at = 0
        self._taps = 0
        self.stuck = None           # True once it has been "touched" for far too long (False: said)
        self.pin.irq(self._edge, Pin.IRQ_RISING | Pin.IRQ_FALLING)

    def down(self):
        """A finger is on it right now."""
        return self.pin.value() != self.rest

    def pressed(self):
        """A finger is on it that hasn't been dealt with yet. For use while something else has the
        robot's attention (speaking) and nobody calls poll()."""
        if self.down():
            return not self._skip
        if self._skip:
            self.swallow()
        return False

    def swallow(self):
        """Whatever was going on with this button is dealt with: it starts afresh when the finger lifts."""
        self._r = self._w
        self._taps = 0
        self._skip = self._level
        self._down_at = time.ticks_ms() if self._level else None

    def _edge(self, _pin):
        down = self.down()
        if down != self._level:
            self._level = down
            i = self._w & 15
            self._at[i] = time.ticks_ms()
            self._to[i] = down
            self._w += 1

    def tapped_again(self, gap=350):
        """Another tap has followed the one just reported, within `gap`. (Asked before poll() is.)"""
        self._edge(None)
        if self._r == self._w:
            return False
        i = self._r & 15
        return self._to[i] and 0 <= time.ticks_diff(self._at[i], self._up_at) <= gap

    def poll(self, used, gap=350, hold=700, at_once=False):
        """Returns 'tap', 'double', 'triple', 'hold' or None. `used` holds the presses that do
        something: with no double or triple among them (or with `at_once`) a tap is reported at
        once, not after `gap`."""
        self._edge(None)        # (in case a change was missed)
        most = 1 if at_once else 3 if 'triple' in used else 2 if 'double' in used else 1
        if self._w - self._r > 16:
            self._r = self._w - 16
        while self._r != self._w:
            i = self._r & 15
            at = self._at[i]
            if self._to[i]:
                if self._taps and time.ticks_diff(at, self._up_at) > gap:
                    return self._settle(used)       # (this touch begins something new: next time)
                self._r += 1
                self._down_at = at
                continue
            self._r += 1
            began = self._down_at
            self._down_at = None
            if self.stuck is False:
                self.stuck = None
            if self._skip:
                self._skip = False
                self._taps = 0
                continue
            if began is None:
                continue
            ms = time.ticks_diff(at, began)
            if ms < self.BOUNCE:
                continue
            if ms > hold and 'hold' in used:        # let go before anybody had time to look
                self._taps = 0
                return 'hold'
            self._taps += 1
            self._up_at = at
            if self._taps >= most:
                return self._settle(used)
        now = time.ticks_ms()
        if self._down_at is not None:
            held = time.ticks_diff(now, self._down_at)
            if held > self.STUCK and self.stuck is None:
                self.stuck = True
            if not self._skip and held > hold and 'hold' in used:
                self._taps = 0
                self._skip = True
                return 'hold'
        elif self._taps and time.ticks_diff(now, self._up_at) > gap:
            return self._settle(used)
        return None

    def _settle(self, used):
        what = ('tap', 'double', 'triple')[min(self._taps, 3) - 1]
        self._taps = 0
        return what if what in used else None
