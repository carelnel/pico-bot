# Runs the firmware's life.py (how the face moves) and decor.py (seasonal looks) through a script of
# events and prints what they say after every step, for tests/face-life.test.ts to compare with what
# shared/life.ts and shared/seasons.ts say for the same script. Run in a folder holding the firmware:
#
#   micropython .../lifetrace.py script.json
import json
import sys

sys.path.insert(0, sys.argv[0].rsplit('/', 1)[0] + '/stubs')
sys.path.insert(0, '')

import face_data as D
import life as lifemod
from life import Life

script = json.load(open(sys.argv[1]))
out = []

if script.get('life'):
    L = Life(script['seed'])
    box = [0] * 6
    styles = script['styles']
    for op in script['life']:
        what = op[0]
        if what == 'step':
            L.step(op[1])
            row = [L.t, L.shown_key, L.gx, L.gy, L.ox, L.oy, L.talk, L.heard, L.frame]
            for e in L.eyes:
                row.append(e.shape)
                row.extend(e.out)
            for theme, wide, tall, cut in styles:
                rx, ry = D.EYE_SIZE[theme]
                for side in (-1, 1):
                    ring = L.eyes[0 if side < 0 else 1].shape == 'ring'
                    lifemod.eye_box(L, side, rx, ry, wide if ring else 1024, tall if ring else 1024, cut, box)
                    row.extend(box)
            out.append(row)
        elif what == 'pose':
            L.pose(op[1], op[2])
        elif what == 'snap':
            L.snap(op[1])
        elif what == 'pop':
            L.pop_in()
        elif what == 'speak':
            L.speak(op[1])
        elif what == 'hear':
            L.hear(op[1])
        elif what == 'move':
            L.move(op[1])
        elif what == 'look':
            L.look(op[1], op[2], op[3])
        elif what == 'blink':
            L.blink_ms = op[1]
        elif what == 'around':
            L.look_around = bool(op[1])
        elif what == 'steady':
            L.steady = bool(op[1])
        elif what == 'tune':
            L.size, L.eye_dx = op[1], lifemod.EYE_DX + op[2]
        elif what == 'sizes':
            out.append([lifemod.squeezed(op[1], op[2], op[3]), lifemod.shrunk(op[1], op[2]), lifemod.sized(op[1], op[2])])

if script.get('bits'):
    import season_data
    from decor import Bit
    for key, times in script['bits']:
        bits = [Bit(spec, {}, 0) for spec in season_data.SEASONS[key]['bits']]
        for t in times:
            row = []
            for b in bits:
                b.place(t)
                row.extend((b.x, b.y, b.f))
            out.append(row)

if script.get('arms'):
    import moves_data
    from motion import arms_at
    for name, start, times in script['arms']:
        steps = moves_data.ARM_MOVES[name] if isinstance(name, str) else moves_data.TALK_BEATS[name]
        for t in times:
            out.append(arms_at(steps, t, start[0], start[1]))

print('TRACE ' + json.dumps(out))
