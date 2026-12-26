# Clock faces for the round screen, shown when the robot has been left alone for a while.
# shapes() builds the same list of plain shapes as the portal's preview (shared/clock.ts, with the
# same arithmetic), and draw() paints it in horizontal bands through the face's small scratch buffer,
# so a whole-screen redraw never needs a 115 KB frame in memory.
# The pixel font and the segment table come from clock_data.py, which the portal writes.
import framebuf
import math
from array import array

import clock_data as CD

DIM = 0.2
WEEKDAYS = ('MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN')
MONTHS = ('JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC')


def _r(x):
    # Half up, like the portal (MicroPython's round() rounds half to even).
    return int(math.floor(x + 0.5))


def mix(a, b, t):
    """Blends two '#rrggbb' colours exactly like the portal's mixHex."""
    out = '#'
    for i in (1, 3, 5):
        x, y = int(a[i:i + 2], 16), int(b[i:i + 2], 16)
        out += '%02x' % _r(x + (y - x) * t)
    return out


def _polar(cx, cy, radius, turn):
    a = turn * 2 * math.pi
    return [_r(cx + math.sin(a) * radius), _r(cy - math.cos(a) * radius)]


def _pad2(n):
    return '0' + str(n) if n < 10 else str(n)


def text_width(s, scale):
    return len(s) * 6 * scale - scale


def _text(out, s, cx, y, scale, color, gap=0):
    x = cx - text_width(s, scale) // 2
    blank = CD.FONT[' ']
    for ch in s:
        rows = CD.FONT.get(ch, blank)
        for row in range(7):
            line = rows[row]
            col = 0
            while col < 5:
                if line[col] != '#':
                    col += 1
                    continue
                end = col
                if gap:
                    end = col + 1
                else:
                    while end < 5 and line[end] == '#':
                        end += 1
                out.append(('r', x + col * scale, y + row * scale, (end - col) * scale - gap, scale - gap, color))
                col = end
        x += 6 * scale


def _segment(out, x0, y0, x1, y1, t, style, color):
    h = t // 2
    g = 1
    if style == 'round':
        k = h + g
        if y0 == y1:
            out.append(('l', [[x0 + k, y0], [x1 - k, y1]], t, color))
        else:
            out.append(('l', [[x0, y0 + k], [x1, y1 - k]], t, color))
        return
    if y0 == y1:
        a, b = x0 + g, x1 - g
        out.append(('p', [[a, y0], [a + h, y0 - h], [b - h, y0 - h], [b, y0], [b - h, y0 + h], [a + h, y0 + h]], color))
    else:
        a, b = y0 + g, y1 - g
        out.append(('p', [[x0, a], [x0 + h, a + h], [x0 + h, b - h], [x0, b], [x0 - h, b - h], [x0 - h, a + h]], color))


def _digit(out, ch, x, y, w, hh, t, style, on, off):
    lit = CD.SEGMENTS.get(ch, '')
    h = t // 2
    xl, xr = x + h, x + w - h
    yt, ym, yb = y + h, y + hh // 2, y + hh - h
    for name, x0, y0, x1, y1 in (('a', xl, yt, xr, yt), ('b', xr, yt, xr, ym), ('c', xr, ym, xr, yb), ('d', xl, yb, xr, yb),
                                 ('e', xl, ym, xl, yb), ('f', xl, yt, xl, ym), ('g', xl, ym, xr, ym)):
        is_on = name in lit
        if is_on or off:
            _segment(out, x0, y0, x1, y1, t, style, on if is_on else off)


def _hours(t, hour24):
    if hour24:
        return t[3], False
    h = t[3] % 12
    return (12 if h == 0 else h), t[3] >= 12


def _date_line(t):
    return WEEKDAYS[t[6]] + ' ' + str(t[2]) + ' ' + MONTHS[t[1] - 1]


def _hand(out, turn, length, tail, base, tip, color):
    a = turn * 2 * math.pi
    dx, dy = math.sin(a), -math.cos(a)
    px, py = -dy, dx
    bx, by = 120 - dx * tail, 120 - dy * tail
    tx, ty = 120 + dx * length, 120 + dy * length
    out.append(('p', [[_r(bx + px * base), _r(by + py * base)], [_r(tx + px * tip), _r(ty + py * tip)],
                      [_r(tx - px * tip), _r(ty - py * tip)], [_r(bx - px * base), _r(by - py * base)]], color))


def _hh(t, hour24, hh):
    if hour24:
        return _pad2(hh)
    return ' ' + str(hh) if hh < 10 else str(hh)


def _rbox(out, x, y, w, h, rad, color):
    out.append(('r', x + rad, y, w - 2 * rad, h, color))
    out.append(('r', x, y + rad, w, h - 2 * rad, color))
    for cx, cy in ((x + rad, y + rad), (x + w - rad - 1, y + rad), (x + rad, y + h - rad - 1), (x + w - rad - 1, y + h - rad - 1)):
        out.append(('e', cx, cy, rad, rad, color))


def _gear(out, cx, cy, radius, teeth, turn, body, inner, bg):
    pts = []
    step = 1 / teeth
    for k in range(teeth):
        base = turn + k * step
        pts.append(_polar(cx, cy, radius - 6, base - step * 0.32))
        pts.append(_polar(cx, cy, radius, base - step * 0.17))
        pts.append(_polar(cx, cy, radius, base + step * 0.17))
        pts.append(_polar(cx, cy, radius - 6, base + step * 0.32))
    out.append(('p', pts, body))
    out.append(('e', cx, cy, radius - 12, radius - 12, inner))
    for k in range(4):
        out.append(('l', [[cx, cy], _polar(cx, cy, radius - 13, turn + k / 4)], 5, body))
    out.append(('e', cx, cy, 7, 7, body))
    out.append(('e', cx, cy, 3, 3, bg))


def _breguet(out, turn, length, width, color, bg):
    out.append(('l', [[120, 120], _polar(120, 120, _r(length * 0.62), turn)], width, color))
    x, y = _polar(120, 120, _r(length * 0.7), turn)
    out.append(('e', x, y, 6, 6, color))
    out.append(('e', x, y, 3, 3, bg))
    out.append(('l', [_polar(120, 120, _r(length * 0.78), turn), _polar(120, 120, length, turn)], max(2, width - 1), color))


# --- The sky (weather faces): the same shapes as sky() in shared/clock.ts ---------------------------

def _cloud(out, cx, cy, s, color):
    out.append(('e', _r(cx - 0.5 * s), _r(cy + 0.15 * s), _r(0.3 * s), _r(0.3 * s), color))
    out.append(('e', _r(cx + 0.5 * s), _r(cy + 0.15 * s), _r(0.3 * s), _r(0.3 * s), color))
    out.append(('e', _r(cx - 0.1 * s), _r(cy - 0.12 * s), _r(0.42 * s), _r(0.42 * s), color))
    out.append(('e', _r(cx + 0.32 * s), _r(cy - 0.02 * s), _r(0.32 * s), _r(0.32 * s), color))
    out.append(('r', _r(cx - 0.5 * s), _r(cy + 0.05 * s), _r(s), _r(0.4 * s) + 1, color))


def _sun(out, cx, cy, s, step):
    twist = (step % 2) / 16
    w = max(2, _r(0.1 * s))
    for k in range(8):
        out.append(('l', [_polar(cx, cy, 0.56 * s, k / 8 + twist), _polar(cx, cy, 0.76 * s, k / 8 + twist)], w, CD.SKY['sun']))
    out.append(('e', _r(cx), _r(cy), _r(0.4 * s), _r(0.4 * s), CD.SKY['sun']))


def _falling(out, cx, cy, s, step, kind, count):
    for i in range(count):
        x = _r(cx + (-0.45 + (0.9 / (count - 1)) * i) * s)
        phase = (step + i) % 3
        y = _r(cy + (0.32 + 0.12 * phase) * s)
        if kind == 'rain':
            out.append(('l', [[x, y], [x - _r(0.08 * s), y + _r(0.2 * s)]], max(2, _r(0.07 * s)), CD.SKY['rain']))
        else:
            d = max(2, _r(0.06 * s))
            out.append(('e', x, y + _r(0.06 * s), d, d, CD.SKY['snow']))


def _sky(out, icon, cx, cy, s, step, bg):
    sky = CD.SKY
    if icon == 'sun':
        _sun(out, cx, cy, s, step)
    elif icon == 'night':
        out.append(('e', _r(cx), _r(cy), _r(0.5 * s), _r(0.5 * s), sky['moon']))
        out.append(('e', _r(cx + 0.26 * s), _r(cy - 0.18 * s), _r(0.42 * s), _r(0.42 * s), bg))
        for i, (dx, dy) in enumerate(((0.55, -0.55), (0.7, 0.25), (-0.65, 0.6))):
            rr = max(2, _r(0.06 * s)) if (step + i) % 3 == 0 else 1
            out.append(('e', _r(cx + dx * s), _r(cy + dy * s), rr, rr, sky['moon']))
    elif icon == 'partly':
        _sun(out, cx - 0.28 * s, cy - 0.25 * s, 0.7 * s, step)
        _cloud(out, cx + 0.1 * s, cy + 0.12 * s, 0.85 * s, sky['cloud'])
    elif icon == 'fog':
        _cloud(out, cx, cy - 0.22 * s, 0.85 * s, sky['shade'])
        for i in range(3):
            y = _r(cy + (0.3 + 0.2 * i) * s)
            off = ((step + i) % 2) * _r(0.12 * s)
            out.append(('l', [[_r(cx - 0.6 * s) + off, y], [_r(cx + 0.48 * s) + off, y]], max(3, _r(0.09 * s)), sky['cloud']))
    elif icon == 'rain':
        _cloud(out, cx, cy - 0.22 * s, 0.9 * s, sky['cloud'])
        _falling(out, cx, cy, s, step, 'rain', 4)
    elif icon == 'storm':
        _cloud(out, cx, cy - 0.22 * s, 0.9 * s, sky['shade'])
        _falling(out, cx, cy, s, step, 'rain', 2)
        if step % 4 != 3:
            bolt = ((0.08, 0.1), (-0.16, 0.5), (0.02, 0.5), (-0.08, 0.84), (0.24, 0.38), (0.06, 0.38), (0.18, 0.1))
            out.append(('p', [[_r(cx + dx * s), _r(cy + dy * s)] for dx, dy in bolt], sky['bolt']))
    elif icon == 'snow':
        _cloud(out, cx, cy - 0.22 * s, 0.9 * s, sky['cloud'])
        _falling(out, cx, cy, s, step, 'snow', 4)
    else:
        _cloud(out, cx + 0.22 * s, cy - 0.14 * s, 0.7 * s, sky['shade'])
        _cloud(out, cx - 0.08 * s, cy + 0.06 * s, 0.9 * s, sky['cloud'])


def _big_temp(out, temp, cx, top, w, h, th, color, bg):
    digits = str(abs(temp))
    gap = (w * 3) // 10
    sign_w = (w * 6) // 10 + gap if temp < 0 else 0
    deg = (h * 13) // 100
    total = sign_w + len(digits) * w + (len(digits) - 1) * gap + gap + deg * 2
    x = cx - total // 2
    half = th // 2
    if temp < 0:
        out.append(('l', [[x + half, top + h // 2], [x + sign_w - gap - half, top + h // 2]], th, color))
        x += sign_w
    for ch in digits:
        _digit(out, ch, x, top, w, h, th, 'round', color, None)
        x += w + gap
    inner = max(1, deg - half - 1)
    out.append(('e', x + deg, top + deg, deg, deg, color))
    out.append(('e', x + deg, top + deg, inner, inner, bg))


def _hi_lo(w):
    if w.get('hi') is None or w.get('lo') is None:
        return ''
    return 'H' + str(w['hi']) + ' L' + str(w['lo'])


def _slot(out, what, cy, t, opts, d, colors, weather):
    """One thing in the middle of a clock face of your own, centred on (120, cy)."""
    bg, fg, accent = colors['bg'], colors['fg'], colors['accent']
    soft = mix(bg, fg, 0.6)
    if what == 'date':
        _text(out, WEEKDAYS[t[6]] + ' ' + str(t[2]), 120, cy - 7, 2, accent)
    elif what == 'time':
        hour24 = opts.get('hour24', True)
        hh, _ = _hours(t, hour24)
        _text(out, (_pad2(hh) if hour24 else str(hh)) + ':' + _pad2(t[4]), 120, cy - 7, 2, soft)
    elif what == 'words':
        _text(out, d.get('words', ''), 120, cy - 7, 2, soft)
    elif what == 'weather':
        if weather:
            _sky(out, weather['icon'], 98, cy, 26, t[5] if opts.get('showSeconds', True) else 0, bg)
            _text(out, str(weather['temp']) + '\u00b0', 142, cy - 7, 2, fg)
        else:
            _text(out, '--', 120, cy - 7, 2, soft)


def _own(out, t, opts, d, colors, weather, hour_turn, minute_turn):
    """A clock face of your own: the same list, in the same order, as ownShapes() in shared/clock.ts."""
    bg, fg, accent = colors['bg'], colors['fg'], colors['accent']
    dim = mix(bg, fg, DIM)
    half = mix(bg, fg, 0.55)
    major = mix(bg, fg, 0.7)
    secs = opts.get('showSeconds', True)
    s = t[5]
    dial, hands, numbers = d.get('dial'), d.get('hands'), d.get('numbers')
    if dial == 'ticks' or dial == 'minutes':
        for i in range(60):
            five = i % 5 == 0
            if five and dial == 'ticks':
                q = i % 15 == 0
                out.append(('l', [_polar(120, 120, 100, i / 60), _polar(120, 120, 110, i / 60)], 6 if q else 4, fg if q else major))
            else:
                x, y = _polar(120, 120, 107, i / 60)
                out.append(('e', x, y, 3 if five else 1, 3 if five else 1, fg if five else half))
    elif dial == 'bars':
        for i in range(12):
            q = i % 3 == 0
            out.append(('l', [_polar(120, 120, 96 if q else 101, i / 12), _polar(120, 120, 109, i / 12)], 7 if q else 5, fg if q else major))
    elif dial == 'dots':
        for i in range(12):
            x, y = _polar(120, 120, 104, i / 12)
            q = i % 3 == 0
            out.append(('e', x, y, 5 if q else 3, 5 if q else 3, accent if i == 0 else fg if q else half))
    elif dial == 'ring':
        out.append(('e', 120, 120, 110, 110, major))
        out.append(('e', 120, 120, 107, 107, bg))
    # The numbers move out to the edge when there is no dial to stay inside of.
    wide = 14 if dial == 'none' else 0
    if numbers == 'twelve':
        for i in range(1, 13):
            x, y = _polar(120, 120, 84 + wide, i / 12)
            _text(out, str(i), x, y - 7, 2, fg if i % 3 == 0 else major)
    elif numbers == 'four' or numbers == 'roman':
        roman = numbers == 'roman'
        scale = 2 if roman else 3
        for i, name in enumerate(('XII', 'III', 'VI', 'IX') if roman else ('12', '3', '6', '9')):
            x, y = _polar(120, 120, 80 + wide, i / 4)
            _text(out, name, x, y - 7 * scale // 2, scale, major)
    _slot(out, d.get('above'), 82, t, opts, d, colors, weather)
    _slot(out, d.get('below'), 158, t, opts, d, colors, weather)
    if hands == 'digits':
        hour24 = opts.get('hour24', True)
        hh, pm = _hours(t, hour24)
        scale = 6 if numbers == 'none' else 4
        _text(out, (_pad2(hh) if hour24 else str(hh)) + ':' + _pad2(t[4]), 120, 120 - 7 * scale // 2, scale, fg)
        if not hour24 and d.get('below') == 'none':
            _text(out, 'PM' if pm else 'AM', 120, 151, 2, half)
    elif hands == 'bars':
        out.append(('l', [[120, 120], _polar(120, 120, 52, hour_turn)], 12, fg))
        out.append(('l', [[120, 120], _polar(120, 120, 82, minute_turn)], 8, fg))
    elif hands == 'slim':
        out.append(('l', [_polar(120, 120, -14, hour_turn), _polar(120, 120, 58, hour_turn)], 5, fg))
        out.append(('l', [_polar(120, 120, -14, minute_turn), _polar(120, 120, 90, minute_turn)], 3, fg))
    elif hands == 'breguet':
        _breguet(out, hour_turn, 56, 5, fg, bg)
        _breguet(out, minute_turn, 88, 4, fg, bg)
    elif hands == 'planets':
        x, y = _polar(120, 120, 46, hour_turn)
        out.append(('e', x, y, 14, 14, bg))
        out.append(('e', x, y, 12, 12, fg))
        x, y = _polar(120, 120, 82, minute_turn)
        out.append(('e', x, y, 10, 10, bg))
        out.append(('e', x, y, 8, 8, accent))
    else:
        _hand(out, hour_turn, 56, 12, 6, 3, fg)
        _hand(out, minute_turn, 88, 14, 5, 2, fg)
    cap = hands != 'digits' and hands != 'planets'
    seconds = d.get('seconds')
    if secs:
        if seconds == 'hand':
            # Without other hands in the middle to turn with, only its far end is drawn, so it doesn't cross the digits.
            out.append(('l', [_polar(120, 120, -20 if cap else 88, s / 60), _polar(120, 120, 98, s / 60)], 2, accent))
        elif seconds == 'dot':
            x, y = _polar(120, 120, 107, s / 60)
            out.append(('e', x, y, 7, 7, bg))
            out.append(('e', x, y, 5, 5, accent))
        else:
            for i in range(60):
                x, y = _polar(120, 120, 116, i / 60)
                out.append(('e', x, y, 2, 2, accent if i <= s else dim))
    if cap:
        k = 9 if hands == 'bars' else 6
        out.append(('e', 120, 120, k, k, accent if secs and seconds == 'hand' else fg))
        out.append(('e', 120, 120, 2, 2, bg))


def shapes(key, t, opts, colors, weather=None):
    """t is time.localtime(): (year, month, day, hour, minute, second, weekday 0=Monday, ...).
    weather: what the server sent ({icon, temp, hi, lo}), for the weather faces; None until it has."""
    bg, fg, accent = colors['bg'], colors['fg'], colors['accent']
    dim = mix(bg, fg, DIM)
    out = [('r', 0, 0, 240, 240, bg)]
    secs = opts.get('showSeconds', True)
    hour24 = opts.get('hour24', True)
    show_date = opts.get('showDate', True)
    h, m, s = t[3], t[4], t[5]
    hour_turn = ((h % 12) + m / 60) / 12
    minute_turn = (m + (s / 60 if secs else 0)) / 60
    hh, pm = _hours(t, hour24)

    if key == 'own':
        _own(out, t, opts, opts.get('own') or {}, colors, weather, hour_turn, minute_turn)
    elif key == 'skeleton':
        brass = mix(bg, accent, 0.8)
        dark = mix(bg, accent, 0.3)
        t1 = (s if secs else m) / 36
        _gear(out, 92, 92, 44, 18, t1, brass, dark, bg)
        _gear(out, 142, 142, 30, 12, -t1 * 1.5 + 0.5 / 12, mix(bg, fg, 0.7), dark, bg)
        _gear(out, 150, 77, 20, 10, -t1 * 1.8 + 0.05, brass, dark, bg)
        _gear(out, 72, 155, 26, 11, -t1 * (18 / 11) + 0.5 / 11, mix(bg, accent, 0.6), dark, bg)
        minor = mix(bg, fg, 0.4)
        for i in range(60):
            x, y = _polar(120, 120, 106, i / 60)
            big = i % 5 == 0
            out.append(('e', x, y, 2 if big else 1, 2 if big else 1, fg if big else minor))
        for n, turn in (('XII', 0), ('III', 0.25), ('VI', 0.5), ('IX', 0.75)):
            x, y = _polar(120, 120, 86, turn)
            _text(out, n, x, y - 7, 2, fg)
        if show_date:
            _rbox(out, 172, 158, 26, 20, 3, fg)
            _text(out, _pad2(t[2]), 185, 161, 2, bg)
        _breguet(out, hour_turn, 56, 5, fg, bg)
        _breguet(out, minute_turn, 88, 4, fg, bg)
        if secs:
            out.append(('l', [_polar(120, 120, -20, s / 60), _polar(120, 120, 98, s / 60)], 2, accent))
            x, y = _polar(120, 120, -20, s / 60)
            out.append(('e', x, y, 4, 4, accent))
        out.append(('e', 120, 120, 6, 6, fg))
        out.append(('e', 120, 120, 2, 2, accent))
    elif key == 'chrono':
        for i in range(60):
            if i % 5 == 0:
                out.append(('l', [_polar(120, 120, 103, i / 60), _polar(120, 120, 113, i / 60)], 3, fg))
            else:
                x, y = _polar(120, 120, 109, i / 60)
                out.append(('e', x, y, 1, 1, dim))
        nx, ny = _polar(120, 120, 86, 0)
        _text(out, '12', nx, ny - 7, 2, fg)
        ring = mix(bg, fg, 0.35)
        face2 = mix(bg, fg, 0.07)
        dot = mix(bg, fg, 0.55)
        subs = ((74, 120), (166, 120), (120, 166))
        for cx, cy in subs:
            out.append(('e', cx, cy, 28, 28, ring))
            out.append(('e', cx, cy, 26, 26, face2))
            for i in range(12):
                x, y = _polar(cx, cy, 21, i / 12)
                out.append(('e', x, y, 1, 1, dot))
        if secs:
            out.append(('l', [[74, 120], _polar(74, 120, 20, s / 60)], 2, accent))
        out.append(('l', [[166, 120], _polar(166, 120, 18, (h + m / 60) / 24)], 3, fg))
        if show_date:
            _text(out, WEEKDAYS[t[6]], 120, 153, 2, mix(bg, fg, 0.6))
            _text(out, str(t[2]), 120, 170, 2, accent)
        for cx, cy in subs[:2]:
            out.append(('e', cx, cy, 2, 2, fg))
        _hand(out, hour_turn, 58, 12, 6, 3, fg)
        _hand(out, minute_turn, 92, 14, 5, 2, fg)
        out.append(('e', 120, 120, 6, 6, accent))
        out.append(('e', 120, 120, 2, 2, bg))
    elif key == 'minimal':
        for i in range(12):
            x, y = _polar(120, 120, 100, i / 12)
            big = i % 3 == 0
            out.append(('e', x, y, 5 if big else 3, 5 if big else 3, accent if i == 0 else fg if big else mix(bg, fg, 0.45)))
        if show_date:
            _text(out, _date_line(t), 120, 158, 2, mix(bg, fg, 0.5))
        out.append(('l', [[120, 120], _polar(120, 120, 52, hour_turn)], 12, fg))
        out.append(('l', [[120, 120], _polar(120, 120, 82, minute_turn)], 8, fg))
        if secs:
            x, y = _polar(120, 120, 100, s / 60)
            out.append(('e', x, y, 6, 6, accent))
        out.append(('e', 120, 120, 9, 9, fg))
        out.append(('e', 120, 120, 3, 3, accent))
    elif key == 'orbit':
        for radius in (58, 92):
            out.append(('e', 120, 120, radius + 1, radius + 1, dim))
            out.append(('e', 120, 120, radius - 1, radius - 1, bg))
        if secs:
            tick = mix(bg, fg, 0.75)
            for i in range(60):
                x, y = _polar(120, 120, 110, i / 60)
                five = i % 5 == 0
                out.append(('e', x, y, 3 if five else 2, 3 if five else 2, (accent if five else tick) if i <= s else dim))
        label = (_pad2(hh) if hour24 else str(hh)) + ':' + _pad2(m)
        _text(out, label, 120, 103 if show_date else 110, 3, fg)
        if show_date:
            _text(out, WEEKDAYS[t[6]] + ' ' + str(t[2]), 120, 129, 2, mix(bg, fg, 0.5))
        hx, hy = _polar(120, 120, 58, hour_turn)
        out.append(('e', hx, hy, 13, 13, bg))
        out.append(('e', hx, hy, 11, 11, fg))
        out.append(('e', hx - 3, hy - 3, 3, 3, mix(fg, '#ffffff', 0.6)))
        mx, my = _polar(120, 120, 92, minute_turn)
        out.append(('e', mx, my, 10, 10, bg))
        out.append(('e', mx, my, 8, 8, accent))
    elif key == 'digital':
        w, ht, th, top = 36, 70, 9, 86
        digits = _hh(t, hour24, hh) + _pad2(m)
        for i, x in enumerate((22, 64, 138, 180)):
            _digit(out, digits[i], x, top, w, ht, th, 'hex', fg, dim)
        colon = (not secs) or s % 2 == 0
        for y in (top + 20, top + ht - 22):
            out.append(('r', 116, y, 8, 8, fg if colon else dim))
        if show_date:
            _text(out, _date_line(t), 120, 56, 2, accent)
        if not hour24:
            _text(out, 'PM' if pm else 'AM', 120, 170, 2, mix(bg, fg, 0.6))
        if secs:
            for i in range(60):
                out.append(('l', [_polar(120, 120, 108, i / 60), _polar(120, 120, 115, i / 60)], 3, (accent if i == s else fg) if i <= s else dim))
    elif key == 'flip':
        tile = mix(bg, fg, 0.12)
        digits = _hh(t, hour24, hh) + _pad2(m)
        if show_date:
            _text(out, _date_line(t), 120, 52, 2, mix(bg, fg, 0.6))
        for k, x0 in ((0, 24), (1, 124)):
            _rbox(out, x0, 78, 92, 86, 10, tile)
            cx = x0 + 46
            _digit(out, digits[k * 2], cx - 34, 93, 30, 56, 8, 'round', fg, None)
            _digit(out, digits[k * 2 + 1], cx + 4, 93, 30, 56, 8, 'round', fg, None)
            out.append(('r', x0, 120, 92, 2, bg))
        if not hour24:
            _text(out, 'PM' if pm else 'AM', 70, 172, 2, mix(bg, fg, 0.6))
        if secs:
            _text(out, _pad2(s), 170, 172, 2, accent)
    elif key == 'arcade':
        digits = _hh(t, hour24, hh) + _pad2(m)
        sc, top = 7, 94
        for i, x in enumerate((32, 72, 134, 174)):
            _text(out, digits[i], x + 17, top, sc, fg, 1)
        colon = (not secs) or s % 2 == 0
        for y in (top + 12, top + 33):
            out.append(('r', 117, y, sc - 1, sc - 1, accent if colon else bg))
        if show_date:
            _text(out, _date_line(t), 120, 62, 2, accent, 0)
        if not hour24:
            _text(out, 'PM' if pm else 'AM', 120, 160, 2, mix(bg, fg, 0.6))
        if secs:
            lit = s // 5
            for i in range(12):
                out.append(('r', 54 + i * 11, 166 if hour24 else 184, 9, 9, (accent if i == lit else fg) if i <= lit else dim))
    elif key == 'weather':
        step = s if secs else 0
        soft = mix(bg, fg, 0.6)
        line = (_pad2(hh) if hour24 else str(hh)) + ':' + _pad2(m) + ('' if hour24 else (' PM' if pm else ' AM'))
        _text(out, WEEKDAYS[t[6]] + ' ' + line if show_date else line, 120, 24, 2, soft)
        if weather:
            _sky(out, weather['icon'], 120, 88, 54, step, bg)
            _big_temp(out, weather['temp'], 120, 134, 26, 48, 8, fg, bg)
            _text(out, CD.WEATHER_WORDS.get(weather['icon'], ''), 120, 190, 2, accent)
            hl = _hi_lo(weather)
            if hl:
                _text(out, hl, 120, 210, 2, soft)
        else:
            _cloud(out, 120, 88, 60, dim)
            _text(out, '--', 120, 140, 5, dim)
            _text(out, 'NO WEATHER', 120, 190, 2, soft)
    elif key == 'skyclock':
        w, ht, th, top = 30, 54, 8, 62
        digits = _hh(t, hour24, hh) + _pad2(m)
        if show_date:
            _text(out, _date_line(t), 120, 38, 2, accent)
        for i, x in enumerate((38, 76, 134, 172)):
            _digit(out, digits[i], x, top, w, ht, th, 'round', fg, None)
        if (not secs) or s % 2 == 0:
            for y in (top + 16, top + ht - 18):
                out.append(('e', 120, y, 4, 4, accent))
        if not hour24:
            _text(out, 'PM' if pm else 'AM', 120, 124, 2, mix(bg, fg, 0.5))
        out.append(('r', 60, 141, 120, 2, mix(bg, fg, 0.15)))
        if weather:
            _sky(out, weather['icon'], 80, 172, 40, s if secs else 0, bg)
            _text(out, str(weather['temp']) + '\u00b0', 164, 152, 4, fg)
            hl = _hi_lo(weather)
            if hl:
                _text(out, hl, 164, 186, 2, mix(bg, fg, 0.55))
        else:
            _cloud(out, 80, 170, 40, dim)
            _text(out, '--', 164, 156, 4, dim)
    elif key == 'peekaboo':
        blink = secs and s % 9 == 4
        for side in (-1, 1):
            cx = 120 + side * 32
            if blink:
                out.append(('l', [[cx - 14, 66], [cx + 14, 66]], 5, fg))
            else:
                out.append(('e', cx, 66, 15, 20, fg))
                out.append(('r', cx - 17, 44, 34, 18, bg))
        w, ht, th, top = 30, 54, 8, 98
        digits = _hh(t, hour24, hh) + _pad2(m)
        for i, x in enumerate((38, 76, 134, 172)):
            _digit(out, digits[i], x, top, w, ht, th, 'round', fg, None)
        if (not secs) or s % 2 == 0:
            for y in (top + 16, top + ht - 18):
                out.append(('e', 120, y, 4, 4, accent))
        ampm = '' if hour24 else ('PM' if pm else 'AM')
        below = (_date_line(t) + (' ' + ampm if ampm else '')) if show_date else ampm
        if below:
            _text(out, below, 120, 172, 2, mix(bg, fg, 0.5))
    else:
        # classic
        major = mix(bg, fg, 0.7)
        for i in range(60):
            if i % 5 == 0:
                q = i % 15 == 0
                out.append(('l', [_polar(120, 120, 101, i / 60), _polar(120, 120, 112, i / 60)], 6 if q else 4, fg if q else major))
            else:
                x, y = _polar(120, 120, 109, i / 60)
                out.append(('e', x, y, 1, 1, dim))
        numeral = mix(bg, fg, 0.55)
        for n, turn in ((12, 0), (3, 0.25), (6, 0.5), (9, 0.75)):
            x, y = _polar(120, 120, 80, turn)
            _text(out, str(n), x, y - 10, 3, numeral)
        if show_date:
            label = WEEKDAYS[t[6]] + ' ' + str(t[2])
            w = text_width(label, 2)
            out.append(('r', 120 - w // 2 - 5, 147, w + 10, 22, mix(bg, fg, 0.12)))
            _text(out, label, 120, 151, 2, accent)
        _hand(out, hour_turn, 56, 12, 6, 3, fg)
        _hand(out, minute_turn, 88, 14, 5, 2, fg)
        if secs:
            out.append(('l', [_polar(120, 120, -22, s / 60), _polar(120, 120, 96, s / 60)], 2, accent))
            x, y = _polar(120, 120, 96, s / 60)
            out.append(('e', x, y, 3, 3, accent))
        out.append(('e', 120, 120, 6, 6, accent if secs else fg))
        out.append(('e', 120, 120, 2, 2, bg))
    return out


def _span(sh):
    """The rows a shape touches, so a band only draws what crosses it."""
    k = sh[0]
    if k == 'e':
        return sh[2] - sh[4], sh[2] + sh[4]
    if k == 'r':
        return sh[2], sh[2] + sh[4]
    if k == 'p':
        ys = [p[1] for p in sh[1]]
        return min(ys), max(ys)
    ys = [p[1] for p in sh[1]]
    return min(ys) - sh[2], max(ys) + sh[2]


class Clock:
    def __init__(self, display, buf, rgb565):
        self.d = display
        self.buf = buf
        self.rgb565 = rgb565
        self.colors = {}
        self.drawn = None

    def _c(self, hex_color):
        c = self.colors.get(hex_color)
        if c is None:
            c = self.colors[hex_color] = self.rgb565(hex_color)
        return c

    def tick(self, cfg, t, weather=None):
        """Redraws when what the face shows changed (every second, or every minute without seconds,
        or new weather on a weather face)."""
        secs = cfg.get('showSeconds', True)
        face = cfg.get('face', 'classic')
        colors = cfg['colors']
        w = weather if face in ('weather', 'skyclock') else None
        if face == 'own':
            # Its colours travel with it, for when it is shown for a moment while another face is the resting one.
            own = cfg.get('own') or {}
            colors = own.get('colors') or colors
            w = weather if 'weather' in (own.get('above'), own.get('below')) else None
        sky = (w['icon'], w['temp'], w.get('hi'), w.get('lo')) if w else None
        state = (face, t[3], t[4], t[5] if secs else -1, t[2], sky)
        if state == self.drawn:
            return False
        self.draw(shapes(face, t, cfg, colors, w))
        self.drawn = state
        return True

    def draw(self, items):
        band = min(240, len(self.buf) // 480)
        spans = [_span(sh) for sh in items]
        fb = framebuf.FrameBuffer(self.buf, 240, band, framebuf.RGB565)
        y0 = 0
        while y0 < 240:
            h = min(band, 240 - y0)
            for sh, (top, bottom) in zip(items, spans):
                if bottom < y0 or top >= y0 + h:
                    continue
                k = sh[0]
                if k == 'r':
                    fb.fill_rect(sh[1], sh[2] - y0, sh[3], sh[4], self._c(sh[5]))
                elif k == 'e':
                    fb.ellipse(sh[1], sh[2] - y0, sh[3], sh[4], self._c(sh[5]), True)
                elif k == 'p':
                    flat = []
                    for x, y in sh[1]:
                        flat.append(x)
                        flat.append(y - y0)
                    fb.poly(0, 0, array('h', flat), self._c(sh[2]), True)
                else:
                    self._line(fb, sh[1], sh[2], self._c(sh[3]), y0)
            self.d.blit(self.buf, 0, y0, 240, h)
            y0 += h

    def _line(self, fb, pts, width, c, y0):
        r = max(1, width // 2)
        for i in range(len(pts) - 1):
            (xa, ya), (xb, yb) = pts[i], pts[i + 1]
            n = max(1, int(max(abs(xb - xa), abs(yb - ya)) / 2))
            for k in range(n + 1):
                fb.ellipse(int(xa + (xb - xa) * k / n), int(ya + (yb - ya) * k / n) - y0, r, r, c, True)
