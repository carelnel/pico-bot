# For a run against a real Pico-Bot server, driven from outside (scripts/robot-check.mjs): it does
# what it is told through small files in the robot's folder, and says what a person would see.
#
# Orders (one file `order-<n>.txt` each, one order per line):
#   pin <n> <level>            what the outside world puts on a pin, now
#   cut <ms> <pin>             press that pin <ms> into the next thing it says, for 400 ms
#   tone <hz>                  what the microphone hears (0 = silence)
#   shot <file>                saves what the screen shows (a .ppm picture)
#   quit                       ends the run
#
# What it prints:  SEE {...} whenever what you would see changes,  PLAY ... around every sound.
import json
import os

import machine

LIMITS = {'scenario': 600}
armed = []


def listen_in(r):
    """Reports every sound it plays, and presses what was asked for a moment into it."""
    play = r._play

    def _play(audio, *more):
        if armed:
            ms, pin = armed.pop(0)
            machine.later(ms, pin, 0)
            machine.later(ms + 400, pin, 1)
        before = machine.sound.written
        ok = False
        try:
            ok = play(audio, *more)
            return ok
        finally:
            print('PLAY ' + json.dumps({'bytes': machine.sound.written - before, 'ok': ok, 'cut': getattr(r, 'interrupted', False)}))
    r._play = _play


def obey(b, line):
    p = line.split()
    if not p:
        return
    if p[0] == 'pin':
        machine.set_pin(int(p[1]), int(p[2]))
    elif p[0] == 'cut':
        armed.append((int(p[1]), int(p[2])))
    elif p[0] == 'tone':
        machine.sound.tone = int(p[1])
    elif p[0] == 'shot':
        machine.screen.save(p[1])
        print('SHOT ' + p[1])
    elif p[0] == 'quit':
        b.finish()


async def scenario(b):
    shown = None
    wired = None
    while True:
        await b.asyncio.sleep_ms(100)
        for name in sorted(n for n in os.listdir() if n.startswith('order-') and n.endswith('.txt')):
            lines = open(name).read().split('\n')
            os.remove(name)
            for line in lines:
                obey(b, line)
        r = b.robot
        if not r:
            continue
        if wired is not r:
            wired = r
            listen_in(r)
        face = getattr(r, 'face', None)
        see = {
            'mode': r.mode,
            'version': getattr(r, 'version', None),
            'config': getattr(r, 'config_version', None),
            'face': getattr(face, 'expression', None),
            'screen': getattr(face, 'mode', None),
            'chest': getattr(getattr(r, 'chest', None), 'key', None),
            'text': list(face.text_lines) if face and getattr(face, 'mode', None) == 'text' and face.text_lines else None,
            'offline': getattr(r, 'offline', None),
            'busy': bool(getattr(r, 'busy', False)),
            'wake': bool(getattr(r, 'wake', None) and r.wake.connected),
        }
        if see != shown:
            shown = see
            print('SEE ' + json.dumps(see))
