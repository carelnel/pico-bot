# What the moving face costs: runs the firmware's face.py (with life.py and decor.py) and chest.py
# through a few scenes at the robot's 25 ticks a second and counts, per tick, what a real board would
# have to do: bytes sent to the screen, patches redrawn, rows sent to the chest, and the memory used
# up (garbage the collector must clear later). Prints one line, COST <json>, for tests/face-cost.test.ts.
#
# What it cannot say is how long the board's processor takes over the Python itself. For that, run
# `import checkup; checkup.pace()` on the robot (see docs/face-life.md).
#
#   micropython -X heapsize=16M .../cost.py [theme]      (in a folder holding the firmware)
import gc
import json
import sys
import time as real

sys.path.insert(0, sys.argv[0].rsplit('/', 1)[0] + '/stubs')
sys.path.insert(0, '')


class Clock:
    """The firmware's clock, moved on by hand, so every run is the same."""
    now = 1000

    def ticks_ms(self):
        return Clock.now

    def ticks_us(self):
        return Clock.now * 1000

    def ticks_diff(self, a, b):
        return a - b

    def ticks_add(self, a, b):
        return a + b

    def sleep_ms(self, n):
        pass

    def localtime(self, *a):
        return real.localtime(*a)

    def time(self):
        return real.time()


sys.modules['time'] = Clock()

import machine
import config
from gc9a01 import GC9A01
from face import Face
from chest import Chest, Max7219
from life import N

P = config.PINS
spi = machine.SPI(config.LCD_SPI_ID, baudrate=config.LCD_BAUD, sck=machine.Pin(P['lcd_sck']), mosi=machine.Pin(P['lcd_mosi']), miso=None)
display = GC9A01(spi, P['lcd_cs'], P['lcd_dc'], P['lcd_rst'], -1, config.LCD_MADCTL)
theme = sys.argv[1] if len(sys.argv) > 1 else 'classic'
TICK = 40
# The bench's own picture of the screen uses memory with every row it copies; a real screen uses none.
machine.screen.count_only = True


def face_with(season=''):
    cfg = dict(config.DEFAULTS['face'])
    cfg['theme'] = theme
    cfg['season'] = season
    return Face(display, cfg)


def measure(name, face, chest, ms, each=None):
    """Runs a scene for `ms` and says what a tick of it costs, on average and at worst."""
    # Settle first: the first tick draws the whole face, which is not what this scene costs.
    for _ in range(5):
        Clock.now += TICK
        face.tick()
        chest and chest.tick()
    gc.collect()
    ticks = ms // TICK
    total = worst = quiet = 0
    drawn0 = face.drawn + (face.decor.drawn if face.decor else 0)
    rows0 = chest.drv.writes if chest else 0
    garbage = worst_garbage = 0
    spent = 0
    for i in range(ticks):
        Clock.now += TICK
        if each:
            each(i)
        b = machine.screen.bytes
        a = gc.mem_alloc()
        t = real.ticks_us()
        face.tick()
        if chest:
            chest.tick()
        spent += real.ticks_diff(real.ticks_us(), t)
        g = gc.mem_alloc() - a
        if g >= 0:          # a collection in the middle would make it negative: leave that tick out
            garbage += g
            if g > worst_garbage:
                worst_garbage = g
        b = machine.screen.bytes - b
        total += b
        if b > worst:
            worst = b
        if not b:
            quiet += 1
    return {
        'scene': name, 'ticks': ticks,
        'bytes': total // ticks, 'worstBytes': worst, 'quietPct': quiet * 100 // ticks,
        'patches': (face.drawn + (face.decor.drawn if face.decor else 0) - drawn0) * 100 // ticks,
        'chestRows': ((chest.drv.writes - rows0) * 100 // ticks) if chest else 0,
        'garbage': garbage // ticks, 'worstGarbage': worst_garbage,
        'pcMicros': spent // ticks,
    }


out = []
voice = N['pretend']

face = face_with()
out.append(measure('resting', face, None, 20000))

chest = Chest(Max7219(P['mx_clk'], P['mx_din'], P['mx_cs']), dict(config.DEFAULTS['chest']))
chest.play('speaking')


def talk(i):
    face.speak(voice[(i * TICK // N['pretendMs']) % len(voice)])
    t = face.life.talk
    chest.voice(t if t > 0 else 0)


out.append(measure('talking', face, chest, 20000, talk))
face.speak(-1)
chest.voice(None)

faces = ('happy', 'sad', 'angry', 'surprised', 'neutral', 'love', 'sleepy', 'wink', 'excited', 'neutral')


def change(i):
    if i % 20 == 0:
        face.set(faces[(i // 20) % len(faces)])


out.append(measure('changing face every 0.8 s', face, None, 20000, change))

moves = ('nod', 'shake', 'roll', 'dart')
face.set('neutral')


def eyes(i):
    if i % 40 == 0:
        face.move(moves[(i // 40) % len(moves)])


out.append(measure('nodding and shaking', face, None, 12000, eyes))

for season in ('christmas', 'newyear', 'valentine', 'halloween', 'party'):
    face = face_with(season)
    if face.dress_trouble:
        raise Exception(face.dress_trouble)
    out.append(measure('resting, wearing ' + season, face, None, 12000))
out.append(measure('talking, wearing party', face, None, 12000, lambda i: face.speak(voice[(i * TICK // N['pretendMs']) % len(voice)])))

# Memory: what the face holds on to, measured by building one more.
gc.collect()
before = gc.mem_alloc()
extra = face_with()
gc.collect()
plain = gc.mem_alloc() - before
before = gc.mem_alloc()
dressed = face_with('christmas')
gc.collect()
snow = gc.mem_alloc() - before

print('COST ' + json.dumps({'theme': theme, 'baud': config.LCD_BAUD, 'scenes': out, 'faceBytes': plain, 'dressedBytes': snow, 'errors': machine.screen.errors[:3]}))
