# What makes the face look alive: how one expression turns into the next, when the eyes blink, where
# they glance, how they breathe, nod and follow the voice. It decides all of that and draws nothing:
# face.py asks it, many times a second, what the eyes are doing right now.
#
# This is shared/life.ts in MicroPython, line for line: the portal's preview runs that one, and a test
# steps the two side by side and expects the same numbers. Everything is whole-number arithmetic (sizes
# in 1024ths, positions in 16ths of a pixel, time in milliseconds): the two agree exactly, and nothing
# is left behind in memory for the tidy-up to stop and collect in the middle of a blink.
import face_data as D

N = D.LIFE
POSES = D.POSES
EYES = D.POSE_EYES
MOVES = D.EYE_MOVES
BOUNCE = (0, -2, -4, -2)

OUT_MS = N['squashOutMs']
IN_MS = N['squashInMs']
LERP_MS = N['blendMs']
SQ_MIN = N['squashMin']
OVER = N['overshoot']
B_CLOSE = N['blinkCloseMs']
B_SHUT = N['blinkShutMs']
B_OPEN = N['blinkOpenMs']
B_MIN = N['blinkMin']
TAU = N['gazeTauMs']
GAZE_X = N['gazeX']
GAZE_Y = N['gazeY']
BREATHE_MS = N['breatheMs']
BREATHE = N['breathe']
TALK = N['talkSteps']
TALK_FALL = N['talkFallMs']
HEAR = N['hearSteps']
BLINK_PCT = N['blinkPct']


def smooth(x):
    """0..256 in, 0..256 out: slow, fast, slow."""
    return (x * x * (768 - 2 * x)) >> 16


class Eye:
    def __init__(self):
        self.shape = 'open'
        self.to = 'open'
        # Where the blend started, where it is going, where it is now: [w, h, dy, lid at the nose, lid outside].
        self.a = [1024, 1024, 0, 0, 0]
        self.b = [1024, 1024, 0, 0, 0]
        self.v = [1024, 1024, 0, 0, 0]
        self.sq = 1024              # squeezed shut by this much for a change of shape (1024 = not at all)
        self.squashed = False
        self.out = [1024, 1024, 0, 0, 0, 1024]      # what to draw: the five above, and how far open


class Life:
    def __init__(self, seed=1):
        self.t = 0
        self.seed = (seed % 65536) + 1
        self.blink_ms = 4000
        self.look_around = True
        self.size = 100             # the sliders for the eyes: percent of the theme's size,
        self.eye_dx = EYE_DX        # and how far each eye sits from the middle
        self.steady = False     # steady eyes: no leaning toward where they look, no breathing
        self.key = 'neutral'        # the expression asked for
        self.shown_key = 'neutral'  # the one whose mouth and extras show (it changes halfway through a blend)
        self.shown = POSES['neutral']
        self.eyes = (Eye(), Eye())
        self.blend = -1
        self.out_ms = 0
        self.in_ms = 0
        self.lerp_ms = 0
        self.bt = -1
        self.bl = 2500
        self.again = False
        self.bo = 1024
        self.gx = 0
        self.gy = 0
        self.tx = 0
        self.ty = 0
        self.gl = 2000
        self.away = False
        self.held = 0
        self.mv = None
        self.me = 0
        self.ox = 0
        self.oy = 0
        self.env = 0
        self.talk = -1              # -1 while it is not talking; otherwise how far the mouth is open, 0 to 4
        self.heard = 0              # while listening: how much it hears, 0 to 2
        self.henv = 0
        self.frame = 0              # goes up 25 times a second, for the little loops (a beating heart, Zzz)
        self.snap('neutral')

    def rand(self, n):
        self.seed = (self.seed * 75 + 74) % 65537
        return self.seed % n

    def snap(self, key):
        """Shows an expression at once, with no blend."""
        if key not in POSES:
            key = 'neutral'
        self.key = self.shown_key = key
        self.shown = POSES[key]
        sides = EYES[key]
        for i in range(2):
            e = self.eyes[i]
            n = sides[i]
            for k in range(5):
                e.a[k] = e.b[k] = e.v[k] = n[k + 1]
            e.shape = e.to = n[0]
            e.sq = 1024
            e.squashed = False
        self.blend = -1

    def pose(self, key, slow=256):
        """Turns the face into this expression. `slow` stretches the change (256 = the usual speed)."""
        if key not in POSES:
            key = 'neutral'
        if key == self.key and self.blend < 0:
            return
        self.key = key
        sides = EYES[key]
        for i in range(2):
            e = self.eyes[i]
            n = sides[i]
            for k in range(5):
                e.a[k] = e.v[k]
                e.b[k] = n[k + 1]
            e.to = n[0]
            e.squashed = False
        self.out_ms = (OUT_MS * slow) >> 8
        self.in_ms = (IN_MS * slow) >> 8
        self.lerp_ms = (LERP_MS * slow) >> 8
        self.blend = 0

    def pop_in(self):
        """The eyes pop open into the face that is showing: after the clock, the network or a message."""
        self.snap(self.key)
        self.out_ms = 0
        self.in_ms = IN_MS
        self.lerp_ms = 0
        for e in self.eyes:
            e.sq = SQ_MIN
            e.squashed = True
        self.blend = 0

    def speak(self, level):
        """How loud it is talking right now, 0 to 255, or -1 when it stops."""
        if level < 0:
            self.talk = -1
            self.env = 0
            return
        if level > self.env:
            self.env = level
        if self.talk < 0:
            self.talk = 0

    def hear(self, level):
        if level > self.henv:
            self.henv = level

    def look(self, x, y, ms=3000):
        self.tx = x * 16
        self.ty = y * 16
        self.held = ms
        self.mv = None

    def move(self, name):
        """A nod, a shake of the eyes, a roll."""
        m = MOVES.get(name)
        if not m:
            return
        self.mv = m
        self.me = 0
        self.held = 0

    def step(self, dt):
        """Moves everything on by `dt` milliseconds."""
        self.t = (self.t + dt) & 0x0FFFFFFF
        # --- one expression turning into another ---
        if self.blend >= 0:
            self.blend += dt
            b = self.blend
            if b >= self.out_ms and self.shown_key != self.key:
                self.shown_key = self.key
                self.shown = POSES[self.key]
            busy = False
            for e in self.eyes:
                v = e.v
                if e.to != e.shape:
                    # Another kind of eye: squeeze the old one shut first.
                    if b < self.out_ms:
                        x = (b * 256) // self.out_ms
                        e.sq = 1024 - (((1024 - SQ_MIN) * ((x * x) >> 8)) >> 8)
                        busy = True
                        continue
                    e.shape = e.to
                    e.squashed = True
                    for k in range(5):
                        v[k] = e.b[k]
                if e.squashed:
                    # ...then the new one opens, a touch too far, and settles.
                    x = ((b - self.out_ms) * 256) // self.in_ms if self.in_ms > 0 else 256
                    if x >= 256:
                        e.sq = 1024
                        e.squashed = False
                    else:
                        busy = True
                        if x < 192:
                            y = 256 - (x * 256) // 192
                            e.sq = 1024 + OVER - (((1024 + OVER - SQ_MIN) * ((y * y) >> 8)) >> 8)
                        else:
                            e.sq = 1024 + ((OVER * (256 - x)) >> 6)
                elif b < self.lerp_ms:
                    s = smooth((b * 256) // self.lerp_ms)
                    a = e.a
                    to = e.b
                    for k in range(5):
                        v[k] = a[k] + (((to[k] - a[k]) * s) >> 8)
                    busy = True
                else:
                    for k in range(5):
                        v[k] = e.b[k]
            if not busy:
                self.blend = -1
        p = self.shown
        # --- blinking ---
        if p['blink'] and self.blink_ms > 0:
            if self.bt < 0:
                self.bl -= dt
                if self.bl <= 0:
                    self.bt = 0
                    if self.again:
                        self.again = False
                        self.bl = self._next_blink()
                    elif self.rand(100) < N['doubleBlinkPct']:
                        self.again = True
                        self.bl = N['doubleBlinkGapMs']
                    else:
                        self.bl = self._next_blink()
        else:
            self.bt = -1
            self.again = False
        self.bo = 1024
        if self.bt >= 0:
            self.bt += dt
            e = self.bt
            if e < B_CLOSE:
                x = (e * 256) // B_CLOSE
                self.bo = 1024 - (((1024 - B_MIN) * ((x * x) >> 8)) >> 8)
            elif e < B_CLOSE + B_SHUT:
                self.bo = B_MIN
            elif e < B_CLOSE + B_SHUT + B_OPEN:
                y = 256 - ((e - B_CLOSE - B_SHUT) * 256) // B_OPEN
                self.bo = 1024 - (((1024 - B_MIN) * ((y * y) >> 8)) >> 8)
            else:
                self.bt = -1
        # --- where the eyes look ---
        gaze = p['gaze']
        if self.mv:
            self.me += dt
            m = self.mv
            last = m[-1]
            if self.me >= last[0]:
                self.mv = None
                self.tx = last[1] * 16
                self.ty = last[2] * 16
                self.away = False
                self.gl = 600
            else:
                i = 1
                while m[i][0] <= self.me:
                    i += 1
                k0 = m[i - 1]
                k1 = m[i]
                s = smooth(((self.me - k0[0]) * 256) // (k1[0] - k0[0]))
                self.gx = self.tx = k0[1] * 16 + (((k1[1] - k0[1]) * 16 * s) >> 8)
                self.gy = self.ty = k0[2] * 16 + (((k1[2] - k0[2]) * 16 * s) >> 8)
        elif self.held > 0:
            self.held -= dt
        elif gaze:
            self.tx = gaze[0] * 16
            self.ty = gaze[1] * 16
        elif not self.look_around:
            self.tx = self.ty = 0
        else:
            self.gl -= dt
            if self.gl <= 0:
                was = self.tx
                if self.away and self.rand(100) < 65:
                    # Back to whoever is in front of it, never to quite the same spot.
                    self.tx = (self.rand(3) - 1) * 16
                    self.ty = (self.rand(3) - 1) * 8
                    self.away = False
                    self.gl = (1800 + self.rand(3400)) * (2 if self.talk >= 0 else 1)
                else:
                    self.tx = GAZE_X[self.rand(6)] * 16
                    self.ty = GAZE_Y[self.rand(6)] * 16
                    self.away = True
                    self.gl = 450 + self.rand(500 if self.talk >= 0 else 1300)
                jump = self.tx - was if self.tx > was else was - self.tx
                if jump > 190 and self.bt < 0 and p['blink'] and self.blink_ms > 0 and self.rand(100) < N['gazeBlinkPct']:
                    self.bt = 0
        if not self.mv:
            k = (dt * 256) // (dt + TAU)
            d = self.tx - self.gx
            if -6 < d < 6:
                self.gx = self.tx
            else:
                self.gx += ((d * k) >> 8) or (1 if d > 0 else -1)
            d = self.ty - self.gy
            if -6 < d < 6:
                self.gy = self.ty
            else:
                self.gy += ((d * k) >> 8) or (1 if d > 0 else -1)
        # --- a bounce, a tremble ---
        self.ox = self.oy = 0
        motion = p['motion']
        if motion == 'bounce':
            self.oy = BOUNCE[(self.t // 120) % 4]
        elif motion == 'tremble':
            self.ox = 1 if (self.t // 60) % 2 else -1
        # --- the voice ---
        if self.talk >= 0:
            e = self.env
            # A little slack either way, so a steady voice doesn't make the mouth flutter.
            lv = self.talk
            while lv < 4 and e >= TALK[lv] + 6:
                lv += 1
            while lv > 0 and e < TALK[lv - 1] - 6:
                lv -= 1
            self.talk = lv
            self.env -= (dt * 255) // TALK_FALL
            if self.env < 0:
                self.env = 0
        self.heard = 2 if self.henv >= HEAR[1] else 1 if self.henv >= HEAR[0] else 0
        self.henv -= (dt * 255) // 400
        if self.henv < 0:
            self.henv = 0
        # --- what to draw ---
        self.frame = self.t // 40
        ph = ((self.t % BREATHE_MS) * 1024) // BREATHE_MS
        tri = ph - 256 if ph < 512 else 768 - ph
        still = self.blend < 0 and self.bt < 0
        for i in range(2):
            e = self.eyes[i]
            o = e.out
            v = e.v
            o[0] = v[0]
            h = v[1]
            op = e.sq
            if e.shape == 'open' or e.shape == 'ring':
                # The eye on the side it looks to is a little taller: the face seems to turn that way.
                if not self.steady:
                    h += (h * (self.gx if i else -self.gx) * 17) >> 16
                    if still:
                        h += (h * BREATHE * tri) >> 18
                op = (op * self.bo) >> 10
            o[1] = h
            o[2] = v[2]
            o[3] = v[3]
            o[4] = v[4]
            o[5] = op

    def _next_blink(self):
        return (((self.blink_ms * (50 + self.rand(100))) // 100) * BLINK_PCT.get(self.shown_key, 100)) // 100


# --- from numbers to pixels: the same sums as the preview ------------------------------------------

G = D.GEOMETRY
EYE_Y, EYE_DX = G['eye_y'], G['eye_dx']
HALF_W, HALF_H = G['eye_box'][0] >> 1, G['eye_box'][1] >> 1


def sized(n, percent):
    """A size in pixels at `percent` of what it was (the size slider)."""
    return (n * percent + 50) // 100


def eye_box(life, side, rx, ry, wide, tall, cut, into):
    """Where an eye goes and how big it is, in whole pixels, written into `into`:
    [cx, cy, half width, half height, lid at its left edge, lid at its right edge]."""
    e = life.eyes[0 if side < 0 else 1]
    o = e.out
    mid = 120 + side * life.eye_dx
    cx = mid + ((life.gx + 8) >> 4) + life.ox
    cy = EYE_Y + ((life.gy + o[2] + 8) >> 4) + life.oy
    ew = sized(rx, life.size)
    eh = sized(ry, life.size)
    if e.shape == 'open' or e.shape == 'ring':
        ew = (ew * o[0] * wide + 524288) >> 20
        eh = (((eh * o[1] * (o[5] >> 2)) >> 8) * tall + 524288) >> 20
        if eh < 2:
            eh = 2
        # An eye never leaves its own patch of the screen: only that patch is redrawn.
        room = HALF_H - eh - 1
        if room < 0:
            eh += room
            room = 0
        if cy > EYE_Y + room:
            cy = EYE_Y + room
        elif cy < EYE_Y - room:
            cy = EYE_Y - room
        room = HALF_W - ew
        if room < 0:
            ew += room
            room = 0
        if cx > mid + room:
            cx = mid + room
        elif cx < mid - room:
            cx = mid - room
    else:
        # Arches, stars, hearts and spirals have their own widths; the widest (a happy arch) leaves this much room to glance in.
        room = HALF_W - sized(36, life.size)
        if room < 0:
            room = 0
        if cx > mid + room:
            cx = mid + room
        elif cx < mid - room:
            cx = mid - room
    full = (2 * eh * cut + 512) >> 10
    inner = (full * o[3] + 128) >> 8
    outer = (full * o[4] + 128) >> 8
    into[0] = cx
    into[1] = cy
    into[2] = ew
    into[3] = eh
    into[4] = outer if side < 0 else inner
    into[5] = inner if side < 0 else outer


def squeezed(size, open_, least):
    """A size that follows how far open the eye is: a happy arch flattening before it changes."""
    s = (size * open_ + 512) >> 10
    return least if s < least else s


def shrunk(size, open_):
    """Hearts, stars and spirals shrink a little rather than flatten."""
    return (size * (410 + ((open_ * 614) >> 10)) + 512) >> 10
