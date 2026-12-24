# The robot's face on the round screen: eyes in the chosen face theme for each expression, blinking,
# glancing around, cheeks, mouths and little extras (Zzz, sparkles, a sweat drop), a "neural network"
# that lights up while the AI thinks, big text for the pairing code, and a clock face (clock.py) while
# the robot rests.
# What each expression and theme looks like comes from face_data.py, which the portal writes from the
# same data its preview (RobotFace.vue) draws, in the same 240 x 240 pixels.
import framebuf
import math
import random
import time
from array import array

import face_data as D
from gc9a01 import mix, rgb565

G = D.GEOMETRY
EYE_W, EYE_H = G['eye_box']
EYE_Y, EYE_DX = G['eye_y'], G['eye_dx']
MX, MY, MW, MH = G['mouth']
XX, XY, XW, XH = G['extra']
BLINK = (1.0, 0.55, 0.15, 0.08, 0.3, 0.7, 1.0)


class Canvas:
    """A framebuf for one part of the face, taking whole-screen coordinates."""

    def __init__(self, buf, x, y, w, h, bg):
        self.fb = framebuf.FrameBuffer(buf, w, h, framebuf.RGB565)
        self.ox, self.oy = x, y
        self.fb.fill(bg)

    def ellipse(self, cx, cy, rx, ry, c, mask=0b1111):
        self.fb.ellipse(int(cx) - self.ox, int(cy) - self.oy, max(0, int(rx)), max(0, int(ry)), c, True, mask)

    def rrect(self, cx, cy, w, h, r, c):
        w, h = max(1, int(w)), max(1, int(h))
        r = max(0, min(int(r), w // 2, h // 2))
        x, y = int(cx - w / 2) - self.ox, int(cy - h / 2) - self.oy
        fb = self.fb
        if r == 0:
            fb.fill_rect(x, y, w, h, c)
            return
        fb.fill_rect(x + r, y, w - 2 * r, h, c)
        fb.fill_rect(x, y + r, w, h - 2 * r, c)
        for ex, ey in ((x + r, y + r), (x + w - r - 1, y + r), (x + r, y + h - r - 1), (x + w - r - 1, y + h - r - 1)):
            fb.ellipse(ex, ey, r, r, c, True)

    def poly(self, pts, c):
        flat = []
        for x, y in pts:
            flat.append(int(x) - self.ox)
            flat.append(int(y) - self.oy)
        self.fb.poly(0, 0, array('h', flat), c, True)

    def line(self, pts, width, c):
        """A thick line through the points, with round ends: dots every couple of pixels."""
        r = width // 2
        for i in range(len(pts) - 1):
            (x0, y0), (x1, y1) = pts[i], pts[i + 1]
            n = max(1, int(max(abs(x1 - x0), abs(y1 - y0)) / 2))
            for k in range(n + 1):
                self.fb.ellipse(int(x0 + (x1 - x0) * k / n) - self.ox, int(y0 + (y1 - y0) * k / n) - self.oy, r, r, c, True)

    def arc(self, cx, cy, rx, ry, t, top, c, bg):
        """A thick half-ellipse: top=True is a happy eye's arch, False a closed eye or a smile."""
        mask = 0b0011 if top else 0b1100
        self.ellipse(cx, cy, rx, ry, c, mask)
        self.ellipse(cx, cy, rx - t, max(1, ry - t), bg, mask)
        e = t / 2
        self.ellipse(cx - rx + e, cy, e, e, c)
        self.ellipse(cx + rx - e, cy, e, e, c)

    def sprite(self, rows, cx, cy, block, c):
        w, h = len(rows[0]) * block, len(rows) * block
        x0, y0 = int(cx - w / 2) - self.ox, int(cy - h / 2) - self.oy
        for r, row in enumerate(rows):
            for col, ch in enumerate(row):
                if ch == '#':
                    self.fb.fill_rect(x0 + col * block, y0 + r * block, block - 1, block - 1, c)


def _inside(pts, x, y):
    inside = False
    j = len(pts) - 1
    for i in range(len(pts)):
        xi, yi = pts[i]
        xj, yj = pts[j]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi:
            inside = not inside
        j = i
    return inside


def _star(r):
    pts = []
    for i in range(10):
        a = -math.pi / 2 + i * math.pi / 5
        rr = r * 0.45 if i % 2 else r
        pts.append((round(math.cos(a) * rr), round(math.sin(a) * rr)))
    return pts


def _spiral(turn, size=26):
    pts = []
    steps = 34
    for i in range(steps + 1):
        t = i / steps
        a = turn + t * math.pi * 4
        r = 2 + t * (size - 2)
        pts.append((round(math.cos(a) * r), round(math.sin(a) * r)))
    return pts


class Face:
    def __init__(self, display, cfg, neural_size=120):
        self.d = display
        self.neural_size = neural_size
        size = max(EYE_W * EYE_H, neural_size * neural_size, MW * MH, XW * XH) * 2
        self.buf = bytearray(size)          # one scratch buffer, reused for every part of the face
        self.expression = 'neutral'
        self.pose = D.POSES['neutral']
        self.mode = 'eyes'                  # eyes, neural, text, clock, speed
        self._speed = None                  # the speed test's dial (speed.py), while one runs
        self._clock = None
        self.weather = None                 # the server's latest weather, for the weather faces
        self.clock_cfg = None
        self.trouble = None                 # why the clock face could not be drawn, until the robot has passed it on
        self._bad_clock = None              # the clock settings that failed: not tried again as they are
        self.gaze = [0.0, 0.0]
        self.gaze_target = [0, 0]
        self.open = 1.0
        self.next_blink = time.ticks_add(time.ticks_ms(), 3000)
        self.blink_phase = 0
        self.next_glance = time.ticks_add(time.ticks_ms(), 2500)
        self.frame = 0
        self._drawn = [None, None, None]    # what the eyes, mouth and extras last showed
        self.text_lines = None
        self.overlay_until = None   # the volume ring is up until then
        self._vol = None
        self.configure(cfg)
        self.d.fill(self.bg)

    def configure(self, cfg):
        self.cfg = cfg
        self.theme = cfg.get('theme', 'classic')
        if self.theme not in D.EYE_SIZE:
            self.theme = 'classic'
        bg = cfg.get('backgroundColor', '#0b0f18')
        fg = cfg.get('eyeColor', '#93e3fb')
        self.bg_hex, self.fg_hex = bg, fg
        self.bg = rgb565(bg)
        self.fg = rgb565(fg)
        self.accent = rgb565(cfg.get('accentColor', '#ff6b9a'))
        self.white = rgb565('#ffffff')
        self.iris = rgb565(mix(fg, '#000000', 0.5))
        self.inner = rgb565(mix(fg, '#ffffff', 0.55))
        self.sweat = rgb565('#7cc8ff')
        nn = cfg.get('neuralColor', '#ab77ff')
        self.nn = rgb565(nn)
        self.nn_dim = rgb565(mix(bg, nn, 0.3))
        self.nn_glow = rgb565(mix(nn, '#ffffff', 0.6))
        self.d.brightness(cfg.get('brightness', 80))
        if self.mode == 'eyes':
            self.d.fill(self.bg)
        elif self.mode == 'clock' and self._clock:
            self._clock.drawn = None
        self._drawn = [None, None, None]

    # --- what to show ---------------------------------------------------------------------

    def set(self, expression):
        if expression not in D.POSES:
            expression = 'neutral'
        if expression != self.expression or self.mode != 'eyes':
            self.expression = expression
            self.pose = D.POSES[expression]
            if self.mode != 'eyes':
                self.mode = 'eyes'
                self.d.fill(self.bg)
            # A new face pops in: the eyes start nearly shut and open into it.
            self.blink_phase = 3
            self.next_glance = time.ticks_ms()
            self._drawn = [None, None, None]

    def neural(self, on):
        if on and self.mode != 'neural':
            self.mode = 'neural'
            self.d.fill(self.bg)
            self._nn_setup()
        elif not on and self.mode == 'neural':
            self.mode = 'eyes'
            self.d.fill(self.bg)
            self._drawn = [None, None, None]

    def show_clock(self, ccfg):
        """A clock face instead of the eyes (see clock.py), until set() brings the eyes back."""
        if self._clock is None:
            from clock import Clock
            self._clock = Clock(self.d, self.buf, rgb565)
        if ccfg is self._bad_clock:
            return
        if self.mode != 'clock' or ccfg is not self.clock_cfg:
            self._clock.drawn = None
        self.clock_cfg = ccfg
        self.mode = 'clock'

    def show_speed(self, gauge):
        """The speed test's dial instead of the eyes (see speed.py), until set() brings the eyes back."""
        self._speed = gauge
        gauge.fresh = True
        self.mode = 'speed'

    def show_text(self, *lines):
        """Big text in the middle of the face, e.g. ('PAIR', '4821')."""
        self.mode = 'text'
        self.text_lines = lines
        self.d.fill(self.bg)
        y = 120 - len(lines) * 26
        for i, line in enumerate(lines):
            line = str(line)[:12]
            last = i == len(lines) - 1
            # As big as fits across the round screen (about 220 px wide in the middle).
            scale = max(1, min(5 if last else 3, 220 // (8 * max(1, len(line)))))
            self._big_text(line, y, scale, self.fg if last else rgb565(mix(self.fg_hex, '#000000', 0.35)))
            y += 8 * scale + 12

    def show_volume(self, level, muted=False, ms=1800):
        """The volume over whatever the face was showing: a ring of dots and the number, for a moment.
        Called again while it is up (the knob keeps turning), only what changed is redrawn."""
        now = time.ticks_ms()
        if not self.overlay_until:
            self.d.fill(self.bg)
            self._vol = None
        self.overlay_until = time.ticks_add(now, ms)
        dots = 28
        lit = 0 if muted else (level * dots + 50) // 100
        was_lit, was_text = self._vol or (-1, None)
        dim = rgb565(mix(self.bg_hex, self.fg_hex, 0.22))
        for i in range(dots):
            on = i < lit
            if self._vol is not None and on == (i < was_lit):
                continue
            a = math.radians(135 + i * 10)
            self._dot(120 + int(98 * math.cos(a)), 120 + int(98 * math.sin(a)), self.fg if on else dim)
        text = 'MUTE' if muted else str(level)
        if text != was_text:
            if self._vol is None or muted != (was_text == 'MUTE'):
                self.d.fill_rect(60, 56, 120, 20, self.bg)
                self._big_text('SOUND OFF' if muted else 'VOLUME', 60, 1 if muted else 2, self.accent if muted else dim)
            if was_text is None or len(text) != len(was_text):
                self.d.fill_rect(36, 92, 168, 56, self.bg)
            self._big_text(text, 96, 5 if muted else 6, self.accent if muted else self.fg)
        self._vol = (lit, text)

    def _dot(self, x, y, color):
        fb = framebuf.FrameBuffer(self.buf, 12, 12, framebuf.RGB565)
        fb.fill(self.bg)
        try:
            fb.ellipse(6, 6, 5, 5, color, True)
        except AttributeError:
            fb.fill_rect(1, 1, 10, 10, color)
        self.d.blit(self.buf, x - 6, y - 6, 12, 12)

    def _end_overlay(self):
        """The volume ring goes away and what was there comes back."""
        self.overlay_until = None
        self._vol = None
        self.d.fill(self.bg)
        if self.mode == 'clock' and self._clock:
            self._clock.drawn = None
        elif self.mode == 'text' and self.text_lines:
            self.show_text(*self.text_lines)
        elif self.mode == 'speed' and self._speed:
            self._speed.fresh = True
        self._drawn = [None, None, None]

    def show_qr(self, size, rows, caption=''):
        """A QR code in the middle of the face (dark on white), with a few words under it."""
        self.mode = 'text'
        self.text_lines = ()
        self.d.fill(self.bg)
        # Three dots of white all round, so a phone's camera finds it on the dark face.
        scale = max(1, 160 // (size + 6))
        side = (size + 6) * scale
        x0 = (240 - side) // 2
        y0 = (240 - side) // 2 - (10 if caption else 0)
        self.d.fill_rect(x0, y0, side, side, 0xFFFF)
        per = (size + 7) // 8
        for y in range(size):
            run = 0
            for x in range(size + 1):
                dark = x < size and rows[y * per + (x >> 3)] & (0x80 >> (x & 7))
                if dark:
                    run += 1
                elif run:
                    self.d.fill_rect(x0 + (x - run + 3) * scale, y0 + (y + 3) * scale, run * scale, scale, 0)
                    run = 0
        if caption:
            self._big_text(caption[:14], y0 + side + 6, 1 if len(caption) > 12 else 2, self.fg)

    def _big_text(self, text, y, scale, color):
        mono = bytearray(len(text) * 8)
        small = framebuf.FrameBuffer(mono, len(text) * 8, 8, framebuf.MONO_HLSB)
        small.text(text, 0, 0, 1)
        w, h = len(text) * 8 * scale, 8 * scale
        fb = framebuf.FrameBuffer(self.buf, w, h, framebuf.RGB565)
        fb.fill(self.bg)
        for py in range(8):
            for px in range(len(text) * 8):
                if small.pixel(px, py):
                    fb.fill_rect(px * scale, py * scale, scale, scale, color)
        self.d.blit(self.buf, (240 - w) // 2, y, w, h)

    # --- animation ------------------------------------------------------------------------

    def tick(self):
        """Called many times a second: advances blinking, glancing and the neural network."""
        now = time.ticks_ms()
        if self.overlay_until:
            if time.ticks_diff(now, self.overlay_until) < 0:
                return
            self._end_overlay()
        self.frame += 1
        if self.mode == 'speed':
            if self._speed:
                self._speed.tick()
            return
        if self.mode == 'neural':
            self._nn_frame()
            return
        if self.mode == 'clock':
            try:
                self._clock.tick(self.clock_cfg, time.localtime(), self.weather)
            except Exception as e:
                # Settings this clock can't draw (from a newer or an older server): back to the eyes.
                self._bad_clock = self.clock_cfg
                self.trouble = repr(e)
                self.set(self.expression)
            return
        if self.mode != 'eyes':
            return
        p = self.pose
        blink_every = self.cfg.get('blinkEverySeconds', 4)
        if blink_every and p['blink'] and time.ticks_diff(now, self.next_blink) > 0:
            self.blink_phase = 1
            self.next_blink = time.ticks_add(now, int(blink_every * 1000 * (0.6 + random.random() * 0.8)))
        if self.blink_phase:
            self.open = BLINK[min(self.blink_phase, 6)]
            self.blink_phase = self.blink_phase + 1 if self.blink_phase < 6 else 0
        if p['gaze']:
            self.gaze_target = list(p['gaze'])
        elif self.cfg.get('lookAround', True) and time.ticks_diff(now, self.next_glance) > 0:
            self.gaze_target = [random.choice((-9, -5, 0, 0, 5, 9)), random.choice((-6, 0, 0, 4))]
            self.next_glance = time.ticks_add(now, random.randint(1800, 5000))
        elif not self.cfg.get('lookAround', True):
            self.gaze_target = [0, 0]
        for i in (0, 1):
            step = (self.gaze_target[i] - self.gaze[i]) * 0.35
            self.gaze[i] = self.gaze[i] + step if abs(step) > 0.3 else self.gaze_target[i]
        self.draw()

    def look(self, x, y=0):
        self.gaze_target = [x, y]
        self.next_glance = time.ticks_add(time.ticks_ms(), 4000)

    def _anim(self):
        """The animated bits of the eyes, so they are only redrawn when something moved."""
        p, f = self.pose, self.frame
        shapes = (p['left']['shape'], p['right']['shape'])
        a = 0
        if p['motion'] == 'bounce':
            a = (0, -2, -4, -2)[(f // 3) % 4]
        elif p['motion'] == 'tremble':
            a = 1 if f % 2 else -1
        if 'heart' in shapes:
            a += 10 if (f // 5) % 4 == 0 else 0
        if 'spiral' in shapes and self.theme != 'pixel':
            a += 100 * (f // 3)
        return a

    def draw(self):
        p = self.pose
        state = (self.expression, self.theme, int(self.gaze[0]), int(self.gaze[1]), self.open, self._anim())
        if state != self._drawn[0]:
            for side in (-1, 1):
                x0 = 120 + side * EYE_DX - EYE_W // 2
                c = Canvas(self.buf, x0, EYE_Y - EYE_H // 2, EYE_W, EYE_H, self.bg)
                if p['cheeks']:
                    self._cheek(c, side)
                self._eye(c, side, p['left'] if side == -1 else p['right'])
                self.d.blit(self.buf, x0, EYE_Y - EYE_H // 2, EYE_W, EYE_H)
            self._drawn[0] = state
        kind = D.THEME_MOUTHS.get(self.theme, {}).get(self.expression, 'none') if p['mouth'] == 'none' else p['mouth']
        f = self.frame
        m_state = (kind, self.theme, (f // 4) % 3 if kind == 'dots' else (f // 6) % 2 if kind == 'listen' else 0)
        if m_state != self._drawn[1]:
            c = Canvas(self.buf, MX, MY, MW, MH, self.bg)
            self._mouth(c, kind)
            self.d.blit(self.buf, MX, MY, MW, MH)
            self._drawn[1] = m_state
        ex = p['extra']
        x_state = (ex, self.theme, (f // 8) % 4 if ex == 'zzz' else (f // 6) % 2 if ex == 'question' else (f // 5) % 2 if ex == 'sparkle' else (f // 3) % 9 if ex == 'sweat' else 0)
        if x_state != self._drawn[2]:
            c = Canvas(self.buf, XX, XY, XW, XH, self.bg)
            self._extra(c, ex)
            self.d.blit(self.buf, XX, XY, XW, XH)
            self._drawn[2] = x_state

    # --- the parts ------------------------------------------------------------------------

    def _heart(self, c, cx, cy, s, col):
        c.ellipse(cx - s / 2, cy - s / 3, s / 2 + 1, s / 2 + 1, col)
        c.ellipse(cx + s / 2, cy - s / 3, s / 2 + 1, s / 2 + 1, col)
        c.poly(((cx - s - 1, cy - s / 4), (cx + s + 1, cy - s / 4), (cx, cy + s)), col)

    def _cheek(self, c, side):
        cx, cy = 120 + side * (EYE_DX + 22), EYE_Y + 42
        if self.theme == 'pixel':
            c.rrect(cx, cy, 16, 6, 0, self.accent)
        else:
            c.ellipse(cx, cy, 11, 6, self.accent)

    def _lid(self, kind, side, cx, cy, ew, eh):
        if not kind:
            return None
        top = cy - eh - 1
        x0, x1 = cx - ew - 2, cx + ew + 2
        cut = round(2 * eh * (0.75 if self.theme == 'scanner' else 0.45))
        if kind == 'flat':
            return ((x0, top), (x1, top), (x1, top + cut), (x0, top + cut))
        inner_low = (side == -1) if kind == 'angry' else (side == 1)
        return ((x0, top), (x1, top), (x1, top + cut)) if inner_low else ((x0, top), (x1, top), (x0, top + cut))

    def _eye(self, c, side, e):
        t, fg, bg, f = self.theme, self.fg, self.bg, self.frame
        p = self.pose
        bounce = (0, -2, -4, -2)[(f // 3) % 4] if p['motion'] == 'bounce' else 0
        tremble = (1 if f % 2 else -1) if p['motion'] == 'tremble' else 0
        cx = round(120 + side * EYE_DX + self.gaze[0] + tremble)
        cy = round(EYE_Y + self.gaze[1] + e.get('dy', 0) + bounce)
        w, h = e.get('w', 1), e.get('h', 1)
        shape = e['shape']
        o = self.open if shape in ('open', 'ring') else 1
        rx, ry = D.EYE_SIZE[t]

        if t == 'pixel':
            B = D.PIXEL_EYE_BLOCK
            if shape in ('open', 'ring'):
                cols = round(5 * w * (1.2 if shape == 'ring' else 1))
                rows = max(1, round(8 * h * o))
                lid = self._lid(e.get('lid'), side, cx, cy, cols * B / 2, rows * B / 2)
                x0, y0 = round(cx - cols * B / 2), round(cy - rows * B / 2)
                for r in range(rows):
                    for col in range(cols):
                        if shape == 'ring' and 0 < r < rows - 1 and 0 < col < cols - 1:
                            continue
                        if lid and _inside(lid, x0 + col * B + B / 2, y0 + r * B + B / 2):
                            continue
                        c.fb.fill_rect(x0 + col * B - c.ox, y0 + r * B - c.oy, B - 1, B - 1, fg)
                return
            rows = D.PIXEL_EYES[shape]
            if shape == 'spiral' and side == 1:
                rows = [''.join(reversed(row)) for row in rows]
            c.sprite(rows, cx, cy, B, self.accent if shape == 'heart' else fg)
            return

        if shape == 'happy':
            if t == 'scanner':
                c.arc(cx, cy + 8, 34 * w, 16, 8, True, fg, bg)
            else:
                c.arc(cx, cy + 10, 26 * w, 24, 12, True, fg, bg)
            return
        if shape == 'closed':
            if t == 'scanner':
                c.arc(cx, cy + 2, 34 * w, 10, 6, False, fg, bg)
            else:
                c.arc(cx, cy + 4, 26 * w, 12, 7, False, fg, bg)
            return
        if shape == 'heart':
            self._heart(c, cx, cy, 22 + (3 if (f // 5) % 4 == 0 else 0), self.accent)
            return
        if shape == 'star':
            c.poly([(cx + x, cy + y) for x, y in _star(round(31 * w))], fg)
            return
        if shape == 'spiral':
            turn = ((f // 3) * 0.75 * side) % (math.pi * 2)
            c.line([(cx + x, cy + y) for x, y in _spiral(turn)], 5, fg)
            return

        ring = shape == 'ring'
        big = ring and t not in ('classic', 'soft')
        ew = round(rx * w * (1.12 if big else 1))
        eh = max(2, round(ry * h * o * (1.8 if ring and t == 'scanner' else 1.1 if big else 1)))
        if t == 'classic':
            c.ellipse(cx, cy, ew, eh, fg)
            if ring and eh > 14:
                c.ellipse(cx, cy, ew - 10, eh - 10, bg)
        elif t == 'soft':
            c.rrect(cx, cy, ew * 2, eh * 2, 20, fg)
            if ring and eh > 14:
                c.rrect(cx, cy, ew * 2 - 20, eh * 2 - 20, 12, bg)
        elif t == 'scanner':
            c.rrect(cx, cy, ew * 2, eh * 2, 10, fg)
            if eh > 6:
                c.rrect(cx, cy, ew * 2 - 10, max(2, eh * 2 - 14), 6, self.inner)
        elif t == 'anime':
            c.ellipse(cx, cy, ew, eh, fg)
            if eh > 10:
                c.ellipse(cx, cy + round(eh * 0.12), round(ew * 0.6), round(eh * 0.66), self.iris)
                c.ellipse(cx - round(ew * 0.3), cy - round(eh * 0.35), 9 if ring else 7, 9 if ring else 7, self.white)
                c.ellipse(cx + round(ew * 0.3), cy + round(eh * 0.32), 3, 3, self.white)
        lid = self._lid(e.get('lid'), side, cx, cy, ew, eh)
        if lid:
            c.poly(lid, bg)

    def _mouth(self, c, kind):
        fg, bg, f = self.fg, self.bg, self.frame
        if kind == 'none':
            return
        if self.theme == 'pixel':
            B = D.PIXEL_MOUTH_BLOCK
            if kind == 'dots':
                lit = (f // 4) % 3
                for i in range(3):
                    c.rrect(108 + i * 12, 186 - (3 if i == lit else 0), B - 1, B - 1, 0, fg)
            else:
                c.sprite(D.PIXEL_MOUTHS[kind], 120, 186, B, fg)
            return
        if kind == 'smile':
            c.arc(120, 180, 18, 9, 5, False, fg, bg)
        elif kind == 'grin':
            c.ellipse(120, 178, 20, 13, fg, 0b1100)
        elif kind == 'frown':
            c.arc(120, 192, 16, 8, 5, True, fg, bg)
        elif kind == 'o':
            c.ellipse(120, 186, 8, 9, fg)
            c.ellipse(120, 186, 4, 5, bg)
        elif kind == 'dots':
            lit = (f // 4) % 3
            for i in range(3):
                c.ellipse(100 + i * 20, 186 - (3 if i == lit else 0), 5, 5, fg)
        elif kind == 'listen':
            c.arc(120, 176, 30 if (f // 6) % 2 else 26, 9, 5, False, fg, bg)
        elif kind == 'flat':
            c.rrect(120, 186, 30, 6, 3, fg)
        elif kind == 'wave':
            c.line([(120 + x, 186 + (-4 if i % 2 else 4)) for i, x in enumerate((-18, -12, -6, 0, 6, 12, 18))], 4, fg)
        elif kind == 'small':
            c.arc(120, 182, 10, 6, 4, False, fg, bg)

    def _extra(self, c, kind):
        f = self.frame
        if kind == 'zzz':
            for x, y, s in ((148, 48, 8), (162, 38, 10), (178, 26, 12))[:(f // 8) % 4]:
                c.line(((x, y), (x + s, y), (x, y + s), (x + s, y + s)), 3, self.fg)
        elif kind == 'question':
            bob = -2 if (f // 6) % 2 else 0
            mono = bytearray(8)
            small = framebuf.FrameBuffer(mono, 8, 8, framebuf.MONO_HLSB)
            small.text('?', 0, 0, 1)
            for py in range(8):
                for px in range(8):
                    if small.pixel(px, py):
                        c.fb.fill_rect(158 + px * 4 - c.ox, 26 + bob + py * 4 - c.oy, 4, 4, self.fg)
        elif kind == 'sparkle':
            big = (f // 5) % 2
            for x, y, r in ((158, 46, 9 if big else 5), (184, 32, 5 if big else 9)):
                q = r / 4
                c.poly(((x, y - r), (x + q, y - q), (x + r, y), (x + q, y + q), (x, y + r), (x - q, y + q), (x - r, y), (x - q, y - q)), self.accent)
        elif kind == 'sweat':
            y = 30 + ((f // 3) % 9) * 2
            c.ellipse(176, y + 4, 6, 6, self.sweat)
            c.poly(((170, y + 3), (182, y + 3), (176, y - 9)), self.sweat)

    # --- neural network ("the AI is thinking") ------------------------------------------------

    def _nn_setup(self):
        n = self.neural_size
        layers = (3, 4, 4, 3)
        self.nodes = []
        for li, count in enumerate(layers):
            x = int(n * (0.12 + 0.76 * li / (len(layers) - 1)))
            for k in range(count):
                y = int(n * (0.5 + (k - (count - 1) / 2) * 0.23))
                self.nodes.append((x, y, li))
        self.edges = [(a, b) for a in range(len(self.nodes)) for b in range(len(self.nodes)) if self.nodes[b][2] == self.nodes[a][2] + 1]
        self.first_edges = [i for i, e in enumerate(self.edges) if self.nodes[e[0]][2] == 0]
        self.signals = []
        self.glow = [0] * len(self.nodes)

    def _nn_frame(self):
        n = self.neural_size
        fb = framebuf.FrameBuffer(self.buf, n, n, framebuf.RGB565)
        fb.fill(self.bg)
        nodes = self.nodes
        for a, b in self.edges:
            fb.line(nodes[a][0], nodes[a][1], nodes[b][0], nodes[b][1], self.nn_dim)
        if len(self.signals) < 6 and random.random() < 0.5:
            pool = self.first_edges if random.random() < 0.6 else range(len(self.edges))
            self.signals.append([random.choice(list(pool)), 0.0])
        alive = []
        for sig in self.signals:
            a, b = self.edges[sig[0]]
            sig[1] += 0.12
            if sig[1] >= 1:
                self.glow[b] = 6
                nxt = [i for i, e in enumerate(self.edges) if e[0] == b]
                if nxt and random.random() < 0.8:
                    alive.append([random.choice(nxt), 0.0])
                continue
            x = int(nodes[a][0] + (nodes[b][0] - nodes[a][0]) * sig[1])
            y = int(nodes[a][1] + (nodes[b][1] - nodes[a][1]) * sig[1])
            fb.line(nodes[a][0], nodes[a][1], x, y, self.nn)
            fb.ellipse(x, y, 2, 2, self.nn_glow, True)
            alive.append(sig)
        self.signals = alive
        for i, (x, y, _) in enumerate(nodes):
            g = self.glow[i]
            fb.ellipse(x, y, 5 + (g // 2), 5 + (g // 2), self.nn_glow if g else self.nn, True)
            fb.ellipse(x, y, 2, 2, self.bg, True)
            if g:
                self.glow[i] = g - 1
        self.d.blit(self.buf, (240 - n) // 2, (240 - n) // 2, n, n)
