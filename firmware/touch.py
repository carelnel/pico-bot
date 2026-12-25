# Touch on the head: a TTP223 touch pad (a pin that goes high), or the CST816S touch chip found on
# round screens sold "with touch". Both just report taps and long presses to the robot.
import time
from machine import I2C, Pin


class Touch:
    def __init__(self, kind, pins):
        self.kind = kind
        self.down_at = None
        self.i2c = None
        self.slow = False           # the touch chip's wires hold every question up: it is asked less often
        self._rest = None
        if kind == 'pad':
            self.pin = Pin(pins['touch_pin'], Pin.IN, Pin.PULL_DOWN)
        elif kind == 'cst816s':
            self.i2c = I2C(0, sda=Pin(pins['touch_sda']), scl=Pin(pins['touch_scl']), freq=200_000)
            self.pin = None

    def _pressed(self):
        if self.kind == 'pad':
            return self.pin.value() == 1
        began = time.ticks_ms()
        if self._rest is not None:
            if 0 <= time.ticks_diff(began, self._rest) < 2000:
                return False
            self._rest = None
        try:
            return self.i2c.readfrom_mem(0x15, 0x02, 1)[0] > 0
        except OSError:
            # The chip sleeps between touches and doesn't answer: that "no" comes at once. When it
            # takes a while instead, nothing is on the wires at all (the screen with touch isn't
            # plugged in yet, or a wire is loose) and every question waits for its time to run
            # out. Asked a few times a second, that makes the whole robot sluggish: ask rarely.
            if time.ticks_diff(time.ticks_ms(), began) >= 15:
                self._rest = began
                if self.slow is False:
                    self.slow = True
            return False

    def poll(self):
        """Returns 'tap', 'hold' or None. Call it a few times a second."""
        now = time.ticks_ms()
        if self._pressed():
            if self.down_at is None:
                self.down_at = now
            elif self.down_at != -1 and time.ticks_diff(now, self.down_at) > 900:
                self.down_at = -1
                return 'hold'
            return None
        was = self.down_at
        self.down_at = None
        if was is not None and was != -1:
            return 'tap'
        return None
