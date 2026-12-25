# Extra inputs a robot can have: a presence sensor (is somebody there?) and a rotary knob
# (turn for volume, press to mute). Both are optional; picobot.py asks them a few times a second.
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
