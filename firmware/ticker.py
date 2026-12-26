# Something that runs for a while, on the face: the stopwatch, a timer, a focus session, counting,
# breathing along. shapes() builds the same list as the portal's preview (shared/ticker.ts, with the
# same sums) and the clock's own painter puts it on the screen, once a second. It keeps the time by
# itself: the server only says when something starts, stops or is put on hold. Only loaded while needed.
import time

from clock import DIM, _digit, _polar, _text, mix

RING = 60
BREATH = 32         # one breath in quarter seconds: four seconds in, four out


def ticker_time(s):
    h, m = s // 3600, s // 60 % 60
    return '%d:%02d:%02d' % (h, m, s % 60) if h else '%d:%02d' % (m, s % 60)


def step_of(card, ms):
    """Which picture it is on: it is only drawn again when this changes."""
    return ms // (250 if card['kind'] == 'breathe' else 1000)


def _digits(out, s, cy, color):
    dots = s.count(':')
    n = len(s) - dots
    w, h, t, gap, colon = (52, 88, 13, 12, 0) if n <= 2 else (34, 62, 10, 7, 12) if n <= 4 else (21, 42, 7, 5, 8)
    x = 120 - (n * w + dots * colon + (len(s) - 1) * gap) // 2
    y = cy - h // 2
    for ch in s:
        if ch == ':':
            r, cx = t // 2, x + colon // 2
            out.append(('e', cx, y + h // 3, r, r, color))
            out.append(('e', cx, y + h - h // 3, r, r, color))
            x += colon + gap
        else:
            _digit(out, ch, x, y, w, h, t, 'round', color, None)
            x += w + gap


def _icon(out, kind, tick, colors, dim):
    bg, fg, accent = colors['bg'], colors['fg'], colors['accent']
    if kind == 'stopwatch':
        # The button goes down on every other second, and its hand goes round.
        out.append(('r', 116, 31 if tick % 2 else 29, 8, 8, accent))
        out.append(('e', 120, 52, 16, 16, fg))
        out.append(('e', 120, 52, 12, 12, bg))
        out.append(('l', [[120, 52], _polar(120, 52, 8, (tick % 8) / 8)], 3, accent))
    elif kind == 'timer':
        # An hourglass: the sand is at the top, on its way, or at the bottom.
        k = tick % 4
        out.append(('p', [[107, 34], [133, 34], [120, 51]], dim))
        out.append(('p', [[107, 68], [133, 68], [120, 51]], dim))
        if k < 3:
            out.append(('p', [[110 + k * 3, 37 + k * 4], [130 - k * 3, 37 + k * 4], [120, 50]], accent))
        if k > 0:
            out.append(('p', [[110, 66], [130, 66], [120, 66 - k * 4]], accent))
        out.append(('l', [[105, 33], [135, 33]], 4, fg))
        out.append(('l', [[105, 69], [135, 69]], 4, fg))
    elif kind == 'focus':
        # A target, with its middle beating.
        for r, c in ((18, fg), (14, bg), (9, fg), (6, bg), (4 if tick % 2 else 3, accent)):
            out.append(('e', 120, 51, r, r, c))
    elif kind == 'music':
        # Two notes on a beam, bobbing along.
        y = 2 if tick % 2 else 0
        out.append(('e', 110, 64 + y, 6, 5, accent))
        out.append(('e', 130, 60 + y, 6, 5, accent))
        out.append(('l', [[115, 63 + y], [115, 43 + y]], 3, accent))
        out.append(('l', [[135, 59 + y], [135, 39 + y]], 3, accent))
        out.append(('l', [[115, 43 + y], [135, 39 + y]], 5, accent))
    else:
        # A cup, steaming.
        out.append(('e', 134, 57, 7, 7, fg))
        out.append(('e', 134, 57, 4, 4, bg))
        out.append(('r', 107, 49, 25, 17, fg))
        out.append(('e', 119, 66, 12, 4, fg))
        s = 2 if tick % 2 else -2
        out.append(('l', [[114, 43], [114 + s, 38], [114, 33]], 3, accent))
        out.append(('l', [[125, 43], [125 + s, 38], [125, 33]], 3, accent))


def shapes(card, ms, colors):
    """card: {kind, label, total, from, down, paused}. ms: how long it has been running."""
    bg, fg, accent = colors['bg'], colors['fg'], colors['accent']
    dim = mix(bg, fg, DIM)
    soft = mix(bg, fg, 0.6)
    out = [('r', 0, 0, 240, 240, bg)]
    kind, total, paused = card['kind'], card.get('total') or 0, card.get('paused')
    step = step_of(card, ms)

    if kind == 'breathe':
        # A circle that grows while you breathe in and shrinks while you breathe out.
        at = step % BREATH
        half = BREATH // 2
        r = 40 + (at if at < half else BREATH - 1 - at) * 3
        out.append(('e', 120, 120, 92, 92, dim))
        out.append(('e', 120, 120, 89, 89, bg))
        out.append(('e', 120, 120, r, r, mix(bg, fg, 0.35)))
        out.append(('e', 120, 120, r - 7, r - 7, fg))
        _text(out, 'IN' if at < half else 'OUT', 120, 110, 3, bg)
        breaths = total * 4 // BREATH
        gone = step // BREATH
        for i in range(breaths):
            x, y = _polar(120, 120, 107, (30 + (breaths - 1) * 1.5 - i * 3) / 60)
            out.append(('e', x, y, 4, 4, accent if i <= gone else dim))
        return out

    gone = min(step, total) if total else step
    up = kind in ('stopwatch', 'count')
    if kind == 'stopwatch':
        lit = step % RING
    elif kind == 'count':
        lit = (gone + 1) * RING // total
    else:
        lit = ((total - gone) * RING + total - 1) // total
    for i in range(RING):
        x, y = _polar(120, 120, 111, i / RING)
        on = i <= lit if kind == 'stopwatch' else i < lit if up else i >= RING - lit
        r = (2 if i % 5 else 3) + (1 if on else 0)
        out.append(('e', x, y, r, r, (soft if paused else accent) if on else dim))

    if kind == 'count':
        i = max(0, min(step, total - 1))
        first = card.get('from') or 0
        _digits(out, str(first - i if card.get('down') else first + i), 120, fg)
        return out

    # The hand that ticks: just inside the ring, a jump every second.
    if not paused:
        turn = (step if kind == 'stopwatch' else gone) % RING / RING
        out.append(('l', [_polar(120, 120, 90, turn), _polar(120, 120, 103, turn)], 5, fg))
    left = total - gone
    last = not up and not paused and left <= 10
    _icon(out, kind, 0 if paused else step, colors, dim)
    _digits(out, ticker_time(gone if up else left), 118, accent if last and step % 2 else soft if paused else fg)
    label = 'PAUSED' if paused else card.get('label')
    if label:
        _text(out, label, 120, 166, 2, accent if paused else soft)
    return out


class Ticker:
    """What Face.show_panel() draws. `seconds` of 0: for as long as it runs."""
    name = 'ticker'

    def __init__(self, face, card, at=0, seconds=0, under=None):
        self.f = face
        self.card = card
        self.seconds = seconds
        self.passing = card['kind'] in ('count', 'breathe')     # a small thing done together: it ends when you speak to it
        self.under = under if self.passing else None            # what it covers for that while (a timer), and gives back
        self.held = at if card.get('paused') else None
        self.began = time.ticks_add(time.ticks_ms(), -int(at))
        self.since = None
        self.fresh = True
        self.broken = None
        self._shown = None

    def at(self, now):
        return self.held if self.held is not None else max(0, time.ticks_diff(now, self.began))

    def over(self, now):
        if self.broken:
            return True
        if self.seconds and self.since is not None and time.ticks_diff(now, self.since) > self.seconds * 1000:
            return True
        total = self.card.get('total') or 0
        if self.held is None and total:
            # It is the server that calls out when a timer ends. Should that not come: a few seconds of 0:00, then the eyes.
            return self.at(now) >= total * 1000 + (0 if self.passing else 8000)
        # (The chip's own clock comes round again after days, so a stopwatch nobody stops leaves the face in time.)
        return self.at(now) > 360000000

    def awake(self, now):
        """Does it keep the robot from resting? For a few hours; a stopwatch that was forgotten does not."""
        return self.held is None and (self.since is None or time.ticks_diff(now, self.since) < 14400000)

    def tick(self):
        now = time.ticks_ms()
        if self.since is None:
            self.since = now
        ms = self.at(now)
        step = step_of(self.card, ms)
        if step == self._shown and not self.fresh:
            return
        self.fresh = False
        self._shown = step
        f = self.f
        try:
            f.painter().draw(shapes(self.card, ms, {'bg': f.bg_hex, 'fg': f.fg_hex, 'accent': f.accent_hex}))
        except Exception as e:
            self.broken = repr(e)
