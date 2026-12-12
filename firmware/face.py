# The robot's face on the round screen: eyes for each expression, blinking, glancing around, a
# "neural network" that lights up while the AI thinks, and big text for the pairing code.
# The same shapes are drawn by the portal's preview (RobotFace.vue), in the same 240 x 240 pixels.
import framebuf
import random
import time
from array import array

from gc9a01 import mix, rgb565

EYE_W, EYE_H = 76, 100       # the box each eye is drawn in (room to glance around)
EYE_Y = 108                  # eye centre, from the top
EYE_DX = 48                  # eye centre, from the middle
MOUTH_X, MOUTH_Y, MOUTH_W, MOUTH_H = 60, 160, 120, 36


class Face:
    def __init__(self, display, cfg, neural_size=120):
        self.d = display
        self.neural_size = neural_size
        size = max(EYE_W * EYE_H, neural_size * neural_size, MOUTH_W * MOUTH_H) * 2
        self.buf = bytearray(size)          # one scratch buffer, reused for every part of the face
        self.expression = 'neutral'
        self.mode = 'eyes'                  # eyes, neural, text
        self.gaze = [0.0, 0.0]
        self.gaze_target = [0, 0]
        self.open = 1.0
        self.next_blink = time.ticks_add(time.ticks_ms(), 3000)
        self.blink_phase = 0
        self.next_glance = time.ticks_add(time.ticks_ms(), 2500)
        self.dirty = True
        self.mouth_dirty = True
        self.frame = 0
        self._drawn = None
        self.text_lines = None
        self.configure(cfg)
        self.d.fill(self.bg)

    def configure(self, cfg):
        self.cfg = cfg
        self.bg = rgb565(cfg.get('backgroundColor', '#0b0f18'))
        self.fg_hex = cfg.get('eyeColor', '#93e3fb')
        self.fg = rgb565(self.fg_hex)
        nn = cfg.get('neuralColor', '#ab77ff')
        self.nn = rgb565(nn)
        self.nn_dim = rgb565(mix(cfg.get('backgroundColor', '#0b0f18'), nn, 0.3))
        self.nn_glow = rgb565(mix(nn, '#ffffff', 0.6))
        self.d.brightness(cfg.get('brightness', 80))
        self.dirty = self.mouth_dirty = True
        self._drawn = None

    def fb(self, w, h):
        return framebuf.FrameBuffer(self.buf, w, h, framebuf.RGB565)

    # --- what to show ---------------------------------------------------------------------

    def set(self, expression):
        if expression != self.expression or self.mode != 'eyes':
            self.expression = expression
            if self.mode != 'eyes':
                self.mode = 'eyes'
                self.d.fill(self.bg)
            self.dirty = self.mouth_dirty = True
            self._drawn = None

    def neural(self, on):
        if on and self.mode != 'neural':
            self.mode = 'neural'
            self.d.fill(self.bg)
            self._nn_setup()
        elif not on and self.mode == 'neural':
            self.mode = 'eyes'
            self.d.fill(self.bg)
            self.dirty = self.mouth_dirty = True
            self._drawn = None

    def show_text(self, *lines):
        """Big text in the middle of the face, e.g. ('PAIR', '4821')."""
        self.mode = 'text'
        self.text_lines = lines
        self.d.fill(self.bg)
        y = 120 - len(lines) * 26
        for i, line in enumerate(lines):
            scale = 5 if i == len(lines) - 1 else 3
            self._big_text(str(line)[:7], y, scale, self.fg if i == len(lines) - 1 else rgb565(mix(self.fg_hex, '#000000', 0.35)))
            y += 8 * scale + 12

    def _big_text(self, text, y, scale, color):
        mono = bytearray(len(text) * 8)
        small = framebuf.FrameBuffer(mono, len(text) * 8, 8, framebuf.MONO_HLSB)
        small.text(text, 0, 0, 1)
        w, h = len(text) * 8 * scale, 8 * scale
        fb = self.fb(w, h)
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
        self.frame += 1
        if self.mode == 'neural':
            self._nn_frame()
            return
        if self.mode != 'eyes':
            return
        blink_every = self.cfg.get('blinkEverySeconds', 4)
        if blink_every and time.ticks_diff(now, self.next_blink) > 0 and self.expression in ('neutral', 'listening', 'surprised', 'thinking', 'angry', 'sad', 'wink', 'love'):
            self.blink_phase = 1
            self.next_blink = time.ticks_add(now, int(blink_every * 1000 * (0.6 + random.random() * 0.8)))
        if self.blink_phase:
            self.open = (1.0, 0.55, 0.15, 0.08, 0.3, 0.7, 1.0)[min(self.blink_phase, 6)]
            self.blink_phase = self.blink_phase + 1 if self.blink_phase < 6 else 0
            self.dirty = True
        if self.cfg.get('lookAround', True) and time.ticks_diff(now, self.next_glance) > 0:
            self.gaze_target = [random.choice((-9, -5, 0, 0, 5, 9)), random.choice((-6, 0, 0, 4))]
            self.next_glance = time.ticks_add(now, random.randint(1800, 5000))
        for i in (0, 1):
            step = (self.gaze_target[i] - self.gaze[i]) * 0.35
            if abs(step) > 0.3:
                self.gaze[i] += step
                self.dirty = True
        if self.expression == 'thinking' and self.frame % 4 == 0:
            self.mouth_dirty = True
        self.draw()

    def look(self, x, y=0):
        self.gaze_target = [x, y]
        self.next_glance = time.ticks_add(time.ticks_ms(), 4000)

    def draw(self):
        state = (self.expression, int(self.gaze[0]), int(self.gaze[1]), self.open)
        if self.dirty and state != self._drawn:
            for side in (-1, 1):
                fb = self.fb(EYE_W, EYE_H)
                fb.fill(self.bg)
                self._eye(fb, side, EYE_W // 2 + int(self.gaze[0]), EYE_H // 2 + int(self.gaze[1]))
                self.d.blit(self.buf, 120 + side * EYE_DX - EYE_W // 2, EYE_Y - EYE_H // 2, EYE_W, EYE_H)
            self._drawn = state
        self.dirty = False
        if self.mouth_dirty:
            fb = self.fb(MOUTH_W, MOUTH_H)
            fb.fill(self.bg)
            self._mouth(fb)
            self.d.blit(self.buf, MOUTH_X, MOUTH_Y, MOUTH_W, MOUTH_H)
            self.mouth_dirty = False

    # --- shapes ---------------------------------------------------------------------------

    def _rrect(self, fb, cx, cy, w, h, r, c):
        r = min(r, w // 2, h // 2)
        x, y = cx - w // 2, cy - h // 2
        fb.fill_rect(x + r, y, w - 2 * r, h, c)
        fb.fill_rect(x, y + r, w, h - 2 * r, c)
        for ex, ey in ((x + r, y + r), (x + w - r - 1, y + r), (x + r, y + h - r - 1), (x + w - r - 1, y + h - r - 1)):
            fb.ellipse(ex, ey, r, r, c, True)

    def _arc(self, fb, cx, cy, rx, ry, thick, up, c):
        """A thick arch: up=True is ^ (happy), up=False is a closed, sleepy eye."""
        mask = 0b0011 if up else 0b1100
        fb.ellipse(cx, cy, rx, ry, c, True, mask)
        fb.ellipse(cx, cy, rx - thick, max(1, ry - thick), self.bg, True, mask)
        e = thick // 2
        fb.ellipse(cx - rx + e, cy, e, e, c, True)
        fb.ellipse(cx + rx - e, cy, e, e, c, True)

    def _heart(self, fb, cx, cy, s, c):
        fb.ellipse(cx - s // 2, cy - s // 3, s // 2 + 1, s // 2 + 1, c, True)
        fb.ellipse(cx + s // 2, cy - s // 3, s // 2 + 1, s // 2 + 1, c, True)
        fb.poly(0, 0, array('h', [cx - s - 1, cy - s // 4, cx + s + 1, cy - s // 4, cx, cy + s]), c, True)

    def _eye(self, fb, side, cx, cy):
        e, c = self.expression, self.fg
        w, h = 52, max(6, int(82 * self.open))
        if e == 'happy' or (e == 'wink' and side == 1):
            self._arc(fb, cx, cy + 10, 26, 24, 12, True, c)
        elif e == 'sleepy':
            self._arc(fb, cx, cy + 4, 26, 12, 7, False, c)
        elif e == 'surprised':
            oh = max(6, int(42 * self.open))
            fb.ellipse(cx, cy, 28, oh, c, True)
            if oh > 14:
                fb.ellipse(cx, cy, 18, oh - 11, self.bg, True)
        elif e == 'love':
            self._heart(fb, cx, cy, 24 if self.open > 0.5 else 18, rgb565('#ff5c8a'))
        elif e == 'thinking' and side == 1:
            self._rrect(fb, cx, cy - 12, 44, max(6, int(44 * self.open)), 14, c)
        else:
            self._rrect(fb, cx, cy, w, h, 20, c)
            top = cy - h // 2 - 1
            x0, x1 = cx - w // 2 - 1, cx + w // 2 + 1
            cut = int(h * 0.45)
            if e == 'angry':
                # inner top corner cut away: brows pulled down towards the nose
                pts = [x0, top, x1, top, x1, top + cut] if side == -1 else [x0, top, x1, top, x0, top + cut]
                fb.poly(0, 0, array('h', pts), self.bg, True)
            elif e == 'sad':
                pts = [x0, top, x1, top, x0, top + cut] if side == -1 else [x0, top, x1, top, x1, top + cut]
                fb.poly(0, 0, array('h', pts), self.bg, True)

    def _mouth(self, fb):
        e, c = self.expression, self.fg
        if e == 'thinking':
            lit = (self.frame // 4) % 3
            for i in range(3):
                fb.ellipse(MOUTH_W // 2 - 20 + i * 20, MOUTH_H // 2 + (-3 if i == lit else 0), 5, 5, c, True)
        elif e == 'listening':
            self._arc(fb, MOUTH_W // 2, 6, 30, 14, 5, False, c)
        elif e == 'surprised':
            fb.ellipse(MOUTH_W // 2, MOUTH_H // 2, 8, 9, c, True)
            fb.ellipse(MOUTH_W // 2, MOUTH_H // 2, 4, 5, self.bg, True)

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
        self.signals = []
        self.glow = [0] * len(self.nodes)

    def _nn_frame(self):
        n = self.neural_size
        fb = self.fb(n, n)
        fb.fill(self.bg)
        nodes = self.nodes
        for a, b in self.edges:
            fb.line(nodes[a][0], nodes[a][1], nodes[b][0], nodes[b][1], self.nn_dim)
        if len(self.signals) < 6 and random.random() < 0.5:
            starts = [i for i, e in enumerate(self.edges) if nodes[e[0]][2] == 0] if random.random() < 0.6 else range(len(self.edges))
            self.signals.append([random.choice(list(starts)), 0.0])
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
