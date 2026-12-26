# A sketch: a small drawing that goes with an answer (a die, a coin, tonight's moon), in place of the
# eyes while the robot says it and a few seconds longer. It comes inside a card (Face.show_card).
# shapes() builds the same list as the portal's preview (shared/sketch.ts, with the same sums) and the
# clock's own painter puts it on the screen. Only loaded while there is one to show.
import math
import time

from clock import CD, DIM, _polar, _r, _rbox, _sun, _text, mix
from ticker import _digits

SKETCH_MS = 125     # one picture of the movement
REST = {'dice': 11, 'coin': 12, 'hand': 7, 'ball': 13, 'guess': 8, 'number': 18, 'days': 8, 'sun': 10, 'moon': 10, 'clock': 8, 'water': 8, 'score': 4, 'alarm': 0}

GOLD = '#ffc531'
GOLD_EDGE = '#c98a12'
GOLD_DARK = '#7a5200'
BALL = '#2b2f3d'
WINDOW = '#2746c7'
WHITE = '#ffffff'
NIGHT = '#0a0f24'
BLACK = '#000000'


def step_of(s, ms):
    """Which picture it is on: it is only drawn again when this changes. An alarm clock goes on shaking."""
    step = ms // SKETCH_MS
    return step % 4 if s['kind'] == 'alarm' else min(step, REST[s['kind']])


def _star(cx, cy, inner, outer):
    return [_polar(cx, cy, inner if i % 2 else outer, i / 10) for i in range(10)]


def _tick(out, cx, cy, size, w, color):
    out.append(('l', [[cx - size, cy], [cx - size // 3, cy + size * 2 // 3], [cx + size, cy - size * 2 // 3]], w, color))


def _dice(out, s, step, bg, fg, accent, dim):
    rest = REST['dice'] - step
    hop = (30, 20, 8, 0, 10, 16, 10, 0, 5, 2, 0, 0)[step]
    cx, cy = 120 - 3 * rest, 116 - hop
    turn = -rest * 0.08
    out.append(('e', cx, 200, 56 - hop, 6, dim))
    # A square with round corners, whichever way it is turned.
    body, corners = [], []
    for i in range(4):
        t = turn + (i * 2 + 1) / 8
        x, y = _polar(cx, cy, 64, t)
        corners.append((x, y))
        body.append(_polar(x, y, 14, t - 0.125))
        body.append(_polar(x, y, 14, t + 0.125))
    out.append(('p', body, fg))
    for x, y in corners:
        out.append(('e', x, y, 14, 14, fg))
    # (On its way it shows any side, and never the same one twice in a row.)
    side = (s['n'] + step) % 6 + 1 if rest else s['n']
    cos, sin = math.cos(turn * 2 * math.pi), math.sin(turn * 2 * math.pi)
    for px, py in ((), ((0, 0),), ((-1, -1), (1, 1)), ((-1, -1), (0, 0), (1, 1)), ((-1, -1), (1, -1), (-1, 1), (1, 1)),
                   ((-1, -1), (1, -1), (0, 0), (-1, 1), (1, 1)), ((-1, -1), (1, -1), (-1, 0), (1, 0), (-1, 1), (1, 1)))[side]:
        x, y = px * 29, py * 29
        out.append(('e', _r(cx + x * cos - y * sin), _r(cy + x * sin + y * cos), 9, 9, bg))


def _coin(out, s, step, bg, fg, accent, dim):
    ry = (76, 58, 30, 7, 30, 58)[step % 6]
    cy = 106 - (0, 8, 14, 18, 20, 20, 18, 16, 14, 10, 6, 2, 0)[step]
    out.append(('e', 120, cy + 7, 76, ry, GOLD_EDGE))
    out.append(('r', 44, cy, 153, 7, GOLD_EDGE))
    out.append(('e', 120, cy, 76, ry, GOLD))
    if ry < 58:
        return
    out.append(('e', 120, cy, 68, ry - 8, GOLD_EDGE))
    out.append(('e', 120, cy, 64, ry - 12, GOLD))
    if ry < 76:
        return
    # Heads is a robot's head, tails a star. (Halfway it is seen from the other side.)
    if s['n'] if step else not s['n']:
        out.append(('e', 98, cy - 12, 11, 19, GOLD_DARK))
        out.append(('e', 142, cy - 12, 11, 19, GOLD_DARK))
        out.append(('l', [[98, cy + 26], [108, cy + 33], [120, cy + 36], [132, cy + 33], [142, cy + 26]], 7, GOLD_DARK))
    else:
        out.append(('p', _star(120, cy, 19, 46), GOLD_DARK))
    if step == REST['coin']:
        _text(out, 'HEADS' if s['n'] else 'TAILS', 120, 203, 2, fg)


def _hand(out, s, step, bg, fg, accent, dim):
    # Three shakes of a fist, and there it is.
    done = step == REST['hand']
    shape = s['n'] if done else 0
    dy = 0 if done or step % 2 else -14
    back = mix(bg, fg, 0.72)
    _rbox(out, 97, 150 + dy, 46, 46, 8, back)
    if shape == 1:
        out.append(('l', [[94, 158 + dy], [58, 122 + dy]], 17, fg))
    _rbox(out, 80, 112 + dy, 80, 62, 16, fg)
    tips = ((82, 56), (107, 42), (134, 44), (160, 62)) if shape == 1 else ((76, 48), (136, 46), None, None) if shape == 2 else (None,) * 4
    # (Of a pair of scissors the two fingers in use are the ones next to the thumb.)
    for x, tip in zip((90, 110, 130, 150), tips):
        if tip:
            out.append(('l', [[x, 122 + dy], [tip[0], tip[1] + dy]], 17, fg))
        else:
            out.append(('l', [[x, 106 + dy], [x, 134 + dy]], 18, back if shape else fg))
    if shape != 1:
        if not shape:
            for x in (100, 120, 140):
                out.append(('l', [[x, 102 + dy], [x, 136 + dy]], 3, bg))
        out.append(('l', [[86, 156 + dy], [128, 150 + dy]], 23, bg))
        out.append(('l', [[86, 156 + dy], [128, 150 + dy]], 17, fg))
    if done:
        _text(out, ('ROCK', 'PAPER', 'SCISSORS')[s['n']], 120, 206, 2, fg)


def _ball(out, s, step, bg, fg, accent, dim):
    shaking = step < 10
    cx = 120 + ((0, 7, 10, 7, 0, -7, -10, -7)[step % 8] if shaking else 0)
    out.append(('e', cx, 120, 104, 104, mix(bg, fg, 0.35)))
    out.append(('e', cx, 120, 101, 101, BALL))
    if shaking:
        out.append(('e', cx - 48, 62, 14, 9, mix(BALL, WHITE, 0.3)))
        out.append(('e', cx, 118, 46, 46, WHITE))
        _text(out, '8', cx + 1, 97, 6, BALL)
        return
    # The answer comes floating up behind its window.
    near = (step - 9) / 4
    out.append(('e', 120, 120, 84, 84, BLACK))
    out.append(('e', 120, 120, 80, 80, mix(BLACK, WINDOW, near)))
    lines = s.get('lines') or ()
    for i, line in enumerate(lines):
        _text(out, line, 120, 113 - (len(lines) - 1) * 11 + i * 22, 2, mix(BLACK, WHITE, near))


def _guess(out, s, step, bg, fg, accent, dim):
    up = s.get('of') or 0
    if up:
        # It hops the way you should go.
        c = 92 + (-up * 8 if step % 4 in (1, 2) else 0)
        out.append(('p', [[120, c - up * 56], [178, c + up * 2], [62, c + up * 2]], accent))
        out.append(('r', 98, c + up if up > 0 else c + up - 44, 45, 44, accent))
    else:
        _tick(out, 120, 88, 40 + min(step, 4) * 2, 16, accent)
    _text(out, str(s['n']), 120, 164, 5, fg)


def _number(out, s, step, bg, fg, accent, dim):
    # Every digit rolls, and they stop one after the other.
    n = str(s['n'])
    shown = ''
    for i in range(len(n)):
        shown += n[i] if step >= 8 + 10 * (i + 1) // len(n) else str((step * 3 + i * 7 + 1) % 10)
    _digits(out, shown, 120, fg)
    for y in (48, 192):
        out.append(('l', [[72, y], [168, y]], 6, accent if step == REST['number'] else dim))


def _days(out, s, step, bg, fg, accent, dim):
    # A calendar with a leaf for every day: the last few are torn off.
    shown = s['n'] + max(0, 3 - step // 2)
    _rbox(out, 52, 48, 136, 140, 12, fg)
    _rbox(out, 52, 48, 136, 36, 12, accent)
    out.append(('r', 52, 70, 136, 14, accent))
    for x in (84, 156):
        out.append(('l', [[x, 40], [x, 54]], 7, mix(bg, fg, 0.6)))
    _text(out, 'DAY' if shown == 1 else 'DAYS', 120, 62, 2, bg)
    _digits(out, str(shown), 135, bg)
    if s.get('label'):
        _text(out, s['label'], 120, 201, 2, fg)


def _sun_path(out, s, step, bg, fg, accent, dim):
    # The day as an arch over the horizon, with the sun where it is at that time.
    rise = s['from'] if s.get('from') is not None else 360
    sets = s['of'] if s.get('of') is not None else 1080
    at = max(0, min(1, (s['n'] - rise) / max(1, sets - rise)))
    for i in range(1, 12):
        x, y = _polar(120, 146, 82, (i / 12 - 0.5) / 2)
        out.append(('e', x, y, 2, 2, fg))
    rest = REST['sun'] - step
    if at == 0:
        x, y = 38, 146 + rest * 4
    elif at == 1:
        x, y = 202, 146 - rest * 4
    else:
        x, y = _polar(120, 146, 82, (at * step / REST['sun'] - 0.5) / 2)
    _sun(out, x, y, 46, step)
    out.append(('r', 0, 147, 240, 93, bg))
    out.append(('r', 6, 146, 228, 3, dim))
    _text(out, (s.get('lines') or ('',))[0], 120, 162, 4, fg)
    if s.get('label'):
        _text(out, s['label'], 120, 200, 2, mix(bg, fg, 0.6))


def _moon(out, s, step, bg, fg, accent, dim):
    # It waxes and wanes on its way to tonight. `from` is 1 in the southern half of the world, where it is the other way round.
    k = s['n'] * step / REST['moon'] / 1000
    side = (1 if k < 0.5 else -1) * (-1 if s.get('from') else 1)
    edge = math.cos(2 * math.pi * k)
    # (Always at night, whatever colour its face has.)
    out.append(('r', 0, 0, 240, 240, NIGHT))
    for x, y in ((24, 84), (40, 172), (212, 120), (196, 44), (206, 176), (58, 30)):
        out.append(('e', x, y, 2, 2, WHITE))
    out.append(('e', 120, 106, 82, 82, mix(NIGHT, CD.SKY['moon'], 0.16)))
    lit = []
    # Down along the rim, and back up along the line between light and dark.
    for i in range(25):
        a = math.pi * i / 24
        lit.append([_r(120 + side * 82 * math.sin(a)), _r(106 - 82 * math.cos(a))])
    for i in range(24, -1, -1):
        a = math.pi * i / 24
        lit.append([_r(120 + side * edge * 82 * math.sin(a)), _r(106 - 82 * math.cos(a))])
    out.append(('p', lit, CD.SKY['moon']))
    for dx, dy, r in ((-30, -34, 13), (26, -8, 17), (-20, 30, 10), (34, 40, 8), (-46, 6, 8)):
        if side * dx - r - 3 > edge * 82:
            out.append(('e', 120 + dx, 106 + dy, r, r, mix(CD.SKY['moon'], NIGHT, 0.18)))
    _text(out, '%d%%' % (s.get('of') or 0), 120, 200, 3, CD.SKY['moon'])


def _city(out, s, step, bg, fg, accent, dim):
    # Light by day and dark by night, with the hands on their way there.
    day = 360 <= s['n'] < 1080
    ink = bg if day else fg
    out.append(('e', 120, 104, 88, 88, mix(bg, fg, 0.5) if day else fg))
    out.append(('e', 120, 104, 83, 83, fg if day else mix(bg, fg, 0.12)))
    for i in range(12):
        out.append(('l', [_polar(120, 104, 73 if i % 3 else 67, i / 12), _polar(120, 104, 77, i / 12)], 3 if i % 3 else 5, ink))
    m = s['n'] % 720 * step // REST['clock']
    out.append(('l', [[120, 104], _polar(120, 104, 42, m / 720)], 9, ink))
    out.append(('l', [[120, 104], _polar(120, 104, 62, m % 60 / 60)], 6, ink))
    out.append(('e', 120, 104, 7, 7, accent))
    if s.get('label'):
        _text(out, s['label'], 120, 204, 2, fg)


def _water(out, s, step, bg, fg, accent, dim):
    of = max(1, s['of'] if s.get('of') is not None else 8)
    now = min(s['n'], of)
    had = max(0, min(s['from'] if s.get('from') is not None else s['n'], of))
    # The glass is 112 pixels deep and a little narrower at the bottom.
    deep = 100 * (had * (REST['water'] - step) + now * step) // (of * REST['water'])
    blue = CD.SKY['rain']
    if deep:
        top = 144 - deep
        ripple = 0 if step == REST['water'] else 3 if step % 2 else -3
        out.append(('p', [[86 - deep // 8, top + ripple], [154 + deep // 8, top - ripple], [154, 144], [86, 144]], blue))
    for i in range(1, of):
        d = 100 * i // of
        out.append(('r', 154 + d // 8 - 12, 144 - d - 1, 12, 2, dim))
    out.append(('l', [[72, 32], [86, 146], [154, 146], [168, 32]], 7, fg))
    _text(out, '%d/%d' % (s['n'], of), 120, 163, 4, fg)
    _text(out, 'GLASSES', 120, 202, 2, blue)


def _score(out, s, step, bg, fg, accent, dim):
    of = s.get('of') or 0
    grow = min(step, 4)
    if s.get('from') == 1:
        _tick(out, 120, 42, 10 + grow * 2, 8, accent)
    elif s.get('from') == 0:
        d = 6 + grow * 2
        out.append(('l', [[120 - d, 42 - d], [120 + d, 42 + d]], 8, dim))
        out.append(('l', [[120 - d, 42 + d], [120 + d, 42 - d]], 8, dim))
    else:
        out.append(('p', _star(120, 44, 4 + grow, 10 + grow * 3), GOLD))
    _digits(out, str(s['n']), 117, fg)
    _text(out, 'OF %d' % of, 120, 172, 2, mix(bg, fg, 0.6))
    if of <= 10:
        for i in range(of):
            r = 6 if i < s['n'] else 4
            out.append(('e', 120 - (of - 1) * 8 + i * 16, 203, r, r, accent if i < s['n'] else dim))


def _alarm(out, s, step, bg, fg, accent, dim):
    cx = 120 + (0, 5, 0, -5)[step]
    out.append(('l', [[cx - 40, 170], [cx - 52, 190]], 10, fg))
    out.append(('l', [[cx + 40, 170], [cx + 52, 190]], 10, fg))
    out.append(('e', cx - 40, 66, 26, 24, accent))
    out.append(('e', cx + 40, 66, 26, 24, accent))
    out.append(('l', [[cx, 62], [cx + (0, 10, 0, -10)[step], 40]], 6, fg))
    out.append(('e', cx, 126, 68, 68, bg))
    out.append(('e', cx, 126, 64, 64, fg))
    out.append(('e', cx, 126, 56, 56, bg))
    _text(out, (s.get('lines') or ('',))[0], cx, 116, 3, fg)
    # The noise it makes.
    if step % 2:
        for side in (-1, 1):
            out.append(('l', [[120 + side * 88, 96], [120 + side * 100, 88]], 5, accent))
            out.append(('l', [[120 + side * 92, 116], [120 + side * 106, 116]], 5, accent))
    if s.get('label'):
        _text(out, s['label'], 120, 204, 2, fg)


DRAW = {'dice': _dice, 'coin': _coin, 'hand': _hand, 'ball': _ball, 'guess': _guess, 'number': _number, 'days': _days,
        'sun': _sun_path, 'moon': _moon, 'clock': _city, 'water': _water, 'score': _score, 'alarm': _alarm}


def shapes(s, ms, colors):
    """s: {kind, n, of, from, label, lines}. ms: how long it has been up."""
    bg, fg = colors['bg'], colors['fg']
    out = [('r', 0, 0, 240, 240, bg)]
    DRAW[s['kind']](out, s, step_of(s, ms), bg, fg, colors['accent'], mix(bg, fg, DIM))
    return out


class Sketch:
    """What Face.show_card() draws for a card with a sketch in it."""

    def __init__(self, face, sketch):
        self.f = face
        self.s = sketch
        self.began = None
        self.fresh = True
        self._shown = None
        self._next = None

    def tick(self):
        now = time.ticks_ms()
        if self.began is None:
            self.began = now
        step = step_of(self.s, max(0, time.ticks_diff(now, self.began)))
        if step == self._shown and not self.fresh:
            return
        # Its voice plays meanwhile: at most half the time goes to drawing, whatever the board can do.
        if self._next is not None and time.ticks_diff(now, self._next) < 0:
            return
        f = self.f
        f.painter().draw(shapes(self.s, step * SKETCH_MS, {'bg': f.bg_hex, 'fg': f.fg_hex, 'accent': f.accent_hex}))
        self.fresh = False
        self._shown = step
        done = time.ticks_ms()
        self._next = time.ticks_add(done, time.ticks_diff(done, now))
