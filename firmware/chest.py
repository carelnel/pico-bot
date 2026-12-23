# The 8x8 LED matrix on the robot's chest: a MAX7219 module (one colour) or a WS2812 / NeoPixel
# panel (full colour). The animations come from chest_frames.py, which the portal writes from the
# same list its preview uses.
import time
from machine import Pin

import chest_frames


def _hex_rgb(h):
    h = h.lstrip('#')
    return int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)


def _transform(rows, rotate, mirror):
    """Rotates / mirrors 8 row-bytes (leftmost LED = highest bit), for a matrix mounted turned."""
    if not rotate and not mirror:
        return rows
    grid = [[(rows[r] >> (7 - c)) & 1 for c in range(8)] for r in range(8)]
    for _ in range((rotate // 90) % 4):
        grid = [[grid[7 - c][r] for c in range(8)] for r in range(8)]
    if mirror:
        grid = [row[::-1] for row in grid]
    return bytes(sum(bit << (7 - c) for c, bit in enumerate(row)) for row in grid)


def _drawable(d):
    try:
        return bool(d['frames']) and all(len(f) == 8 for f in d['frames']) and int(d.get('ms', 200)) > 0
    except Exception:
        return False


class Max7219:
    """Bit-banged, so any three pins work and no SPI bus is taken from the screen."""

    def __init__(self, clk, din, cs):
        self.clk = Pin(clk, Pin.OUT, value=0)
        self.din = Pin(din, Pin.OUT, value=0)
        self.cs = Pin(cs, Pin.OUT, value=1)
        for reg, val in ((0x0F, 0), (0x09, 0), (0x0B, 7), (0x0C, 1), (0x0A, 4)):
            self._write(reg, val)
        self.show(bytes(8), None, 40)

    def _write(self, reg, val):
        word = (reg << 8) | val
        self.cs(0)
        for i in range(15, -1, -1):
            self.clk(0)
            self.din((word >> i) & 1)
            self.clk(1)
        self.clk(0)
        self.cs(1)

    def show(self, rows, color, brightness):
        self._write(0x0A, max(0, min(15, brightness * 15 // 100)))
        for r in range(8):
            self._write(r + 1, rows[r])


class NeoMatrix:
    def __init__(self, pin, serpentine=False):
        import neopixel
        self.np = neopixel.NeoPixel(Pin(pin), 64)
        self.serpentine = serpentine

    def show(self, rows, color, brightness):
        r, g, b = _hex_rgb(color or '#ff0000')
        # WS2812s are blinding at full power; 100% here is about a third of their maximum.
        k = brightness / 300
        on = (int(r * k), int(g * k), int(b * k))
        for y in range(8):
            for x in range(8):
                i = y * 8 + ((7 - x) if (self.serpentine and y % 2) else x)
                self.np[i] = on if (rows[y] >> (7 - x)) & 1 else (0, 0, 0)
        self.np.write()


class Chest:
    def __init__(self, driver, cfg):
        self.drv = driver
        self.cfg = cfg
        self.key = None
        self.index = 0
        self.until = 0
        self.hold_until = None
        self.after = None
        self.weather = None
        self._mx = None                     # frames sent by the server ("matrix"): 8 bytes each, end to end
        self._mx_ms = 100
        self._mx_loops = 0
        self._wx = None                     # "Current weather": (frames, ms, colour key), built from self.weather
        self.configure(cfg)
        self.play(cfg.get('idleAnimation', 'heartbeat'))

    def configure(self, cfg):
        # A drawing that isn't rows of 8 can't be shown: leave it out rather than trip over it
        # on every frame.
        custom = cfg.get('custom')
        if custom:
            for key in [k for k, d in custom.items() if not _drawable(d)]:
                custom.pop(key)
        self.cfg = cfg
        self.until = 0  # redraw with the new colours and brightness
        self._wx = self._weather_frames()
        if self.key != '_matrix' and self.key not in chest_frames.FRAMES and self.key not in cfg.get('custom', {}):
            self.play(cfg.get('idleAnimation', 'heartbeat'))

    def play_frames(self, hexed, ms=100, loops=1, seconds=None):
        """Frames from the server, as hex (16 digits a frame): scrolling words, a countdown, a doodle.
        Played `loops` times (0: over and over, for `seconds`), then back to the idle animation."""
        import binascii
        try:
            data = binascii.unhexlify(hexed)
        except Exception:
            data = b''
        if len(data) < 8:
            return
        self._mx = data[:len(data) // 8 * 8]
        self._mx_ms = max(20, int(ms))
        self._mx_loops = int(loops or 0)
        self.key = '_matrix'
        self.index = 0
        self.until = 0
        self.after = None
        if not seconds and not self._mx_loops:
            seconds = 10
        self.hold_until = time.ticks_add(time.ticks_ms(), int(seconds * 1000)) if seconds else None

    def set_weather(self, w):
        """The server's weather ({icon, temp, rows, ...} or None), sent with every heartbeat."""
        old = self.weather
        if w == old:
            return
        self.weather = w
        self._wx = self._weather_frames()
        if self.key == 'weather' and (not old or not w or old.get('icon') != w.get('icon') or old.get('rows') != w.get('rows')):
            self.index = 0
            self.until = 0

    def _weather_frames(self):
        """The icon's animation for about WEATHER_ICON_MS, then the temperature: like weatherChestAnimation()
        in shared/weather.ts."""
        w = self.weather
        if not w:
            return None
        icon = w.get('icon') if w.get('icon') in chest_frames.FRAMES else 'cloud'
        src, ms = chest_frames.FRAMES[icon], chest_frames.MS[icon]
        frames, times = [], []
        total = i = 0
        while total < chest_frames.WEATHER_ICON_MS or i % len(src):
            frames.append(src[i % len(src)])
            t = ms[i % len(ms)]
            times.append(t)
            total += t
            i += 1
        rows = w.get('rows')
        if self.cfg.get('weatherTemp', True) and rows and len(rows) == 8:
            frames.append(bytes(rows))
            times.append(chest_frames.WEATHER_TEMP_MS)
        return tuple(frames), tuple(times), icon

    def _frames(self, key):
        """The frames and timings of an animation: a built-in one, or one drawn in the portal."""
        if key == 'weather' and self._wx:
            return self._wx[0], self._wx[1]
        if key in chest_frames.FRAMES:
            return chest_frames.FRAMES[key], chest_frames.MS[key]
        drawn = self.cfg.get('custom', {}).get(key)
        if drawn:
            return drawn['frames'], (drawn.get('ms', 200),)
        return chest_frames.FRAMES['heartbeat'], chest_frames.MS['heartbeat']

    def play(self, key, seconds=None, then=None):
        if key not in chest_frames.FRAMES and key not in self.cfg.get('custom', {}):
            key = 'heartbeat'
        self.key = key
        self.index = 0
        self.until = 0
        self.hold_until = time.ticks_add(time.ticks_ms(), int(seconds * 1000)) if seconds else None
        self.after = then

    def tick(self):
        if not self.drv:
            return
        now = time.ticks_ms()
        if self.hold_until is not None and time.ticks_diff(now, self.hold_until) > 0:
            self.hold_until = None
            self.play(self.after or self.cfg.get('idleAnimation', 'heartbeat'))
        if time.ticks_diff(now, self.until) < 0:
            return
        if self.key == '_matrix':
            self._tick_frames(now)
            return
        frames, ms = self._frames(self.key)
        if self.index >= len(frames):
            self.index = 0
        rows = _transform(frames[self.index], self.cfg.get('rotate', 0), self.cfg.get('mirror', False))
        ckey = self._wx[2] if self.key == 'weather' and self._wx else self.key
        color = self.cfg.get('colors', {}).get(ckey) or chest_frames.COLORS.get(ckey)
        self.drv.show(rows, color, self.cfg.get('brightness', 40))
        # Keep to the beat: count from when this frame was due, unless it's far behind (just started).
        due = self.until if time.ticks_diff(now, self.until) < 100 else now
        self.until = time.ticks_add(due, ms[self.index % len(ms)])
        if self.index + 1 < len(frames):
            self.index += 1
        elif self.key not in chest_frames.ONCE:
            self.index = 0

    def _tick_frames(self, now):
        count = len(self._mx) // 8
        if self.index >= count:
            self.index = 0
            if self._mx_loops:
                self._mx_loops -= 1
                if not self._mx_loops:
                    self._mx = None
                    self.play(self.cfg.get('idleAnimation', 'heartbeat'))
                    return
        rows = _transform(self._mx[self.index * 8:self.index * 8 + 8], self.cfg.get('rotate', 0), self.cfg.get('mirror', False))
        color = self.cfg.get('colors', {}).get('notification') or chest_frames.COLORS.get('notification')
        self.drv.show(rows, color, self.cfg.get('brightness', 40))
        due = self.until if time.ticks_diff(now, self.until) < 100 else now
        self.until = time.ticks_add(due, self._mx_ms)
        self.index += 1
