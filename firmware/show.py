# The show: a short routine the robot plays by itself, for an audience. The portal writes it as a
# "score" (shared/demo.ts): a list of acts, each a list of small steps. Nothing here needs the
# server, so it plays just the same on a phone hotspot that is slow or has dropped out.
#
# A step is a list; its first item says what it is:
#   f face             c chest animation       m chest frames (hex, ms a frame)
#   g gesture (arms)   t words on the face     n the "thinking" network, 1 or 0
#   p a picture (its id), kept on the robot beforehand
#   k a clock face     b beeps (Hz, ms, ...)   l look (x, y)        w wait (ms)
# Only `w` takes time. Parts that are not fitted are skipped, and so is a step this version does
# not know (a newer portal may send more).
import time

try:
    import asyncio
except ImportError:
    import uasyncio as asyncio


def acts_of(score, act=None):
    """The acts to play: all of them, or the one that was asked for. Anything that isn't an act is left out."""
    out = []
    for a in score if isinstance(score, list) else []:
        if isinstance(a, dict) and isinstance(a.get('s'), list) and (not act or a.get('k') == act):
            out.append(a)
    return out


def _tune(robot, notes, gentle):
    """A few notes through one opening of the speaker, with the face kept moving in between."""
    a = robot.audio
    if not a or gentle or robot.muted or not a.volume:
        return
    from audio import finish
    amp = a._amp()
    try:
        for i in range(0, len(notes) - 1, 2):
            amp.write(a.tone(int(notes[i]), min(600, int(notes[i + 1]))))
            robot.tick()
    except Exception:
        amp.deinit()
        raise
    finish(amp)


def step(robot, s, gentle=False):
    """Carries out one step. Returns the milliseconds to wait after it (0 for all but `w`)."""
    op = s[0]
    if op == 'w':
        return max(0, min(60000, int(s[1])))
    if op == 'f':
        robot.face.neural(False)
        robot.face.set(s[1])
    elif op == 'c':
        robot.chest.play(s[1])
    elif op == 'm':
        robot.chest.play_frames(s[1], s[2] if len(s) > 2 else 80, 1)
    elif op == 'g':
        if robot.motion and not gentle:
            robot.motion.gesture(s[1])
    elif op == 't':
        robot.face.show_text(*[str(x)[:12] for x in s[1:3]])
    elif op == 'n':
        if s[1]:
            robot.face.neural(True)
        else:
            robot.face.neural(False)
    elif op == 'k':
        if robot.clock_ready():
            c = dict(robot._clock_cfg())
            if s[1]:
                c['face'] = s[1]
            robot.face.show_clock(c)
    elif op == 'p':
        import picture
        if picture.kept(s[1]):
            robot.face.show_panel(picture.Picture(robot.face, s[1]))
    elif op == 'l':
        robot.face.look(int(s[1]), int(s[2]))
    elif op == 'b':
        _tune(robot, s[1:], gentle)
    return 0


async def play(robot, score, act=None, gentle=False):
    """Plays the acts in order. Stops early when `robot.show_stop` is set (a tap, the button, the
    portal). Returns how many acts were played to the end."""
    done = 0
    try:
        import picture
        for pid in picture.wanted(acts_of(score, act)):
            if not robot.alone():
                await picture.fetch(robot, pid)
    except Exception as e:
        print('show: without its picture:', e)
    for a in acts_of(score, act):
        if a.get('n') == 'clock' and not robot.clock_ready():
            continue        # no time from the server yet: the clock act would have nothing to show
        robot.show_act = a.get('k')
        for s in a['s']:
            if robot.show_stop:
                return done
            try:
                wait = step(robot, s, gentle)
            except Exception as e:
                # One step that can't be done (a face this version doesn't have) is no reason to stop.
                print('show: step skipped:', s[:2], e)
                wait = 0
            until = time.ticks_add(time.ticks_ms(), wait)
            while wait and time.ticks_diff(until, time.ticks_ms()) > 0:
                if robot.show_stop:
                    return done
                await asyncio.sleep_ms(40)
        done += 1
    return done
