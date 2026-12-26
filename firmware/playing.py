# What's playing, on the face: the song, who it is by, and a ring that fills up as the song goes on.
# shapes() builds the same list as the portal's preview (shared/playing.ts, with the same sums) and
# the clock's own painter puts it on the screen, once a second. Only loaded while there is music to show.
import time

from clock import DIM, _polar, _text, mix

RING = 60


def song_time(s):
    return '%d:%02d' % (s // 60, s % 60)


def shapes(card, at, colors):
    """card: {title: [lines], artist: [lines], duration: seconds or 0}. at: whole seconds into it."""
    bg, fg, accent = colors['bg'], colors['fg'], colors['accent']
    dim = mix(bg, fg, DIM)
    soft = mix(bg, fg, 0.6)
    out = [('r', 0, 0, 240, 240, bg)]
    title, artist, duration = card.get('title') or (), card.get('artist') or (), card.get('duration') or 0
    known = duration > 0
    gone = min(at, duration) if known else at
    # With no end to count towards, three dots go round and round instead.
    lit = gone * RING // duration if known else gone % RING
    for i in range(RING):
        x, y = _polar(120, 120, 113, i / RING)
        on = i < lit if known else (i - lit + RING) % RING < 3
        out.append(('e', x, y, 3 if on else 2, 3 if on else 2, accent if on else dim))
    if known:
        x, y = _polar(120, 120, 113, lit / RING)
        out.append(('e', x, y, 5, 5, fg))
    # Two notes on a beam, at the top.
    out.append(('e', 109, 53, 6, 5, accent))
    out.append(('e', 129, 49, 6, 5, accent))
    out.append(('l', [[114, 52], [114, 32]], 3, accent))
    out.append(('l', [[134, 48], [134, 28]], 3, accent))
    out.append(('l', [[114, 32], [134, 28]], 5, accent))
    # The title, with the artist under it, around the middle.
    tall = len(title) * 20 + (8 + len(artist) * 18 if artist else 0)
    y = 124 - tall // 2
    for line in title:
        _text(out, line, 120, y, 2, fg)
        y += 20
    y += 8
    for line in artist:
        _text(out, line, 120, y, 2, soft)
        y += 18
    _text(out, song_time(gone), 120, 192, 2, mix(bg, fg, 0.45))
    return out


class Playing:
    """What Face.show_panel() draws. `seconds` of 0: for as long as the music plays."""
    name = 'playing'

    def __init__(self, face, card, at=0, seconds=0, own=False):
        self.f = face
        self.card = card
        self.seconds = seconds
        self.own = own          # it plays on the robot itself: it is over when that sound is
        self.began = time.ticks_add(time.ticks_ms(), -int(at * 1000))
        self.since = None
        self.fresh = True
        self.broken = None
        self._shown = None

    def at(self, now):
        return max(0, time.ticks_diff(now, self.began)) // 1000

    def over(self, now):
        if self.broken:
            return True
        if self.seconds and self.since is not None and time.ticks_diff(now, self.since) > self.seconds * 1000:
            return True
        # A song that has ended and nobody said what came next: a little patience, then the eyes.
        length = self.card.get('duration') or 0
        return bool(length and self.at(now) > length + 12)

    def tick(self):
        now = time.ticks_ms()
        if self.since is None:
            self.since = now
        at = self.at(now)
        if at == self._shown and not self.fresh:
            return
        self.fresh = False
        self._shown = at
        f = self.f
        try:
            f.painter().draw(shapes(self.card, at, {'bg': f.bg_hex, 'fg': f.fg_hex, 'accent': f.accent_hex}))
        except Exception as e:
            self.broken = repr(e)
