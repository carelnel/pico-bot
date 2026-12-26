# The robot's face on the round screen: eyes in the chosen face theme for each expression, cheeks,
# mouths and little extras (Zzz, sparkles, a sweat drop), a "neural network" that lights up while the
# AI thinks, big text for the pairing code, and a clock face (clock.py) while the robot rests.
# What each expression and theme looks like comes from face_data.py, which the portal writes from the
# same data its preview (RobotFace.vue) draws, in the same 240 x 240 pixels. How the face moves
# (blending, blinking, glancing, the mouth following the voice) is decided in life.py; this file draws
# what that says, and only the patches of the screen where something changed.
import framebuf
import math
import random
import time
from array import array

import face_data as D
from gc9a01 import mix, rgb565
from life import Life, eye_box, shrunk, sized, squeezed

G = D.GEOMETRY
EYE_W, EYE_H = G['eye_box']
EYE_Y, EYE_DX = G['eye_y'], G['eye_dx']
MX, MY, MW, MH = G['mouth']
XX, XY, XW, XH = G['extra']


class Canvas:
    """A framebuf for one part of the face, taking whole-screen coordinates. Made once for each part
    and wiped before every use, so drawing leaves nothing behind in memory."""

    def __init__(self, buf, x, y, w, h, bg=None):
        self.fb = framebuf.FrameBuffer(buf, w, h, framebuf.RGB565)
        self.ox, self.oy = x, y
        self.w, self.h = w, h
        if bg is not None:
            self.fb.fill(bg)

    def at(self, x, y, bg):
        self.ox, self.oy = x, y
        self.fb.fill(bg)
        return self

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

    def block(self, cx, cy, ew, eh, round_, c):
        """A box of half sizes ew, eh with corners as round as the slider says: 0 is square, 75 a
        pill, 100 an oval (shared/face.ts: corner)."""
        m = ew if ew < eh else eh
        if round_ <= 75:
            rx = ry = m * round_ // 75
        else:
            rx = m + (ew - m) * (round_ - 75) // 25
            ry = m + (eh - m) * (round_ - 75) // 25
        fb = self.fb
        x, y = cx - ew - self.ox, cy - eh - self.oy
        w, h = 2 * ew, 2 * eh
        if rx < 1 or ry < 1:
            fb.fill_rect(x, y, w, h, c)
            return
        if w > 2 * rx:
            fb.fill_rect(x + rx, y, w - 2 * rx, h, c)
        if h > 2 * ry:
            fb.fill_rect(x, y + ry, w, h - 2 * ry, c)
        x1, y1 = x + w - rx - 1, y + h - ry - 1
        x += rx
        y += ry
        fb.ellipse(x1, y, rx, ry, c, True, 0b0001)
        fb.ellipse(x, y, rx, ry, c, True, 0b0010)
        fb.ellipse(x, y1, rx, ry, c, True, 0b0100)
        fb.ellipse(x1, y1, rx, ry, c, True, 0b1000)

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


def _differs(old, new):
    """Copies `new` over `old` and says whether anything was different: has this part of the face changed?"""
    changed = False
    for i in range(len(old)):
        if old[i] != new[i]:
            old[i] = new[i]
            changed = True
    return changed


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


def parts_for(dx):
    """The four patches of the screen the face is drawn in, with the eyes `dx` from the middle."""
    y = EYE_Y - EYE_H // 2
    return ((120 - dx - EYE_W // 2, y, EYE_W, EYE_H), (120 + dx - EYE_W // 2, y, EYE_W, EYE_H), (MX, MY, MW, MH), (XX, XY, XW, XH))


class Face:
    def __init__(self, display, cfg, neural_size=120):
        self.d = display
        self.neural_size = neural_size
        size = max(EYE_W * EYE_H, neural_size * neural_size, MW * MH, XW * XH) * 2
        self.buf = bytearray(size)          # one scratch buffer, reused for every part of the face
        self._c_eye = Canvas(self.buf, 0, 0, EYE_W, EYE_H)
        self._c_mouth = Canvas(self.buf, MX, MY, MW, MH)
        self._c_extra = Canvas(self.buf, XX, XY, XW, XH)
        self.life = Life(time.ticks_us())
        self.expression = 'neutral'
        self.mode = 'eyes'                  # eyes, neural, text, clock, or the name of a panel
        self._panel = None                  # what fills the screen instead of the eyes: the speed test's
        #                                     dial (speed.py), a picture (picture.py), what is playing (playing.py), a timer (ticker.py)
        self._clock = None
        self.weather = None                 # the server's latest weather, for the weather faces
        self.clock_cfg = None
        self.trouble = None                 # why the clock face could not be drawn, until the robot has passed it on
        self._bad_clock = None              # the clock settings that failed: not tried again as they are
        self.frame = 0                      # how many times tick() ran: a sign of life
        self.last = time.ticks_ms()
        self.drawn = 0                      # how many patches of the screen have been redrawn (for measuring)
        # What each part last showed, as plain numbers: a part is only redrawn when one of them changes.
        self._eyes = ([None] * 10, [None] * 10)
        self._mouth_key = [None, None, None]
        self._extra_key = [None, None, None]
        self._new = [None] * 10
        self._box = [0] * 6
        self.decor = None                   # a seasonal look (decor.py), while one is on
        self.dress_trouble = None           # why a seasonal look could not be put on
        self.text_lines = None
        self.card = None
        self.sketch = None                  # the drawing of that card, while it has one (sketch.py)
        self.overlay_until = None   # the volume ring is up until then
        self._vol = None
        self.configure(cfg)
        self.d.fill(self.bg)

    def configure(self, cfg):
        self.cfg = cfg
        self.theme = cfg.get('theme', 'classic')
        if self.theme not in D.EYE_SIZE:
            self.theme = 'classic'
        season = None
        if cfg.get('season'):
            # A seasonal look (snow, hearts, bats): its data and its code are only loaded while one is on.
            try:
                import season_data
                season = season_data.SEASONS.get(cfg['season'])
            except ImportError:
                pass
        tint = (season or {}).get('colors') or {}
        bg = cfg.get('backgroundColor', '#0b0f18')
        fg = tint.get('eye') or cfg.get('eyeColor', '#93e3fb')
        self.bg_hex, self.fg_hex = bg, fg
        self.bg = rgb565(bg)
        self.fg = rgb565(fg)
        self.accent_hex = tint.get('accent') or cfg.get('accentColor', '#ff6b9a')
        self.accent = rgb565(self.accent_hex)
        self.white = rgb565('#ffffff')
        self.iris = rgb565(mix(fg, '#000000', 0.5))
        self.inner = rgb565(mix(fg, '#ffffff', 0.55))
        self.sweat = rgb565('#7cc8ff')
        nn = cfg.get('neuralColor', '#ab77ff')
        self.nn = rgb565(nn)
        self.nn_dim = rgb565(mix(bg, nn, 0.3))
        self.nn_glow = rgb565(mix(nn, '#ffffff', 0.6))
        self.d.brightness(cfg.get('brightness', 80))
        self.life.blink_ms = int(cfg.get('blinkEverySeconds', 4) * 1000)
        self.life.look_around = bool(cfg.get('lookAround', True))
        self.life.steady = bool(cfg.get('steadyEyes', False))
        # The sliders on top of the theme: how big, how far apart, how round (None: as the theme draws it).
        self.life.size = max(60, min(125, int(cfg.get('eyeSize') or 100)))
        self.life.eye_dx = EYE_DX + max(-10, min(10, int(cfg.get('eyeSpacing') or 0)))
        self.round = cfg.get('eyeRoundness')
        self.parts = parts_for(self.life.eye_dx)
        self.talking_mouth = bool(cfg.get('talkingMouth', True))
        self._dress(season, cfg.get('season'))
        if self.mode == 'eyes':
            self.d.fill(self.bg)
        elif self.mode == 'clock' and self._clock:
            self._clock.drawn = None
        elif self.sketch:
            self.sketch.fresh = True
        elif self._panel:
            self._panel.fresh = True
        self._fresh()

    def _dress(self, season, key):
        """Puts a seasonal look on (snow, hearts, bats: decor.py) or takes it off."""
        import sys
        if not season or not season.get('bits'):
            self.decor = None
            sys.modules.pop('decor', None)
        else:
            try:
                from decor import Decor
                self.decor = Decor(season, key, self.bg_hex, self.fg_hex, self.cfg.get('accentColor', '#ff6b9a'), self.parts)
            except Exception as e:
                # A look this version can't draw is no reason to lose the face.
                self.decor = None
                self.dress_trouble = repr(e)
        sys.modules.pop('season_data', None)

    def _fresh(self):
        """Everything on the face is drawn again at the next tick."""
        for key in (self._eyes[0], self._eyes[1], self._mouth_key, self._extra_key):
            for i in range(len(key)):
                key[i] = None
        if self.decor:
            self.decor.fresh()

    # --- what to show ---------------------------------------------------------------------

    def set(self, expression, slow=256):
        """Shows an expression. From another one the eyes blend into it; after the clock, a message or
        the thinking network they pop open. `slow` stretches the blend (1024 = four times as long)."""
        if expression not in D.POSES:
            expression = 'neutral'
        self.expression = expression
        if self.mode != 'eyes':
            self.mode = 'eyes'
            self.d.fill(self.bg)
            self.life.snap(expression)
            self.life.pop_in()
            self._fresh()
        else:
            self.life.pose(expression, slow)

    def speak(self, level):
        """How loud the voice is right now (0..255), or -1 when it has finished: the mouth follows it."""
        self.life.speak(level)

    def hear(self, level):
        self.life.hear(level)

    def move(self, name):
        """A nod, a shake, a roll of the eyes."""
        self.life.move(name)

    def neural(self, on):
        if on and self.mode != 'neural':
            self.mode = 'neural'
            self.d.fill(self.bg)
            self._nn_setup()
        elif not on and self.mode == 'neural':
            self.mode = 'eyes'
            self.d.fill(self.bg)
            self.life.pop_in()
            self._fresh()

    def show_clock(self, ccfg):
        """A clock face instead of the eyes (see clock.py), until set() brings the eyes back."""
        self.painter()
        if ccfg is self._bad_clock:
            return
        if self.mode != 'clock' or ccfg is not self.clock_cfg:
            self._clock.drawn = None
        self.clock_cfg = ccfg
        self.mode = 'clock'

    def painter(self):
        """What puts a list of shapes on the screen: the clock's, also used for what is playing."""
        if self._clock is None:
            from clock import Clock
            self._clock = Clock(self.d, self.buf, rgb565)
        return self._clock

    def show_panel(self, panel):
        """Something else instead of the eyes, until set() brings them back: it has a name, a tick()
        that draws it, and `fresh`, which asks it to draw everything again."""
        self._panel = panel
        panel.fresh = True
        self.mode = panel.name

    def drop_panel(self, panel):
        """It is not needed any more (its memory goes back)."""
        if self._panel is panel:
            self._panel = None

    def show_text(self, *lines):
        """Big text in the middle of the face, e.g. ('PAIR', '4821')."""
        self.mode = 'text'
        self.card = None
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

    def show_card(self, card):
        """Something it was asked for in big letters, with a small word above it (shared/card.ts lays
        it out): {'title': 'ADDRESS', 'lines': ['192.168.', '1.42']}. Until set() brings the eyes back."""
        self.mode = 'text'
        self.card = card
        self.text_lines = ()
        if self._start_sketch(card.get('sketch')):
            return
        self.d.fill(self.bg)
        lines = [str(line)[:12] for line in card.get('lines') or ()][:3]
        title = str(card.get('title') or '')[:10]
        scale = max(1, min(4, 208 // (8 * max(1, max([len(line) for line in lines] or [1])))))
        step = 8 * scale + 12
        y = (134 if title else 126) - (len(lines) * step) // 2
        if title:
            self._big_text(title, y - 32, 2, self.accent)
        for line in lines:
            if line:
                self._big_text(line, y, scale, self.fg)
            y += step

    def _start_sketch(self, sketch):
        """A drawing in place of the card's words. False when there is none, or it can't be drawn."""
        self.sketch = None
        if not sketch:
            return False
        try:
            from sketch import Sketch
            self.sketch = Sketch(self, sketch)
            self.sketch.tick()
            return True
        except Exception as e:
            # (One from a newer server, or no memory left for it: the words will do.)
            self._end_sketch()
            print('sketch:', repr(e))
            return False

    def _end_sketch(self):
        import sys
        self.sketch = None
        sys.modules.pop('sketch', None)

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
        elif self.mode == 'text' and self.card:
            if self.sketch:
                self.sketch.fresh = True        # (where it was: a die isn't thrown again)
            else:
                self.show_card(self.card)
        elif self.mode == 'text' and self.text_lines:
            self.show_text(*self.text_lines)
        elif self._panel:
            self._panel.fresh = True
        self._fresh()

    def show_qr(self, size, rows, caption=''):
        """A QR code in the middle of the face (dark on white), with a few words under it."""
        self.mode = 'text'
        self.card = None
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
        """Called many times a second: moves the face on by however long it has been, and redraws
        what changed. The speed of everything is in milliseconds, so a slow board animates at the
        same pace as a fast one, only less smoothly."""
        now = time.ticks_ms()
        dt = time.ticks_diff(now, self.last)
        self.last = now
        if dt < 0:
            dt = 0
        elif dt > 250:
            dt = 250        # held up for a while (a download, a long sentence): carry on, don't leap
        if self.overlay_until:
            if time.ticks_diff(now, self.overlay_until) < 0:
                return
            self._end_overlay()
        self.frame += 1
        if self.sketch:
            if self.mode == 'text' and self.card:
                try:
                    self.sketch.tick()
                except Exception as e:
                    print('sketch:', repr(e))
                    self._end_sketch()
                    self.show_card({'title': self.card.get('title'), 'lines': self.card.get('lines')})
                return
            self._end_sketch()
        if self._panel and self.mode == self._panel.name:
            self._panel.tick()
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
        self.life.step(dt)
        self.draw()

    def look(self, x, y=0, ms=3000):
        self.life.look(x, y, ms)

    def draw(self):
        L = self.life
        p = L.shown
        t = self.theme
        style = D.EYE_STYLE[t]
        size = D.EYE_SIZE[t]
        f = L.frame
        dc = self.decor
        if dc:
            dc.step(L.t, self.d, self.bg)
        new = self._new
        box = self._box
        cheeks = p['cheeks']
        for i in (0, 1):
            side = 1 if i else -1
            e = L.eyes[i]
            o = e.out
            shape = e.shape
            ring = shape == 'ring'
            eye_box(L, side, size[0], size[1], style[0] if ring else 1024, style[1] if ring else 1024, style[2], box)
            new[0] = shape
            new[1] = box[0]
            new[2] = box[1]
            new[3] = new[4] = new[5] = new[6] = new[7] = 0
            if ring or shape == 'open':
                new[3] = box[2]
                new[4] = box[3]
                new[5] = box[4]
                new[6] = box[5]
            else:
                new[3] = o[0]
                new[4] = o[5]
                if shape == 'heart':
                    new[7] = 1 if (f // 5) % 4 == 0 else 0
                elif shape == 'spiral' and t != 'pixel':
                    new[7] = (f // 3) % 4096
            new[8] = cheeks
            new[9] = dc.key(i) if dc else 0
            if _differs(self._eyes[i], new):
                part = self.parts[i]
                c = self._c_eye.at(part[0], part[1], self.bg)
                if dc:
                    dc.under(c, i)
                if cheeks:
                    self._cheek(c, side)
                self._eye(c, side, e, box, new[7])
                self.d.blit(self.buf, part[0], part[1], EYE_W, EYE_H)
                self.drawn += 1
        kind = p['mouth']
        if kind == 'none':
            kind = D.THEME_MOUTHS.get(t, {}).get(L.shown_key, 'none')
        sub = 0
        if L.talk >= 0 and self.talking_mouth:
            # The mouth follows the voice; between words it rests (a face with no mouth keeps a small one).
            if L.talk > 0:
                kind = 'talk'
                sub = L.talk
            elif kind == 'none':
                kind = 'rest'
        if kind == 'dots':
            sub = (f // 4) % 3
        elif kind == 'listen':
            sub = L.heard * 2 if L.heard else (f // 8) % 2
        new[0] = kind
        new[1] = sub
        new[2] = dc.key(2) if dc else 0
        if _differs(self._mouth_key, new):
            c = self._c_mouth.at(MX, MY, self.bg)
            if dc:
                dc.under(c, 2)
            self._mouth(c, kind, sub)
            self.d.blit(self.buf, MX, MY, MW, MH)
            self.drawn += 1
        ex = p['extra']
        new[0] = ex
        new[1] = (f // 8) % 4 if ex == 'zzz' else (f // 6) % 2 if ex == 'question' else (f // 5) % 2 if ex == 'sparkle' else (f // 3) % 9 if ex == 'sweat' else 0
        new[2] = dc.key(3) if dc else 0
        if _differs(self._extra_key, new):
            c = self._c_extra.at(XX, XY, self.bg)
            if dc:
                dc.under(c, 3)
            self._extra(c, ex, f)
            self.d.blit(self.buf, XX, XY, XW, XH)
            self.drawn += 1

    # --- the parts ------------------------------------------------------------------------

    def _heart(self, c, cx, cy, s, col):
        c.ellipse(cx - s / 2, cy - s / 3, s / 2 + 1, s / 2 + 1, col)
        c.ellipse(cx + s / 2, cy - s / 3, s / 2 + 1, s / 2 + 1, col)
        c.poly(((cx - s - 1, cy - s / 4), (cx + s + 1, cy - s / 4), (cx, cy + s)), col)

    def _cheek(self, c, side):
        cx, cy = 120 + side * (self.life.eye_dx + 22), EYE_Y + 42
        if self.theme == 'pixel':
            c.rrect(cx, cy, 16, 6, 0, self.accent)
        else:
            c.ellipse(cx, cy, 11, 6, self.accent)

    def _eye(self, c, side, e, box, anim):
        t, fg, bg = self.theme, self.fg, self.bg
        o = e.out
        shape = e.shape
        cx, cy = box[0], box[1]
        w, op = o[0], o[5]
        ring = shape == 'ring'
        z = self.life.size
        rd = self.round

        if t == 'pixel':
            B = sized(D.PIXEL_EYE_BLOCK, z)
            if ring or shape == 'open':
                cols = (box[2] * 2 + B // 2) // B
                rows = max(1, (box[3] * 2 + B // 2) // B)
                x0, y0 = cx - cols * B // 2, cy - rows * B // 2
                c0, c1 = box[4], box[5]
                span = cols * B
                cut = 0 if rd is None or cols < 4 or rows < 4 else 2 if rd >= 67 else 1 if rd >= 34 else 0
                for r in range(rows):
                    for col in range(cols):
                        if cut and min(r, rows - 1 - r) + min(col, cols - 1 - col) < cut:
                            continue
                        if ring and 0 < r < rows - 1 and 0 < col < cols - 1:
                            continue
                        # A block whose middle is under the lid is left out.
                        if (c0 or c1) and r * B + B // 2 < c0 + (c1 - c0) * (col * B + B // 2) // span:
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
                c.arc(cx, cy + sized(8, z), (sized(34, z) * w) >> 10, squeezed(sized(16, z), op, 3), sized(8, z), True, fg, bg)
            else:
                c.arc(cx, cy + sized(D.HAPPY[3], z), (sized(D.HAPPY[0], z) * w) >> 10, squeezed(sized(D.HAPPY[1], z), op, 3), sized(D.HAPPY[2], z), True, fg, bg)
            return
        if shape == 'closed':
            if t == 'scanner':
                c.arc(cx, cy + 2, (sized(34, z) * w) >> 10, squeezed(sized(10, z), op, 2), sized(6, z), False, fg, bg)
            else:
                c.arc(cx, cy + 4, (sized(26, z) * w) >> 10, squeezed(sized(12, z), op, 2), sized(7, z), False, fg, bg)
            return
        if shape == 'heart':
            self._heart(c, cx, cy, shrunk(sized(22, z) + (3 if anim else 0), op), self.accent)
            return
        if shape == 'star':
            c.poly([(cx + x, cy + y) for x, y in _star(shrunk((sized(31, z) * w) >> 10, op))], fg)
            return
        if shape == 'spiral':
            turn = (anim * 0.75 * side) % (math.pi * 2)
            c.line([(cx + x, cy + y) for x, y in _spiral(turn, shrunk(sized(26, z), op))], 5, fg)
            return

        ew, eh = box[2], box[3]
        if rd is not None:
            # Corners as round as the slider says, in the theme's own style.
            c.block(cx, cy, ew, eh, rd, fg)
            if t == 'scanner':
                if eh > 6:
                    c.block(cx, cy, ew - 5, max(1, eh - 7), rd, self.inner)
            elif t != 'anime' and ring and eh > 14:
                c.block(cx, cy, ew - 10, eh - 10, rd, bg)
        elif t == 'classic':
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
        if t == 'anime':
            if rd is None:
                c.ellipse(cx, cy, ew, eh, fg)
            if eh > 10:
                c.ellipse(cx, cy + (eh * 31 + 128 >> 8), ew * 154 + 128 >> 8, eh * 169 + 128 >> 8, self.iris)
                c.ellipse(cx - (ew * 77 + 128 >> 8), cy - (eh * 90 + 128 >> 8), 9 if ring else 7, 9 if ring else 7, self.white)
                c.ellipse(cx + (ew * 77 + 128 >> 8), cy + (eh * 82 + 128 >> 8), 3, 3, self.white)
        c0, c1 = box[4], box[5]
        if c0 or c1:
            # The lid: a slice off the top in the background colour, as deep at each edge as the face asks.
            top = cy - eh - 1
            c.poly(((cx - ew - 2, top), (cx + ew + 2, top), (cx + ew + 2, top + c1), (cx - ew - 2, top + c0)), bg)

    def _mouth(self, c, kind, sub):
        fg, bg = self.fg, self.bg
        if kind == 'none':
            return
        if self.theme == 'pixel':
            B = D.PIXEL_MOUTH_BLOCK
            if kind == 'dots':
                for i in range(3):
                    c.rrect(108 + i * 12, 186 - (3 if i == sub else 0), B - 1, B - 1, 0, fg)
            elif kind == 'talk' or kind == 'rest':
                c.sprite(D.PIXEL_TALK[sub if kind == 'talk' else 0], 120, 186, B, fg)
            else:
                c.sprite(D.PIXEL_MOUTHS[kind], 120, 186, B, fg)
            return
        if kind == 'talk':
            # Open as far as the voice is loud: a pill for a murmur, a rounder and rounder O after that.
            if sub < 2:
                c.rrect(120, 186, 20, 8, 4, fg)
            else:
                c.ellipse(120, 186, 8 + 2 * sub, 3 * sub, fg)
                c.ellipse(120, 186, 4 + 2 * sub, 3 * sub - 4, bg)
        elif kind == 'rest':
            c.rrect(120, 186, 16, 5, 2, fg)
        elif kind == 'smile':
            c.arc(120, 180, 18, 9, 5, False, fg, bg)
        elif kind == 'grin':
            c.ellipse(120, 178, 20, 13, fg, 0b1100)
        elif kind == 'frown':
            c.arc(120, 192, 16, 8, 5, True, fg, bg)
        elif kind == 'o':
            c.ellipse(120, 186, 8, 9, fg)
            c.ellipse(120, 186, 4, 5, bg)
        elif kind == 'dots':
            for i in range(3):
                c.ellipse(100 + i * 20, 186 - (3 if i == sub else 0), 5, 5, fg)
        elif kind == 'listen':
            # Wider while it hears something.
            c.arc(120, 176, (26, 28, 30, 30, 33)[sub], 9, 5, False, fg, bg)
        elif kind == 'flat':
            c.rrect(120, 186, 30, 6, 3, fg)
        elif kind == 'wave':
            c.line([(120 + x, 186 + (-4 if i % 2 else 4)) for i, x in enumerate((-18, -12, -6, 0, 6, 12, 18))], 4, fg)
        elif kind == 'small':
            c.arc(120, 182, 10, 6, 4, False, fg, bg)

    def _extra(self, c, kind, f):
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
