# Everything the robot has learnt since 0.12, at once: reactions, the show, the speed dial, talking,
# the clock, sleep, music, seasonal looks, the knob, the sensor, a pat on the head, and a connection
# that comes and goes. No single one of these is the test: what is checked is that whatever order
# they arrive in, the robot ends up its usual self, with nothing stuck and nothing leaking.
import gc
import os
import random
import time

import machine
import network
from basics import up

LIMITS = {}

import config

_P = config.PINS
CLK, DT, SW, PRES, PAD, BOOT = _P['enc_clk'], _P['enc_dt'], _P['enc_sw'], _P['presence_pin'], _P['touch_pin'], _P.get('talk_button', 0)
FACES = ('happy', 'sad', 'angry', 'surprised', 'sleepy', 'thinking', 'listening', 'love', 'wink', 'dizzy', 'neutral')


def _click(direction):
    seq = ((0, 1), (0, 0), (1, 0), (1, 1)) if direction > 0 else ((1, 0), (0, 0), (0, 1), (1, 1))
    for c, d in seq:
        machine.set_pin(CLK, c)
        machine.set_pin(DT, d)


async def _press(b, pin, down, ms):
    machine.set_pin(pin, down)
    await b.asyncio.sleep_ms(ms)
    machine.set_pin(pin, 1 - down)


async def mayhem(b):
    """A minute of everything in a random order (BENCH_SEED picks the order, so a failure can be played again)."""
    r = await up(b)
    seed = int(os.getenv('BENCH_SEED') or 1)
    random.seed(seed)
    seconds = int(os.getenv('BENCH_SECONDS') or 50)
    import moves_data
    reactions = list(moves_data.REACTIONS)
    score = (r.cfg.get('demo') or {}).get('score')
    cfg = b.ctl()['config']
    version = cfg['version']
    did = []

    def used():
        # (What the pretend hardware writes down for other tests is not the robot's memory.)
        del machine.log[:]
        del network.air.calls[:]
        gc.collect()
        return gc.mem_alloc()

    async def one():
        nonlocal version
        k = random.randint(0, 27)
        did.append(k)
        if k == 0:
            b.command(type='expression', name=random.choice(FACES), seconds=random.choice((None, 1, 2)))
        elif k == 1:
            b.command(type='react', name=random.choice(reactions))
        elif k == 2:
            b.command(type='react', name=random.choice(reactions), ambient=True)
        elif k == 3:
            b.command(type='eyes', name=random.choice(('nod', 'shake', 'roll')))
        elif k == 4:
            b.command(type='chest', name=random.choice(('happy', 'scan', 'wifi', 'warning')), seconds=1)
        elif k == 5:
            b.command(type='matrix', frames='ff00ff00ff00ff00' * 6, ms=40, loops=1)
        elif k == 6:
            b.command(type='say', text='hello there', audio={'id': 'a1'}, gesture=random.choice((None, 'wave', 'cheer')), eyes=random.choice((None, 'nod')))
        elif k == 7:
            b.command(type='say', text='quiet words')        # nothing to play: it mimes
        elif k == 8:
            b.command(type='thinking', on=True)
        elif k == 9:
            b.command(type='thinking', on=False)
        elif k == 10:
            b.command(type='sleep')
        elif k == 11:
            b.command(type='clock', on=True, seconds=random.choice((None, 1)), face=random.choice((None, 'weather')))
        elif k == 12:
            b.command(type='clock', on=False)
        elif k == 13 and score:
            b.command(type='show', act=random.choice((None, 'hello', 'lights')), score=score)
        elif k == 14:
            b.command(type='show_stop')
        elif k == 15:
            b.command(type='listen')
        elif k == 16:
            b.command(type='music', path='/api/device/music/x')
        elif k == 17:
            b.command(type='music_stop')
        elif k == 18:
            b.command(type='identify')
        elif k == 19:
            b.command(type='text', text='HI', seconds=1)
        elif k == 20:
            b.command(type='speedtest')
        elif k == 21:
            await _press(b, PAD, 1, random.choice((120, 1200)))         # a pat, or a hand held on its head
        elif k == 22:
            await _press(b, BOOT, 0, random.choice((150, 700)))         # the talk button
        elif k == 23:
            for _ in range(random.randint(1, 4)):
                _click(random.choice((1, -1)))
            if random.randint(0, 2) == 0:
                await _press(b, SW, 0, 150)
        elif k == 24:
            machine.set_pin(PRES, random.randint(0, 1))
        elif k == 25:
            version += 1
            cfg['version'] = version
            cfg['face']['theme'] = random.choice(('classic', 'soft', 'scanner', 'anime', 'pixel'))
            cfg['face']['season'] = random.choice((None, None, 'christmas', 'halloween', 'valentine', 'newyear', 'party'))
            cfg['face']['steadyEyes'] = bool(random.randint(0, 1))
            cfg['demo'] = dict(cfg.get('demo') or {}, on=bool(random.randint(0, 1)))
            b.ctl(config=cfg)
        elif k == 26:
            # The Wi-Fi blinks: the chip gets back on by itself.
            network.WLAN().drop()
        elif k == 27:
            b.ctl(mode=random.choice(('hang', 'error', 'refuse')))
            await b.asyncio.sleep(random.choice((0.5, 2.5)))
            b.ctl(mode='ok')

    began = time.ticks_ms()
    samples = []
    while time.ticks_diff(time.ticks_ms(), began) < seconds * 1000:
        await one()
        await b.asyncio.sleep_ms(random.choice((50, 200, 600, 1500)))
        if time.ticks_diff(time.ticks_ms(), began) > 12000 * (len(samples) + 1):
            samples.append(used())
    # And now leave it alone: awake, at home, nothing asked of it.
    b.ctl(mode='ok')
    machine.set_pin(PRES, 1)
    for pin, level in ((PAD, 0), (BOOT, 1), (SW, 1)):
        machine.set_pin(pin, level)
    version += 1
    cfg['version'] = version
    cfg['face']['season'] = None
    cfg['demo'] = dict(cfg.get('demo') or {}, on=False)
    b.ctl(config=cfg)
    b.command(type='music_stop')
    b.command(type='show_stop')
    # (A "thinking" that was switched on by command stays until it is switched off again: nothing
    # from the portal ends it, so when the random order stops on one, its other half is sent.)
    b.command(type='thinking', on=False)
    last = b.command(type='clock', on=False)
    await b.done(last, 60)
    quiet = time.ticks_ms()

    def settled():
        return (r.mode == 'idle' and not r.busy and not r.show and not r.music and not r.speed and not r.scene
                and r.face.mode == 'eyes' and r.config_version == version and not r.revert_at
                and not (r.motion and r.motion.busy()) and r.chest.hold_until is None)
    while not settled():
        if time.ticks_diff(time.ticks_ms(), quiet) > 75000:
            b.fail('seed %d: never came to rest: mode %s, busy %s, show %s, music %s, speed %s, scene %s, face %s (%s), settings %s/%s; did %s' % (
                seed, r.mode, r.busy, bool(r.show), bool(r.music), bool(r.speed), bool(r.scene), r.face.mode, r.face.expression, r.config_version, version, did[-12:]))
        if r.mode in ('sleeping', 'clock'):
            b.command(type='expression', name='neutral')        # anything from the portal wakes it
            await b.asyncio.sleep(1)
        await b.asyncio.sleep_ms(200)
    frames = r.face.frame
    await b.asyncio.sleep(1.5)
    b.check(r.face.frame > frames + 15, 'seed %d: the face stopped: %d frames in 1.5 s' % (seed, r.face.frame - frames))
    idle = r.cfg['face'].get('idleExpression', 'neutral')
    b.check(r.face.expression == idle, 'seed %d: left wearing %s instead of %s; did %s' % (seed, r.face.expression, idle, did[-12:]))
    b.check(r.chest.key == r.cfg['chest'].get('idleAnimation', 'heartbeat'), 'seed %d: the chest was left on %s' % (seed, r.chest.key))
    b.check(not r.fatal, 'seed %d: a background job gave up: %r' % (seed, r.fatal))
    b.check(not machine.sound.busy, 'seed %d: the microphone or speaker was left switched on: %s' % (seed, machine.sound.busy))
    end = used()        # (before this scenario fills memory with what the server saw)
    try:
        log = open('error.log').read()
    except OSError:
        log = ''
    seen = b.ctl()
    trouble = [e['detail'] for e in seen['events'] if e['type'] == 'log' and ('stopped' in e['detail'] or 'could not' in e['detail'])]
    b.finish(seed=seed, did=len(did), grew=end - samples[1], samples=samples, screen_errors=machine.screen.errors, log=log, trouble=trouble,
             modules=[m for m in ('show', 'speed', 'checkup', 'decor', 'season_data') if m in __import__('sys').modules])
LIMITS['mayhem'] = 200
