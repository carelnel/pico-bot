# The little show the robot puts on when it gets power, before it even looks for Wi-Fi: a spark in
# the middle of the face, a ring of light filling up around the edge (the chest's LED ring fills along
# with it), the spark splitting into two eyes that open happily, and a short chime. About 3 seconds.
# The timings and chimes come from startup_data.py, which the portal writes from the same numbers its
# preview plays.
import gc
import json
import math
import time

import micropython

import startup_data as S
from face import Canvas
from gc9a01 import mix, rgb565

T = S.TIMELINE
R = S.RING
RATE = 16000
SLICE = 1024  # bytes of sound handed to the speaker per frame (32 ms)


def prefs(defaults):
    """Whether to play, and which chime. The portal's choice is kept in robot.json (the robot gets it
    with its settings and saves it), so it works on the next power-on, before any network."""
    try:
        with open('robot.json') as f:
            saved = json.load(f).get('startup')
        if saved:
            return saved
    except (OSError, ValueError):
        pass
    return defaults or {'enabled': True, 'chime': 'twinkle'}


def _round(x):
    return int(math.floor(x + 0.5))


def _smooth(x):
    t = 0.0 if x < 0 else 1.0 if x > 1 else x
    return t * t * (3 - 2 * t)


def ring_dot(i):
    a = math.radians(-90 + (i - 1.5) * (360 / R['dots']))
    return _round(120 + math.cos(a) * R['radius']), _round(120 + math.sin(a) * R['radius'])


def ring_lit(t):
    if t < T['spark_end']:
        return 0
    if t >= T['ring_end']:
        return R['dots']
    return min(R['dots'], 1 + (t - T['spark_end']) * R['dots'] // (T['ring_end'] - T['spark_end']))


def spark_radius(t):
    x = min(1.0, max(0.0, t / T['spark_end']))
    pop = _smooth(x / 0.7) * 1.25 if x < 0.7 else 1.25 - 0.25 * _smooth((x - 0.7) / 0.3)
    return _round(R['spark_r'] * pop)


def split_dots(t, eye_dx, eye_y):
    k = _smooth((t - T['ring_end']) / (T['split_end'] - T['ring_end']))
    return (_round(eye_dx * k), _round(120 + (eye_y - 120) * k),
            _round(R['spark_r'] + (R['eye_dot_r'] - R['spark_r']) * k))


# --- the chime ------------------------------------------------------------------------------

@micropython.viper
def _note(buf: ptr16, n: int, table: ptr16, inc: int, glide: int, amp: int, attack: int, octave: int):
    # One soft bell note, added onto what's already in buf: a sine plus a quieter one an octave up,
    # a short fade-in, then a fade-out that starts fast and tails off (the square of a straight line).
    phase = 0
    decay = n - attack
    for i in range(n):
        if i < attack:
            env = (i * 32767) // attack
        else:
            r = ((n - i) * 32767) // decay
            env = (r * r) >> 15
        s = int(table[(phase >> 16) & 255])
        if s & 0x8000:
            s -= 0x10000
        h = int(table[(phase >> 15) & 255])
        if h & 0x8000:
            h -= 0x10000
        v = ((s * (4 - octave) + h * octave) >> 2)
        v = (((v * env) >> 15) * amp) >> 15
        old = int(buf[i])
        if old & 0x8000:
            old -= 0x10000
        v += old
        if v > 32767:
            v = 32767
        elif v < -32768:
            v = -32768
        buf[i] = v
        phase += inc
        inc += glide


def render_chime(key, volume):
    """The chime as 16-bit samples, ready for the speaker; None if there is no such chime."""
    notes = S.CHIMES.get(key)
    if not notes or volume <= 0:
        return None
    from array import array
    total = max(at + ms for at, _f, _t, ms, _g in notes) * RATE // 1000
    pcm = bytearray(total * 2)
    table = array('h', (_round(32767 * math.sin(2 * math.pi * i / 256)) for i in range(256)))
    attack = S.ATTACK_MS * RATE // 1000
    for at, freq, to, ms, gain in notes:
        start = at * RATE // 1000
        n = min(ms * RATE // 1000, total - start)
        # The phase counts 256 table steps in its top bits: 2^24 per full wave.
        inc = int(freq * 16777216 / RATE)
        glide = int((to - freq) * 16777216 / RATE / n)
        amp = int(14000 * gain * volume / 100)
        _note(memoryview(pcm)[start * 2:], n, table, inc, glide, amp, attack, S.OCTAVE)
    return pcm


# --- the show -------------------------------------------------------------------------------

class Show:
    def __init__(self, robot):
        self.robot = robot
        self.face = robot.face
        self.d = robot.display
        f = self.face
        self.fg, self.bg, self.inner = f.fg, f.bg, f.inner
        self.halo = rgb565(mix(f.bg_hex, f.fg_hex, 0.3))
        from face import EYE_DX, EYE_Y
        self.eye_dx, self.eye_y = EYE_DX, EYE_Y

    def _dot(self, cx, cy, r, box_r, fresh=False, halo=False):
        """A round dot centred on cx, cy, in a square box that also wipes what was there before."""
        size = 2 * box_r + 2
        x0, y0 = cx - box_r - 1, cy - box_r - 1
        c = Canvas(self.face.buf, x0, y0, size, size, self.bg)
        if r > 0:
            if halo:
                c.ellipse(cx, cy, r + 4, r + 4, self.halo)
            c.ellipse(cx, cy, r, r, self.fg)
            if fresh:
                c.ellipse(cx, cy, max(1, r // 2), max(1, r // 2), self.inner)
        self.d.blit(self.face.buf, x0, y0, size, size)

    def play(self, chime_key, volume):
        robot, face = self.robot, self.face
        face.mode = 'boot'               # face.tick() leaves the screen alone until we're done
        self.d.fill(self.bg)
        robot.chest.play('startup')
        pcm = None
        if robot.audio and chime_key and chime_key != 'off':
            try:
                gc.collect()
                pcm = render_chime(chime_key, volume)
            except MemoryError:
                print('no room for the startup chime')
        amp = None
        sent = 0
        silence = bytes(SLICE)
        spark_box = R['spark_r'] * 5 // 4 + 5
        eye_box = R['eye_dot_r'] + 6
        drawn_spark = -1
        lit = 0
        last_split = None
        ring_cleared = False
        hello = False
        start = time.ticks_ms()
        try:
            while True:
                t = time.ticks_diff(time.ticks_ms(), start)
                if t >= T['end']:
                    break
                if t < T['ring_end']:
                    r = spark_radius(t)
                    if r != drawn_spark:
                        self._dot(120, 120, r, spark_box, fresh=True, halo=True)
                        drawn_spark = r
                    want = ring_lit(t)
                    while lit < want:
                        if lit:
                            x, y = ring_dot(lit - 1)
                            self._dot(x, y, R['dot_r'], R['dot_r'] + 1)
                        x, y = ring_dot(lit)
                        self._dot(x, y, R['dot_r'], R['dot_r'] + 1, fresh=True)
                        lit += 1
                elif t < T['hello']:
                    if not ring_cleared:
                        for i in range(R['dots']):
                            x, y = ring_dot(i)
                            self._dot(x, y, 0, R['dot_r'] + 1)
                        self._dot(120, 120, 0, spark_box)
                        ring_cleared = True
                    dx, y, r = split_dots(t, self.eye_dx, self.eye_y)
                    if (dx, y, r) != last_split:
                        for side in (-1, 1):
                            cx = 120 + side * dx
                            # One box over the old and new spot: wipes the trail and draws the dot.
                            if last_split:
                                ox = 120 + side * last_split[0]
                                mid, half = (cx + ox) // 2, (abs(cx - ox) + 1) // 2
                            else:
                                mid, half = cx, 0
                            self._wide_dot(mid, cx, y, r, eye_box + half, last_split)
                        last_split = (dx, y, r)
                else:
                    if not hello:
                        face.mode = 'text'       # so set() wipes the screen and opens the eyes into it
                        face.set('happy')
                        hello = True
                    face.tick()
                robot.chest.tick()
                if pcm is not None and t >= T['chime_at'] - 40:
                    if amp is None:
                        amp = robot.audio._amp()
                    if sent < len(pcm):
                        amp.write(memoryview(pcm)[sent:sent + SLICE])
                        sent += SLICE
                    else:
                        # Keep the speaker fed with quiet until the end, so the last note rings out.
                        amp.write(silence)
                else:
                    time.sleep_ms(15)
        finally:
            if amp:
                amp.deinit()
        pcm = None
        gc.collect()

    def _wide_dot(self, mid, cx, cy, r, half_w, last):
        """An eye-dot gliding sideways (and a little up): one box covers where it was and where it is."""
        h = R['eye_dot_r'] + 6
        top = min(cy, last[1] if last else cy) - h
        bottom = max(cy, last[1] if last else cy) + h
        w = 2 * half_w + 2
        x0 = mid - half_w - 1
        c = Canvas(self.face.buf, x0, top, w, bottom - top, self.bg)
        # Both dots, so where the boxes overlap (right after the split) neither wipes the other.
        for x in (cx, 240 - cx):
            c.ellipse(x, cy, r + 4, r + 4, self.halo)
        for x in (cx, 240 - cx):
            c.ellipse(x, cy, r, r, self.fg)
            c.ellipse(x, cy, max(1, r // 2), max(1, r // 2), self.inner)
        self.d.blit(self.face.buf, x0, top, w, bottom - top)


def play(robot, defaults=None):
    """Plays the show if it's switched on. Never lets a hiccup here stop the robot from starting."""
    p = prefs(defaults)
    if not p.get('enabled', True):
        return False
    try:
        volume = robot.cfg.get('voice', {}).get('volume', 70)
        Show(robot).play(p.get('chime', 'twinkle'), volume)
        return True
    except Exception as e:
        import sys
        sys.print_exception(e)
        return False
