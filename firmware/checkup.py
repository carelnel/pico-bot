# The check-up: a look at each part of the robot, one at a time, for when a part has just been
# fitted (or doesn't seem to work).
#
#   With Thonny: press Stop, type  import checkup  and then  checkup.run()  in the Shell.
#   It shows or plays something on each part, says what you should see or hear, and asks whether
#   that worked. For a part that didn't, it lists which wire goes to which pin. One part alone:
#   checkup.run('mic')  (screen, chest, speaker, mic, arms, sensor, knob, touch, button, buttons).
#
#   How quickly the board draws the moving face:  checkup.pace()
#
#   From the portal: "Run a self-test" does the same without the questions (quick()), and what it
#   measured (how loud the microphone hears, whether the sensor sees someone) lands on the
#   Diagnostics page.
import gc
import time

import config

P = config.PINS
heard = None        # the microphone step's recording, for playing back


def _pins(*keys):
    prefix = 'GP' if 'pico' in config.BOARD else 'IO'
    return ', '.join('%s on %s%d' % (k.split('_', 1)[1].upper(), prefix, P[k]) for k in keys if P.get(k, -1) is not None and P.get(k, -1) >= 0)


# --- the steps: each shows or measures something and returns (fine or None if only a person can tell, words) ---

def screen(r):
    d = r.display
    d.brightness(max(40, r.cfg['face'].get('brightness', 80)))
    for color in ('#ff0000', '#00ff00', '#0000ff'):
        from gc9a01 import rgb565
        d.fill(rgb565(color))
        time.sleep_ms(500)
    r.face.show_text('^ ^ ^', 'THIS WAY', 'UP')
    time.sleep_ms(1200)
    r.face.set(r.face.expression)
    got = pace(r, 1200, None)
    # Resting, talking, changing face: milliseconds a frame (40 is the aim), and the slowest frame of all.
    return None, 'red, green and blue, then THIS WAY UP', 'shown, %s ms a frame (worst %d)' % ('/'.join(str(g[1]) for g in got), max(g[2] for g in got))


def pace(r=None, ms=3000, say=print):
    """How quickly this board draws the moving face: `import checkup; checkup.pace()` in Thonny.
    Plays a few scenes as fast as it can and says, for each, how long a frame took (on average and at
    worst) and how much memory a frame used up. The robot aims for a frame every 40 ms; anything
    under that is as smooth as it gets, and at 80 ms it still moves at the right speed, only in
    bigger steps. Returns [(scene, average ms, worst ms, bytes of memory a frame), ...]."""
    if r is None:
        import picobot
        r = picobot.Robot()
    from life import N
    face = r.face
    voice = N['pretend']
    faces = ('happy', 'sad', 'angry', 'surprised', 'neutral')
    cfg = face.cfg
    scenes = [('resting', 0), ('talking', 1), ('changing face', 2)]
    if ms >= 2000:
        scenes.append(('snowing', 3))
    out = []
    for name, kind in scenes:
        if kind == 3:
            snowy = dict(cfg)
            snowy['season'] = 'christmas'
            face.configure(snowy)
        face.set('neutral')
        for _ in range(4):
            face.tick()
        gc.collect()
        used = gc.mem_alloc()
        start = time.ticks_ms()
        n = worst = spent = 0
        while True:
            t = time.ticks_ms()
            at = time.ticks_diff(t, start)
            if at >= ms:
                break
            if kind == 1:
                face.speak(voice[(at // N['pretendMs']) % len(voice)])
            elif kind == 2 and at // 600 != (at - 40) // 600:
                face.set(faces[(at // 600) % len(faces)])
            face.tick()
            took = time.ticks_diff(time.ticks_ms(), t)
            if took > worst:
                worst = took
            spent += took
            n += 1
            if took < 5:
                time.sleep_ms(5 - took)     # nothing changed: don't spin (the eyes move by the clock anyway)
        used = gc.mem_alloc() - used
        face.speak(-1)
        if kind == 3:
            face.configure(cfg)
        row = (name, (spent + n // 2) // max(1, n), worst, used // max(1, n) if used > 0 else 0)
        out.append(row)
        if say:
            say('%-14s %3d ms a frame, %3d ms at worst, %5d bytes of memory a frame' % row)
        gc.collect()
    face.set(face.expression)
    if say:
        say('free memory: %d bytes' % gc.mem_free())
    return out


def chest(r):
    drv = r.chest.drv
    if not drv:
        return False, 'not started'
    from chest import _transform
    c = r.chest.cfg
    bright = max(30, c.get('brightness', 40))
    arrow = b'\x18\x3c\x7e\xff\x18\x18\x18\x18'
    frames = [b'\xff' * 8, bytes(8), arrow, arrow, arrow]
    frames += [bytes(0xff if row == i else 0 for row in range(8)) for i in range(8)]
    for f in frames:
        drv.show(_transform(f, c.get('rotate', 0), c.get('mirror', False)), '#ff3030', bright)
        time.sleep_ms(140 if len(frames) > 5 and f not in (arrow, b'\xff' * 8) else 450)
    return None, 'all lights on, an arrow pointing up, then a line moving down', 'shown'


def speaker(r):
    a = r.audio
    if not a:
        return False, 'not started'
    was = a.volume
    a.volume = max(50, was)     # audible even when the robot is turned right down or muted
    try:
        a.beeps(((523, 180), (659, 180), (784, 180), (1047, 320)))
    finally:
        a.volume = was
    return None, 'four notes going up', 'played'


def mic(r, seconds=3, keep=False):
    """Listens for a few seconds with a level meter on the chest. The recording is left in
    `heard` for playing back."""
    global heard
    heard = None
    a = r.audio
    if not a:
        return False, 'not started'
    from audio import CHUNK, _to16, peak
    from chest import _transform
    raw = bytearray(CHUNK * 4)
    out = bytearray(CHUNK * 2)
    chunks = int(seconds * 16000) // CHUNK
    rec = None
    if keep:
        try:
            gc.collect()
            rec = bytearray(chunks * CHUNK * 2)
        except MemoryError:
            rec = None
    top = low = None
    loud = same = 0
    first = None
    drv = r.chest.drv
    c = r.chest.cfg
    m = a._mic()
    try:
        m.readinto(raw)     # the first moments are a pop
        for i in range(chunks):
            m.readinto(raw)
            _to16(raw, out, CHUNK, a.mic_shift)
            pk = peak(out, CHUNK)
            top = pk if top is None or pk > top else top
            low = pk if low is None or pk < low else low
            if pk >= 32000:
                loud += 1
            word = bytes(raw[:4])
            if first is None:
                first = word
            if word == first and bytes(raw[CHUNK * 2:CHUNK * 2 + 4]) == first:
                same += 1
            if rec is not None:
                rec[i * CHUNK * 2:(i + 1) * CHUNK * 2] = out
            if drv:
                bars = min(8, pk * 9 // 12000)
                rows = bytes(0xff if 7 - row < bars else 0 for row in range(8))
                drv.show(_transform(rows, c.get('rotate', 0), c.get('mirror', False)), '#30ff60', max(30, c.get('brightness', 40)))
    finally:
        m.deinit()
    heard = rec
    percent = top * 100 // 32767
    if top <= 2 or same == chunks:
        return False, 'no signal at all (always the same value): the SD wire, the 3V3 and GND wires, or L/R not joined to GND'
    if loud > chunks // 2:
        return False, 'far too loud (it clips): set MIC_SHIFT in config.py two higher'
    if top < 250:
        return True, 'it works but hears next to nothing (loudest %d%%): speak close to it; if that stays so, set MIC_SHIFT in config.py one or two lower' % percent, 'very quiet (%d%%)' % percent
    return True, 'it hears sound (loudest %d%%, quietest moment %d%%)' % (percent, low * 100 // 32767), 'hears sound (%d%%)' % percent


def play_back(r, rec):
    a = r.audio
    amp = a._amp()
    try:
        mv = memoryview(rec)
        for i in range(0, len(rec), 2048):
            amp.write(mv[i:i + 2048])
    except Exception:
        amp.deinit()
        raise
    from audio import finish
    finish(amp)


def arms(r, which=None):
    m = r.motion
    if not m:
        return False, 'not started'
    rest, up = m.cfg.get('armRest', 20), m.cfg.get('armUp', 110)
    for name, servo, mirrored in (('left', m.left, False), ('right', m.right, True)):
        if which and which != name:
            continue
        for a, b in ((rest, up), (up, rest)):
            for i in range(1, 16):
                angle = a + (b - a) * i / 15
                servo.move(180 - angle if mirrored else angle)
                time.sleep_ms(25)
            time.sleep_ms(250)
        servo.off()
        time.sleep_ms(300)      # one at a time: two starting together pull twice the current
    return None, 'the left arm up and down, then the right arm', 'moved'


def sensor(r, seconds=6):
    s = r.presence
    if not s:
        return False, 'not started'
    highs = lows = 0
    end = time.ticks_add(time.ticks_ms(), int(seconds * 1000))
    shown = None
    while time.ticks_diff(end, time.ticks_ms()) > 0:
        v = s.pin.value()
        if v:
            highs += 1
        else:
            lows += 1
        if v != shown:
            r.face.show_text('SENSOR', 'SOMEONE' if v else 'NOBODY')
            shown = v
        time.sleep_ms(50)
    if highs and lows:
        return True, 'it saw someone, and it saw nobody: it works', 'saw someone come or go'
    if highs:
        return True, 'it sees someone all the time (fine if you sat in front of it; walk away for ten seconds to see it change)', 'sees someone'
    return None, 'it saw nobody the whole time: wave at it. If it never changes, check OUT, 5 V and GND', 'saw nobody'


def knob(r, seconds=6):
    k = r.knob
    if not k:
        return False, 'not started'
    turned = presses = 0
    k.take()
    end = time.ticks_add(time.ticks_ms(), int(seconds * 1000))
    shown = None
    while time.ticks_diff(end, time.ticks_ms()) > 0:
        turned += k.take()
        if k.button() in ('press', 'hold'):
            presses += 1
        if (turned, presses) != shown:
            r.face.show_text('KNOB', '%+d' % turned, 'PUSHED %d' % presses)
            shown = (turned, presses)
        time.sleep_ms(40)
    if not turned and not presses:
        return None, 'no turn and no push seen: turn it. If it stays at 0, check CLK, DT, + (to 3V3) and GND', 'not touched'
    words = 'turned %+d clicks' % turned if turned else 'not turned'
    if turned < 0:
        words += ' (if you turned it clockwise, switch on "reverse" for the knob in the portal)'
    return True, words + (', pushed %d time%s' % (presses, '' if presses == 1 else 's') if presses else ', not pushed')


def touch(r, seconds=6):
    t = r.touch
    if not t:
        return False, 'not started'
    seen = 0
    end = time.ticks_add(time.ticks_ms(), int(seconds * 1000))
    r.face.show_text('TOUCH', 'ME')
    while time.ticks_diff(end, time.ticks_ms()) > 0:
        if t._pressed():
            seen += 1
            r.face.show_text('TOUCH', 'FELT IT')
        time.sleep_ms(50)
    return (True, 'it felt a touch', 'felt a touch') if seen else (None, 'no touch felt', 'not touched')


def buttons(r, seconds=10):
    felt = {}
    stuck = {}
    for b in r.buttons:
        stuck[b.name] = b.down()
    end = time.ticks_add(time.ticks_ms(), int(seconds * 1000))
    shown = None
    while time.ticks_diff(end, time.ticks_ms()) > 0 and len(felt) < len(r.buttons):
        for b in r.buttons:
            if not b.down():
                stuck[b.name] = False
            elif not stuck[b.name]:
                felt[b.name] = True
        words = tuple(b.name[0].upper() + ('+' if b.name in felt else '-') for b in r.buttons)
        if words != shown:
            r.face.show_text('TOUCH ALL', ' '.join(words))
            shown = words
        time.sleep_ms(30)
    for b in r.buttons:
        b.swallow()         # these were for the test
    on = [b.name for b in r.buttons if stuck[b.name]]
    if on:
        return False, '%s pressed the whole time: change "rests high" for it in the portal (robot page, Wi-Fi & update)' % ' and '.join(on)
    felt = [b.name for b in r.buttons if b.name in felt]    # (left to right)
    if not felt:
        return None, 'no touch felt. Check VCC to 3V3, GND, and I/O on ' + _pins_of(r), 'not touched'
    missing = [b.name for b in r.buttons if b.name not in felt]
    if missing:
        return True, 'felt %s, but not %s (touch it, or check its wire: %s)' % (' and '.join(felt), ' or '.join(missing), _pins_of(r)), 'felt ' + ' and '.join(felt)
    return True, 'all of them work', 'felt ' + ' and '.join(felt)


def _pins_of(r):
    return ', '.join('%s = pin %d' % (b.name, b.pin_no) for b in r.buttons)


def button(r, seconds=5):
    seen = 0
    end = time.ticks_add(time.ticks_ms(), int(seconds * 1000))
    r.face.show_text('PRESS', 'BUTTON')
    while time.ticks_diff(end, time.ticks_ms()) > 0:
        if r.talk():
            seen += 1
            r.face.show_text('BUTTON', 'PRESSED')
        time.sleep_ms(50)
    return (True, 'pressed') if seen else (None, 'not pressed')


# name, title, is it fitted, the step, what to look for, which wires to check
STEPS = (
    ('screen', 'The face screen', lambda r: True, screen, 'The screen turns red, green, then blue, and then says THIS WAY UP, readable and the right way up.',
     lambda: 'Red and blue swapped: set LCD_MADCTL = 0x00 in config.py. Nothing at all: ' + _pins('lcd_sck', 'lcd_mosi', 'lcd_cs', 'lcd_dc', 'lcd_rst', 'lcd_bl') + ', plus 3V3 and GND.'),
    ('chest', 'The chest lights', lambda r: config.MATRIX != 'none', chest, 'Every light comes on, then an arrow that should point UP, then a line moving from top to bottom.',
     lambda: 'Arrow pointing the wrong way: turn or mirror the chest in the portal (Face & chest). Nothing: ' + (_pins('mx_clk', 'mx_din', 'mx_cs') if config.MATRIX == 'max7219' else _pins('np_pin')) + ', plus 5 V and GND.'),
    ('speaker', 'The speaker', lambda r: config.AUDIO, speaker, 'Four notes, each higher than the last.',
     lambda: 'Silence: ' + _pins('amp_bclk', 'amp_lrc', 'amp_din') + ' on the amplifier, its Vin to 5 V and GND, and the speaker on its two screw terminals. Crackling or restarts: the power supply is too weak.'),
    ('mic', 'The microphone', lambda r: config.AUDIO, mic, 'Say something for three seconds: the chest shows how loud it hears you, and then it plays you back.',
     lambda: 'Check ' + _pins('mic_sck', 'mic_ws', 'mic_sd') + ', VDD to 3V3 (not 5 V), GND, and L/R joined to GND.'),
    ('arms', 'The arms', lambda r: config.SERVOS, arms, 'The LEFT arm goes up and down, then the RIGHT arm.',
     lambda: 'Wrong arm first: swap servo_left and servo_right in config.py (or the two plugs). No movement: ' + _pins('servo_left', 'servo_right') + ' (the orange or yellow wire), red to 5 V, brown to GND. If the board restarts when they move, the power supply is too weak.'),
    ('sensor', 'The presence sensor', lambda r: bool(r.presence), sensor, 'For six seconds the face says SOMEONE or NOBODY. Move away and come back.',
     lambda: 'Check OUT on the pin set in the portal, VCC to 5 V (3V3 for some modules) and GND. The RD-04 needs a few seconds after power-on.'),
    ('knob', 'The volume knob', lambda r: bool(r.knob), knob, 'For six seconds: turn it clockwise (the number should go up) and push it.',
     lambda: 'Counting down when turned clockwise: switch on "reverse" in the portal. Nothing: CLK, DT and SW on the pins set in the portal, + to 3V3, GND to GND.'),
    ('touch', 'The touch sensor', lambda r: bool(r.touch), touch, 'Touch its head within six seconds.',
     lambda: 'Check ' + (_pins('touch_pin') if config.TOUCH == 'pad' else _pins('touch_sda', 'touch_scl')) + ', 3V3 and GND.'),
    ('buttons', 'The touch buttons', lambda r: bool(r.buttons), buttons, 'Touch each of the buttons on its base within ten seconds. The face shows a + for each one it felt.',
     lambda: 'VCC to 3V3, GND to GND, I/O to the pin set in the portal. One that seems pressed all the time rests the other way: change "rests high" for it.'),
    ('button', 'The talk button', lambda r: not any(b.pin_no == config.PINS.get('talk_button', -1) for b in r.buttons), button, 'Press the talk button (BOOT on the board) within five seconds.',
     lambda: 'Check ' + _pins('talk_button') + ' (the button joins it to GND).'),
)


def quick(robot, part=None):
    """Without questions (the portal's Self-test): every fitted part in turn, or just one.
    Returns [(what, detail), ...] notes: one line for what went fine, one for each problem."""
    fine, notes = [], []
    for name, _title, fitted, step, _look, _wires in STEPS:
        if (part and part != name) or name == 'button' and not part:
            continue
        if not fitted(robot):
            if part:
                notes.append(('Self-test: no %s is fitted' % name, 'So says config.py, or no pins were set for it in the portal.'))
            continue
        try:
            got = step(robot)
            if got[0] is False:
                notes.append(('Self-test: the %s has a problem' % name, got[1]))
            else:
                fine.append('%s %s' % (name, got[2] if len(got) > 2 and got[2] else got[1]))
        except Exception as e:
            notes.append(('Self-test: the %s could not be tested' % name, repr(e)))
        gc.collect()
    if fine:
        notes.insert(0, ('Self-test', ', '.join(fine)))
    return notes


def run(part=None):
    """With questions, in Thonny's Shell."""
    import picobot
    print('\nPico-Bot check-up. Starting the parts...')
    r = picobot.Robot()
    for what, why in r.trouble:
        print('  ! The %s did not start: %s' % (what, why))
    results = []
    for name, title, fitted, step, look, wires in STEPS:
        if part and part != name:
            continue
        if not fitted(r):
            if part:
                print('\n%s: not fitted, says config.py (or no pins were set for it in the portal).' % title)
            continue
        while True:
            print('\n== %s ==' % title)
            print(look)
            time.sleep_ms(600)
            try:
                got = step(r, keep=True) if name == 'mic' else step(r)
                rec = heard if name == 'mic' else None
            except Exception as e:
                got = (False, 'it could not be started: %s' % e)
                rec = None
            fine, words = got[0], got[1]
            if fine is not None or name in ('sensor', 'knob', 'touch', 'button', 'buttons'):
                print('  -> ' + words)
            if name == 'mic' and fine and rec:
                print('  Playing it back...')
                try:
                    play_back(r, rec)
                except Exception as e:
                    print('  (could not play it back: %s)' % e)
            got = rec = None
            gc.collect()
            if fine is False:
                answer = 'n'
                try:
                    if input('  Enter to go on, r to try again: ').strip().lower() == 'r':
                        continue
                except EOFError:
                    pass
            else:
                try:
                    answer = input('  Did that work? Enter = yes, n = no, r = again: ').strip().lower()
                except EOFError:
                    answer = ''
                if answer == 'r':
                    continue
            ok = not answer.startswith('n')
            if not ok:
                print('  ' + wires())
            results.append((name, ok, words))
            break
    r.face.show_text('CHECK-UP', 'DONE')
    print('\n== Result ==')
    for name, ok, words in results:
        print('  %-8s %s' % (name, 'fine' if ok else 'NOT working: ' + words))
    try:
        import ota
        ota.note('Check-up', ', '.join('%s %s' % (n, 'fine' if ok else 'NOT working') for n, ok, _w in results))
    except Exception:
        pass
    print('\nPress the reset button (or type  import main ) to start the robot again.')


if __name__ == '__main__':
    run()
