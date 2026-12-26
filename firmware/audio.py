# Microphone (INMP441, I2S) and speaker amplifier (MAX98357A, I2S).
# Sound is never kept whole in memory: the recording is streamed to the server while it is being
# made, and the reply is played while it downloads, a few kilobytes at a time.
import micropython
from machine import I2S, Pin

RATE = 16000
CHUNK = 1024  # samples per read / write


@micropython.viper
def _to16(src: ptr32, dst: ptr16, n: int, shift: int):
    # The INMP441 sends 24-bit samples in 32-bit slots; keep the top bits, a little louder.
    for i in range(n):
        v = src[i] >> shift
        if v > 32767:
            v = 32767
        elif v < -32768:
            v = -32768
        dst[i] = v


@micropython.viper
def scale(buf: ptr16, n: int, vol: int):
    # vol 0..256
    for i in range(n):
        v = int(buf[i])
        if v & 0x8000:
            v -= 0x10000
        buf[i] = (v * vol) >> 8


@micropython.viper
def peak(buf: ptr16, n: int) -> int:
    # The loudest sample (0..32767): for the check-up's microphone meter.
    top = 0
    for i in range(n):
        v = int(buf[i])
        if v & 0x8000:
            v = 0x10000 - v
        if v > top:
            top = v
    return top


@micropython.viper
def _note(buf: ptr16, n: int, table: ptr16, inc: int, glide: int, amp: int, attack: int, hold: int, octave: int):
    # One soft bell note, added onto what's already in buf: a sine plus a quieter one an octave up,
    # a short fade-in, as loud as that until `hold`, then a fade-out that starts fast and tails off
    # (the square of a straight line).
    phase = 0
    decay = n - hold
    for i in range(n):
        if i < attack:
            env = (i * 32767) // attack
        elif i < hold:
            env = 32767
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


def render(notes, volume, attack_ms=5, octave=1):
    """Notes as 16-bit samples, ready for the speaker: (start ms, Hz, glide to Hz, length ms, loudness
    0..1) each, and for a beep rather than a bell a sixth number, how many ms it stays at its
    loudest. None if there is nothing to hear. (shared/startup.ts does the same sum.)"""
    if not notes or volume <= 0:
        return None
    import math
    from array import array
    total = max(n[0] + n[3] for n in notes) * RATE // 1000
    pcm = bytearray(total * 2)
    table = array('h', (int(math.floor(32767 * math.sin(2 * math.pi * i / 256) + 0.5)) for i in range(256)))
    attack = attack_ms * RATE // 1000
    for note in notes:
        at, freq, to, ms, gain = note[:5]
        start = at * RATE // 1000
        n = min(ms * RATE // 1000, total - start)
        hold = max(attack, min(n - 1, note[5] * RATE // 1000 if len(note) > 5 else 0))
        # The phase counts 256 table steps in its top bits: 2^24 per full wave.
        inc = int(freq * 16777216 / RATE)
        glide = int((to - freq) * 16777216 / RATE / n)
        amp = int(14000 * gain * volume / 100)
        _note(memoryview(pcm)[start * 2:], n, table, inc, glide, amp, attack, hold, octave)
    return pcm


def finish(amp, ibuf_bytes=CHUNK * 8, each=None):
    """Lets the last of a sound come out before the speaker is switched off: write() comes back as
    soon as the samples are in the speaker's buffer, and deinit() throws away what is still in
    there. A buffer's worth of quiet pushes the real sound out first. `each` is called after every
    1024 samples of it (the face goes on moving its mouth to the words still coming out)."""
    try:
        quiet = bytes(1024)
        for i in range(ibuf_bytes // 1024 + 1):
            amp.write(quiet)
            if each and i % 2:
                each()
    finally:
        amp.deinit()


class Audio:
    def __init__(self, pins, mic_shift=14):
        self.p = pins
        self.mic_shift = mic_shift
        self.volume = 70
        # For the face and the chest. What is written to the speaker waits in its buffer and comes out
        # a moment later, so `level` is how loud the sound was `lip_ms` ago: what is being heard now.
        self.level = 0              # while it talks: how loud, 0 to 255
        self.heard = 0              # while it listens: how loud what the microphone picks up is, 0 to 255
        self.lip_ms = 250
        self._levels = bytearray(16)

    def _mic(self, buffer_chunks=8):
        # The wake word stream asks for a bigger buffer, so a slow face redraw doesn't lose sound.
        return I2S(0, sck=Pin(self.p['mic_sck']), ws=Pin(self.p['mic_ws']), sd=Pin(self.p['mic_sd']),
                   mode=I2S.RX, bits=32, format=I2S.MONO, rate=RATE, ibuf=CHUNK * buffer_chunks)

    def amp(self, buffer_chunks=8):
        # Music asks for a bigger buffer, so a slow face redraw between slices doesn't make it stutter.
        return I2S(1, sck=Pin(self.p['amp_bclk']), ws=Pin(self.p['amp_lrc']), sd=Pin(self.p['amp_din']),
                   mode=I2S.TX, bits=16, format=I2S.MONO, rate=RATE, ibuf=CHUNK * buffer_chunks)

    def _amp(self):
        return self.amp()

    def record_to(self, sock, seconds, keep_going=None, tick=None, enough=None, pieces=False):
        """Records up to `seconds` of sound and writes it to `sock` as 16-bit samples. It stops when
        keep_going() turns False (the talk button let go) or enough() turns true (the server has
        heard the end of the sentence). With `pieces` the sound goes out as an HTTP body in
        chunks, which simply ends there; without, the length was promised up front and the rest is
        sent as silence."""
        total = int(seconds * RATE)
        raw = bytearray(CHUNK * 4)
        if pieces:
            # One piece: its length in hex, the samples, a line end. (Four hex digits, so that the
            # samples start on an even address.)
            head = b'%04x\r\n' % (CHUNK * 2)
            frame = bytearray(len(head) + CHUNK * 2 + 2)
            frame[:len(head)] = head
            frame[-2:] = b'\r\n'
            out = memoryview(frame)[len(head):len(head) + CHUNK * 2]
        else:
            frame = None
            out = bytearray(CHUNK * 2)
        mic = self._mic()
        try:
            # The first moments of an INMP441 are a pop; throw them away.
            mic.readinto(raw)
            sent = 0
            silent = False
            while sent < total:
                n = CHUNK if pieces else min(CHUNK, total - sent)
                if silent:
                    for i in range(n * 2):
                        out[i] = 0
                    self.heard = 0
                else:
                    mic.readinto(memoryview(raw)[:n * 4])
                    _to16(raw, out, n, self.mic_shift)
                    self.heard = min(255, peak(out, n) >> 6)
                sock.write(frame if pieces else memoryview(out)[:n * 2])
                sent += n
                if not silent and ((keep_going and not keep_going()) or (enough and enough())):
                    if pieces:
                        break
                    silent = True
                if tick:
                    tick()
        finally:
            self.heard = 0
            mic.deinit()
        if pieces:
            sock.write(b'0\r\n\r\n')

    def play_from(self, sock, length, tick=None, stop=None):
        """Plays `length` bytes of 16-bit samples read from `sock`. If stop() turns true on the
        way (someone pressed the button to cut in), it falls silent at once and returns False."""
        amp = self._amp()
        buf = bytearray(CHUNK * 2)
        mv = memoryview(buf)
        vol = int(self.volume * 256 // 100)
        left = length
        levels = self._levels
        lag = max(0, min(len(levels) - 1, self.lip_ms * RATE // (CHUNK * 1000)))
        i = 0

        try:
            while left > 0:
                want = min(len(buf), left)
                got = 0
                while got < want:
                    n = sock.readinto(mv[got:want])
                    if not n:
                        left = 0
                        break
                    got += n
                got -= got % 2
                if got:
                    # How loud this slice is, before the volume: the mouth opens as wide for a quiet robot.
                    levels[i % 16] = min(255, peak(buf, got // 2) >> 6)
                    self.level = levels[(i - lag) % 16] if i >= lag else 0
                    i += 1
                    scale(buf, got // 2, vol)
                    amp.write(mv[:got])
                left -= want
                if tick:
                    tick()
                if stop and stop():
                    amp.deinit()        # at once: what is still waiting is not played
                    self.level = 0
                    self.cut_at = length - left     # how far it got, for the server's record
                    return False
        except Exception:
            self.level = 0
            amp.deinit()
            raise

        def tail():
            # The last words are still in the speaker's buffer: the mouth follows them out.
            nonlocal i
            levels[i % 16] = 0
            self.level = levels[(i - lag) % 16] if i >= lag else 0
            i += 1
            if tick:
                tick()
        try:
            finish(amp, CHUNK * 8, tail)
        finally:
            self.level = 0
        return True

    def tone(self, freq=880, ms=120):
        """A beep as 16-bit samples, with soft edges so it doesn't click."""
        import math
        n = RATE * ms // 1000
        buf = bytearray(n * 2)
        vol = 6000 * self.volume // 100
        edge = min(n // 4, RATE // 200)
        step = 2 * math.pi * freq / RATE
        for i in range(n):
            k = i if i < edge else n - 1 - i if i >= n - edge else edge
            v = int(vol * k / edge * math.sin(step * i))
            buf[2 * i] = v & 0xFF
            buf[2 * i + 1] = (v >> 8) & 0xFF
        return buf

    def beep(self, freq=880, ms=120):
        self.beeps(((freq, ms),))

    def beeps(self, notes):
        """A few beeps one after the other, (Hz, ms) each, through one opening of the speaker."""
        sounds = [self.tone(f, ms) for f, ms in notes]
        amp = self._amp()
        try:
            for s in sounds:
                amp.write(s)
        except Exception:
            amp.deinit()
            raise
        finish(amp)

    def notes(self, notes, tick=None):
        """Plays a few notes (see render) to their end, a slice at a time so the face goes on."""
        pcm = render(notes, self.volume)
        if not pcm:
            return
        amp = self.amp(4)
        try:
            mv = memoryview(pcm)
            for i in range(0, len(pcm), CHUNK):
                amp.write(mv[i:i + CHUNK])
                if tick:
                    tick()
        except Exception:
            amp.deinit()
            raise
        finish(amp, CHUNK * 4)
