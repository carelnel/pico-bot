# Which parts are really connected? Asked for with "Check what is connected" in the portal.
#
# Some parts answer: the microphone sends sound, a sensor or a touch button holds its wire high or
# low, and the screen can say which chip it has. An amplifier, a chest matrix and a servo only take
# signals and never send one back, so nothing on the board can see whether they are there. For the
# amplifier and the speaker there is a way round that: play a tone and listen for it with the
# microphone. For the others somebody has to look, and that is what it then says.
import gc
import math
import sys
import time
from array import array

import config
import micropython
from audio import CHUNK, _to16, peak
from machine import Pin

P = config.PINS
TONES = (2, 3)      # x 500 Hz: 1000 and 1500. A slice of 1024 samples holds a whole number of waves of both.
LOUD = 9000         # how loud the tones are, out of 32767
QUIET, EACH, TAIL = 6, 8, 5     # slices of 64 ms: silence, then each of the tones, then what is still on its way
FLOOR = 40          # weaker than this (about 50 dB) is not a speaker in the same robot
OTHER = 400         # a sound other than the tones has to be this loud to count
TIMES = 4           # a tone has to stand out from the moments without it by this much


@micropython.viper
def _match(buf: ptr16, n: int, table: ptr16, step: int, at: int) -> int:
    # How much of one pitch is in the sound (its sine half with at = 0, its cosine half with at = 8).
    total = 0
    for i in range(n):
        s = int(buf[i])
        if s & 0x8000:
            s -= 0x10000
        w = int(table[(i * step + at) & 31])
        if w & 0x8000:
            w -= 0x10000
        total += (s * w) >> 10
    return total


def _middle(values):
    v = sorted(values)
    return v[len(v) // 2]


def heard_in(levels):
    """Whether both tones are in what the microphone heard, each in its own time and not outside it.
    levels: for each slice, how loud each of the two pitches was. Returns how loud, or 0."""
    best = 0
    for lag in range(TAIL):         # (the sound comes out a few slices after it was handed over)
        a = QUIET + lag
        b = a + EACH
        # The slice in which a tone starts is left out: it is part silence.
        first, second = levels[a + 1:b], levels[b + 1:b + EACH]
        before = levels[1:QUIET]
        ok = 1 << 30
        for k, its, other in ((0, first, second), (1, second, first)):
            loud = _middle([x[k] for x in its])
            rest = max(_middle([x[k] for x in other]), _middle([x[k] for x in before]))
            if loud < FLOOR or loud < rest * TIMES:
                ok = 0
                break
            ok = min(ok, loud)
        best = max(best, ok)
    return best


def _swing(buf):
    """How far the sound swings around its middle (a microphone can sit a little off zero)."""
    a = array('h', bytes(buf[:512]))
    return max(peak(buf, CHUNK) - abs(sum(a) // len(a)), 0)


def tone_heard(audio, pins=None):
    """Plays two tones and listens for them at the same time. `pins`: the amplifier's three wires in
    another order. Returns how loud they came in (0: not heard), and whether the speaker made some
    other sound instead: a beep or a hiss that was not there before it was switched on."""
    gc.collect()
    table = array('h', (int(32767 * math.sin(2 * math.pi * i / 32)) for i in range(32)))
    tones = [array('h', (table[(i * t) & 31] * LOUD // 32767 for i in range(CHUNK))) for t in TONES]
    still = bytes(CHUNK * 2)
    raw = bytearray(CHUNK * 4)
    out = bytearray(CHUNK * 2)
    levels = []
    was = audio.p
    if pins:
        audio.p = dict(was)
        audio.p.update(pins)
    mic = amp = None
    try:
        mic = audio._mic(16)
        mic.readinto(raw)           # the first moments are a pop
        room, noise = [], []
        for _ in range(4):
            mic.readinto(raw)
            _to16(raw, out, CHUNK, audio.mic_shift)
            room.append(_swing(out))
        amp = audio.amp(4)
        for i in range(QUIET + 2 * EACH + TAIL):
            k = (i - QUIET) // EACH
            amp.write(tones[k] if 0 <= k < 2 else still)
            mic.readinto(raw)
            _to16(raw, out, CHUNK, audio.mic_shift)
            noise.append(_swing(out))
            row = []
            for t in TONES:
                x, y = _match(out, CHUNK, table, t, 0), _match(out, CHUNK, table, t, 8)
                row.append(math.sqrt(float(x) * x + float(y) * y) / (CHUNK * 16))
            levels.append(row)
    finally:
        audio.p = was
        if amp:
            amp.deinit()
        if mic:
            mic.deinit()
    loud = int(heard_in(levels))
    return loud, not loud and _middle(noise) > max(OTHER, _middle(room) * TIMES)


def _reads(pin, pull):
    pin.init(Pin.IN, pull)
    time.sleep_ms(2)
    return pin.value()


def answers(n, pull):
    """Does something hold this pin? The board pulls it gently up and then down: a loose wire goes
    along with both, a part that is there doesn't. `pull`: how the pin was, and is left again."""
    pin = Pin(n)
    try:
        return not (_reads(pin, Pin.PULL_UP) == 1 and _reads(pin, Pin.PULL_DOWN) == 0)
    finally:
        pin.init(Pin.IN, pull)
        time.sleep_ms(2)


def _pin(n):
    return ('GP%d' if 'pico' in config.BOARD else 'IO%d') % n


def crossed(wires):
    """For wires that only the board talks on: one that is joined to GND, to power or to its
    neighbour. ((name, pin number), ...) -> what is wrong, or None."""
    pins = [(name, Pin(n), n) for name, n in wires]
    try:
        for name, pin, n in pins:
            if _reads(pin, Pin.PULL_UP) == 0:
                return 'the %s wire (%s) touches GND somewhere' % (name, _pin(n))
            if _reads(pin, Pin.PULL_DOWN) == 1:
                return 'the %s wire (%s) touches 3V3 or 5 V somewhere' % (name, _pin(n))
        for i, (name, pin, n) in enumerate(pins):
            for other, pin2, n2 in pins[i + 1:]:
                pin2.init(Pin.IN, Pin.PULL_UP)
                pin.init(Pin.OUT, value=0)
                time.sleep_ms(2)
                low = pin2.value() == 0
                pin.init(Pin.IN, Pin.PULL_UP)
                if low:
                    return 'the %s and %s wires (%s and %s) touch each other' % (name, other, _pin(n), _pin(n2))
    finally:
        for _name, pin, _n in pins:
            pin.init(Pin.IN, None)
    return None


AMP = (('BCLK', 'amp_bclk'), ('LRC', 'amp_lrc'), ('DIN', 'amp_din'))


def speaker(r, mic_works):
    a = r.audio
    loud, other = tone_heard(a) if mic_works else (0, False)
    if loud:
        return 'found', 'It played two tones and heard them with its own microphone, so the amplifier and the speaker both work.'
    bad = crossed([(name, P[key]) for name, key in AMP])
    if bad:
        return 'fault', bad[0].upper() + bad[1:] + '.'
    if not mic_works:
        return 'ask', 'The robot tests this by listening to itself, and its microphone does not work yet. Play the notes and listen.'
    if sys.platform != 'rp2':       # (a Pico can't use its pins in another order)
        have = [P[key] for _name, key in AMP]
        for order in ((1, 0, 2), (0, 2, 1), (2, 1, 0), (1, 2, 0), (2, 0, 1)):
            pins = {AMP[i][1]: have[order[i]] for i in range(3)}
            if tone_heard(a, pins)[0]:
                return 'fault', 'Two or more wires are swapped. It does play with ' + ', '.join('%s on %s' % (name, _pin(pins[key])) for name, key in AMP if pins[key] != P[key]) + '. Move those wires to where they belong.'
    if other:
        return 'fault', 'It makes a sound, but not the tones it was asked for. So the amplifier has power and the speaker works, and one of its three signal wires is loose or in the wrong place.'
    return 'missing', 'It played two tones and its microphone heard the room, but not the tones. The amplifier, its power or the speaker is not connected properly.'


def _trouble(r, *names):
    for what, why in r.trouble:
        if what in names:
            return 'fault', 'It could not be started: %s.' % why
    return None


def look(r):
    """Every part in turn: yields (part, state, words). The states: found, missing (it should
    answer and doesn't), fault (there, but something is wrong), ask (only a person can tell), off
    (this robot isn't set up for it)."""
    if r.screen_id:
        yield 'screen', 'found', 'The screen says it is a GC9A01.'
    else:
        yield 'screen', 'ask', 'This screen does not say what it is. Many do not, so that is no fault.'
    if config.MATRIX == 'none':
        yield 'chest', 'off', ''
    else:
        yield ('chest',) + (_trouble(r, 'chest lights') or ('ask', 'The chest lights only take signals and never send one back.'))

    bad = _trouble(r, 'microphone and speaker')
    if not config.AUDIO or bad:
        for part in ('mic', 'speaker'):
            yield (part,) + (bad or ('off', ''))
    else:
        import checkup
        works = False
        got = checkup.mic(r, 1)
        if got[0]:
            works = True
            yield 'mic', 'found', got[1][0].upper() + got[1][1:] + '.'
        elif 'no signal' in got[1]:
            yield 'mic', 'missing', 'It sends nothing at all.'
        else:
            yield 'mic', 'fault', got[1][0].upper() + got[1][1:] + '.'
        gc.collect()
        yield ('speaker',) + speaker(r, works)

    if not config.SERVOS:
        yield 'arms', 'off', ''
    else:
        yield ('arms',) + (_trouble(r, 'arms') or ('ask', 'Servos only take signals and never send one back.'))

    s = r.presence
    if s:
        ok = answers(r.fitted['presence_pin'], Pin.PULL_DOWN)
        yield ('sensor',) + (('found', 'Its OUT wire answers. Right now it sees %s.' % ('someone' if s.pin.value() else 'nobody')) if ok else ('missing', 'Nothing answers on its OUT wire.'))
    else:
        yield ('sensor',) + (_trouble(r, 'presence sensor', 'presence sensor or knob') or ('off', ''))

    k = r.knob
    if k:
        dead = [name for name, n in (('CLK', r.fitted['enc_clk']), ('DT', r.fitted['enc_dt'])) if not answers(n, Pin.PULL_UP)]
        k.take()        # (pulling at its wires looked like turning it)
        k._count = 0
        k._last = (k.clk.value() << 1) | k.dt.value()
        if not dead:
            yield 'knob', 'found', 'Its CLK and DT wires answer.'
        else:
            yield 'knob', 'missing' if len(dead) == 2 else 'fault', 'Nothing answers on its %s wire%s.' % (' and '.join(dead), 's' if len(dead) == 2 else '')
    else:
        yield ('knob',) + (_trouble(r, 'volume knob', 'presence sensor or knob') or ('off', ''))

    t = r.touch
    if not t:
        yield ('touch',) + (_trouble(r, 'touch sensor') or ('off', ''))
    elif t.kind == 'pad':
        yield ('touch',) + (('found', 'Its wire answers.') if answers(P['touch_pin'], Pin.PULL_DOWN) else ('missing', 'Nothing answers on its wire.'))
    else:
        began = time.ticks_ms()
        there = 0x15 in t.i2c.scan()
        # (Asleep, the chip says a quick no. With nothing on the wires, every question times out.)
        if there:
            yield 'touch', 'found', 'The touch chip answers.'
        elif time.ticks_diff(time.ticks_ms(), began) > 1000:
            yield 'touch', 'missing', 'Nothing answers on its two wires.'
        else:
            yield 'touch', 'ask', 'The touch chip sleeps until it is touched. Test it and touch the screen.'

    if r.buttons:
        there, dead, unsure = [], [], []
        for b in r.buttons:
            pull = Pin.PULL_UP if b.rest else Pin.PULL_DOWN
            if b.pin_no == P.get('talk_button', -1):
                unsure.append(b.name)       # the board itself holds this one high
            elif answers(b.pin_no, pull):
                there.append(b.name)
            else:
                dead.append(b.name)
            b._edge(None)
            b.swallow()                     # (pulling at its wire looked like a finger)
        words = []
        if there:
            words.append('Answering: %s.' % ', '.join(there))
        if dead:
            words.append('No answer: %s.' % ', '.join(dead))
        if unsure:
            words.append('Touch the %s one to test it: it shares its wire with the BOOT button.' % ', '.join(unsure))
        yield 'buttons', 'missing' if dead and not there else 'fault' if dead else 'found' if there else 'ask', ' '.join(words)
    else:
        yield ('buttons',) + (_trouble(r, 'left touch button', 'center touch button', 'right touch button') or ('off', ''))


def wires(r):
    """Which pin each wire is on, for the portal to list."""
    pins = dict(P)
    pins.update({k: v for k, v in r.fitted.items() if type(v) is int and (k.startswith('btn_') or k in ('presence_pin', 'enc_clk', 'enc_dt', 'enc_sw'))})
    return {k: v for k, v in pins.items() if type(v) is int and v >= 0}


def run(r):
    """[[part, state, words], ...] for the portal. A part whose test goes wrong doesn't stop the rest."""
    found = []
    steps = look(r)
    while True:
        try:
            row = next(steps)
        except StopIteration:
            return found
        found.append([row[0], row[1], row[2][:300]])
        gc.collect()
