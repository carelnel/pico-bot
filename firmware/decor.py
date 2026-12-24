# Seasonal looks: small things that float across the face for a few days a year (snow, hearts, bats,
# a string of lights). season_data.py says what each look is made of; this file moves the bits and
# draws them. Only loaded while a look is on.
#
# Where a bit is at any moment is whole-number arithmetic on the time, the same sums as bitAt() in
# shared/seasons.ts, so the robot and the portal's preview agree. A bit that is over an eye, the
# mouth or the corner with the Zzz is drawn by the face as part of that patch (behind the eye); one
# that is on bare screen is drawn here, as a tiny patch of its own.
import framebuf

from gc9a01 import rgb565


class Bit:
    def __init__(self, spec, colors, bg):
        frames, self.frame_ms, scale, color, self.kind, self.x0, self.y0, self.ms_per_px, self.sway, self.phase = spec
        self.w = len(frames[0][0]) * scale
        self.h = len(frames[0]) * scale
        c = rgb565(colors.get(color, color))
        self.pics = []
        for rows in frames:
            buf = bytearray(self.w * self.h * 2)
            fb = framebuf.FrameBuffer(buf, self.w, self.h, framebuf.RGB565)
            fb.fill(bg)
            for r, row in enumerate(rows):
                for col, ch in enumerate(row):
                    if ch == '#':
                        fb.fill_rect(col * scale, r * scale, scale, scale, c)
            self.pics.append((buf, fb))
        self.x = self.y = self.f = 0
        self.ox = self.oy = self.of = -1        # where and what it was last drawn as (-1: nowhere yet)
        self.parts = 0                          # which patches of the face it is over now (one bit each)
        self.inside = False                     # wholly inside one of them: the face draws it, not this file
        self.rubbed = False                     # rubbed out at (ex, ey) in this step
        self.ex = self.ey = -1

    def place(self, t):
        w, h = self.w, self.h
        p = ((t + self.phase) >> 2) & 1023
        s = (self.sway * (p - 256 if p < 512 else 768 - p)) >> 8
        s -= s & 1
        x = self.x0
        y = self.y0
        kind = self.kind
        if kind == 'fall' or kind == 'rise':
            y = (y + t // self.ms_per_px) % (241 - h)
            y -= y & 1
            if kind == 'rise':
                y = 240 - h - y
            x += s
        elif kind == 'drift':
            x = (x + t // self.ms_per_px) % (241 - w)
            x -= x & 1
            y += s
        self.x = 0 if x < 0 else 240 - w if x > 240 - w else x
        self.y = 0 if y < 0 else 240 - h if y > 240 - h else y
        self.f = ((t + self.phase) // self.frame_ms) % len(self.pics)


class Decor:
    def __init__(self, season, key, bg_hex, fg_hex, accent_hex, parts):
        colors = {'eye': fg_hex, 'accent': (season.get('colors') or {}).get('accent') or accent_hex}
        self.bg = rgb565(bg_hex)
        self.name = key
        self.parts = parts                      # the face's patches: (x, y, w, h) each
        self.bits = [Bit(spec, colors, self.bg) for spec in season['bits']]
        self.keys = [0] * len(parts)            # goes up whenever something over that patch changed
        self.drawn = 0                          # how many small patches this file has sent to the screen

    def fresh(self):
        """The screen was wiped: nothing is anywhere yet."""
        for b in self.bits:
            b.ox = b.oy = b.of = -1

    def key(self, i):
        return self.keys[i]

    def _over(self, b, x, y):
        """Which patches a bit at x, y touches (one bit of the answer each), and whether one holds all of it."""
        mask = 0
        b.inside = False
        bit = 1
        for px, py, pw, ph in self.parts:
            if x < px + pw and x + b.w > px and y < py + ph and y + b.h > py:
                mask |= bit
                if x >= px and y >= py and x + b.w <= px + pw and y + b.h <= py + ph:
                    b.inside = True
            bit <<= 1
        return mask

    def step(self, t, d, bg):
        """Moves every bit to where it is at time t; redraws the ones on bare screen that moved."""
        keys = self.keys
        moved = False
        for b in self.bits:
            b.place(t)
            b.rubbed = False
            if b.x == b.ox and b.y == b.oy and b.f == b.of:
                continue
            moved = True
            was = b.parts
            was_inside = b.inside
            b.parts = self._over(b, b.x, b.y)
            touched = was | b.parts
            i = 0
            while touched:
                if touched & 1:
                    keys[i] = (keys[i] + 1) & 0xFFFF
                touched >>= 1
                i += 1
            b.ex, b.ey = b.ox, b.oy
            if b.ox >= 0 and not was_inside:
                # Rub it out where it was. A patch of the face it was partly over is redrawn after this.
                d.fill_rect(b.ox, b.oy, b.w, b.h, bg)
                self.drawn += 1
                b.rubbed = True
            b.of = -2       # to be drawn below
        if not moved:
            return
        for b in self.bits:
            if b.of == -2:
                b.ox, b.oy, b.of = b.x, b.y, b.f
            elif b.inside or not self._rubbed_over(b):
                continue    # it stayed put, and nothing was rubbed out over it
            if not b.inside:
                d.blit(b.pics[b.f][0], b.x, b.y, b.w, b.h)
                self.drawn += 1

    def _rubbed_over(self, b):
        for o in self.bits:
            if o.rubbed and o.ex < b.x + b.w and o.ex + o.w > b.x and o.ey < b.y + b.h and o.ey + o.h > b.y:
                return True
        return False

    def under(self, canvas, i):
        """Draws the bits that are over patch i into its picture, before the eye or mouth goes on top."""
        bit = 1 << i
        fb = canvas.fb
        for b in self.bits:
            if b.parts & bit:
                fb.blit(b.pics[b.f][1], b.x - canvas.ox, b.y - canvas.oy, self.bg)
