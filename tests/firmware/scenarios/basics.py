# Ordinary life: starting, commands, talking, the knob and the sensor, sound.
import asyncio
import gc
import time

import machine

LIMITS = {}     # seconds a scenario may take, where the usual minute is not enough


async def up(b, beats=2):
    await b.wait(lambda: b.ctl()['heartbeats'] >= beats, 30, 'the robot to check in')
    return b.robot


async def day(b):
    """Start, pair, get the settings, run a few commands, refuse nonsense."""
    r = await up(b, 3)
    b.check(r.config_version == b.ctl()['config']['version'], 'the settings from the server were not applied')
    ids = [b.command(type='expression', name='happy', seconds=1), b.command(type='chest', name='happy', seconds=1),
           b.command(type='text', text='HI', seconds=1), b.command(type='nonsense')]
    last = await b.done(ids[-1])
    b.check(last['ok'] is False, 'an unknown command should be refused')
    first = await b.done(ids[0])
    b.check(first['ok'], 'the face command failed: %s' % first.get('error'))
    b.finish(state=b.ctl()['last'], screen_errors=machine.screen.errors, lit=machine.screen.lit())


async def unusable(b):
    """Settings this robot can't put to use: it keeps the ones it had, says so once, and doesn't ask again."""
    r = await up(b)
    volume = r.cfg['voice']['volume']
    sent = b.ctl()['configSent']
    bad = b.ctl()['config']
    bad['version'] = 2
    bad['voice']['volume'] = 5
    del bad['motion']
    b.ctl(config=bad)
    await b.wait(lambda: r.config_version == 2, 15, 'it to stop asking for settings it cannot use')
    beats = b.ctl()['heartbeats']
    await b.wait(lambda: b.ctl()['heartbeats'] >= beats + 3, 20, 'a few more check-ins')
    c = b.ctl()
    b.finish(volume=r.cfg['voice']['volume'], was=volume, sent=c['configSent'] - sent,
             notes=[e['detail'] for e in c['events'] if e['type'] == 'log' and 'settings' in e['detail']])


async def dribble(b):
    """A long answer (new settings) arrives in several pieces, as it does over real Wi-Fi."""
    r = await up(b)
    big = b.ctl()['config']
    big['version'] = 2
    big['voice']['volume'] = 55
    big['chest']['custom'] = {'x%d' % i: {'frames': [[1, 2, 3, 4, 5, 6, 7, 8]] * 6, 'ms': 100} for i in range(12)}
    b.ctl(config=big, dribble=300)
    await b.wait(lambda: r.config_version == 2, 15, 'the new settings to arrive whole')
    b.ctl(dribble=0)
    b.finish(volume=r.cfg['voice']['volume'])


async def speaker(b):
    """Sounds come out whole: the speaker isn't switched off while some is still waiting in it."""
    await up(b)
    s = machine.sound
    w0, p0 = s.written, s.played
    await b.done(b.command(type='identify'))
    beep = (s.written - w0, s.played - p0)
    w0, p0 = s.written, s.played
    d = await b.done(b.command(type='say', text='hello', audio={'id': 'a1'}), 20)
    # 16000 bytes of voice from the server; the rest is the quiet that pushes it out.
    b.finish(beep=beep, said=s.played - p0, say_ok=d['ok'])


async def nonsense(b):
    """Commands with missing or silly values are refused or ignored; none of them stops the robot."""
    r = await up(b)
    odd = [
        {'type': 'expression'}, {'type': 'expression', 'name': 'no-such-face'}, {'type': 'expression', 'name': 7, 'seconds': 'x'},
        {'type': 'chest'}, {'type': 'chest', 'name': 'no-such', 'seconds': -5}, {'type': 'matrix', 'frames': 'zz'},
        {'type': 'matrix', 'frames': 'ff' * 8, 'ms': 0, 'loops': None}, {'type': 'matrix'}, {'type': 'gesture', 'name': 'moonwalk'},
        {'type': 'servo', 'left': 'up'}, {'type': 'servo', 'left': 9999, 'right': -50}, {'type': 'say'}, {'type': 'say', 'text': None, 'audio': {'id': None}},
        {'type': 'say', 'text': 'x', 'audio': 'not-a-dict'}, {'type': 'clock', 'seconds': 'soon'}, {'type': 'clock', 'on': True, 'face': 'no-such-face'},
        {'type': 'text'}, {'type': 'text', 'text': 12345}, {'type': 'text', 'text': 'x' * 300, 'seconds': None}, {'type': 'thinking'},
        {'type': 'wifi'}, {'type': 'wifi', 'forget': 3}, {'type': 'read'}, {'type': 'read', 'name': '../config.py'}, {'type': 'read', 'name': 'config.py'},
        {'type': 'remove', 'name': 'main.py'}, {'type': 'music', 'path': '/nowhere'}, {'type': 'music_stop'}, {'type': 'update', 'files': []},
        {'type': 'update'}, {'type': 'selftest', 'part': 'tail'}, {'type': None}, {},
    ]
    ids = [b.command(**c) for c in odd]
    for i in ids:
        await b.done(i, 40)
    frames = r.face.frame
    await b.asyncio.sleep(1.5)
    b.check(r.face.frame > frames + 10, 'the face stopped after the odd commands')
    seen = b.ctl()
    hidden = [x for x in seen['reports'] if x.get('kind') == 'file' and 'secret' in x.get('text', '') and '(hidden)' not in x.get('text', '')]
    b.check(not hidden, 'a file report gave away the Wi-Fi password')
    b.check(not r.fatal, 'a background job gave up: %r' % r.fatal)
    b.finish(refused=sum(1 for d in seen['done'] if not d['ok']), total=len(ids), screen_errors=machine.screen.errors)
LIMITS['nonsense'] = 90


async def talk(b):
    """Hold the talk button, speak, get an answer: the recording reaches the server, the reply plays."""
    r = await up(b)
    r.cfg['voice']['recordSeconds'] = 1
    machine.set_pin(0, 0)                   # BOOT pressed
    await b.asyncio.sleep(0.4)
    machine.set_pin(0, 1)
    got = await b.wait(lambda: b.ctl()['converse'], 20, 'the recording to reach the server')
    await b.wait(lambda: r.mode == 'idle' and machine.sound.played >= 16000, 20, 'the answer to be played')
    # And once more with the server falling over: a sad face, no crash.
    b.ctl(mode='error')
    machine.set_pin(0, 0)
    await b.asyncio.sleep(0.3)
    machine.set_pin(0, 1)
    await b.wait(lambda: r.face.expression == 'sad', 20, 'a sad face after the failed conversation')
    b.ctl(mode='ok')
    b.finish(bytes=got[0]['bytes'], peak=got[0]['peak'])


async def heard_enough(b):
    """The server says it has heard the end of the sentence: the recording stops there, the rest is
    sent as silence at once, and the answer is played. A server that says nothing gets all of it."""
    r = await up(b)
    r.cfg['voice']['recordSeconds'] = 4
    b.ctl(heardEnoughAt=32000)              # one second in
    began = time.ticks_ms()
    r.listen()
    got = await b.wait(lambda: b.ctl()['converse'], 20, 'the recording to reach the server')
    took = time.ticks_diff(time.ticks_ms(), began)
    await b.wait(lambda: r.mode == 'idle' and machine.sound.played >= 16000, 20, 'the answer to be played')
    b.ctl(heardEnoughAt=0, clear=True)
    began = time.ticks_ms()
    r.listen()
    whole = await b.wait(lambda: b.ctl()['converse'], 20, 'the second recording to reach the server')
    took_whole = time.ticks_diff(time.ticks_ms(), began)
    await b.wait(lambda: r.mode == 'idle', 20, 'the second answer to be played')
    b.finish(early=got[0]['early'], bytes=got[0]['bytes'], sound=got[0]['sound'], ms=took, whole_sound=whole[0]['sound'], whole_ms=took_whole)


async def knob_and_sensor(b):
    """The knob changes the volume and tells the server; the sensor reports comings and goings."""
    r = await up(b)
    b.check(r.knob and r.presence, 'the knob or the sensor did not start: %s' % r.trouble)
    clk, dt, sw, pres = 6, 47, 2, 1
    start = r.volume

    def click(direction):
        seq = ((0, 1), (0, 0), (1, 0), (1, 1)) if direction > 0 else ((1, 0), (0, 0), (0, 1), (1, 1))
        for c, d in seq:
            machine.set_pin(clk, c)
            machine.set_pin(dt, d)
    for _ in range(3):
        click(1)
        await b.asyncio.sleep(0.15)
    await b.wait(lambda: r.volume != start, 5, 'the volume to change')
    turned = r.volume - start
    machine.set_pin(sw, 0)
    await b.asyncio.sleep(0.2)
    machine.set_pin(sw, 1)
    await b.wait(lambda: r.muted, 5, 'a push to mute')
    await b.wait(lambda: any(e['type'] == 'volume' for e in b.ctl()['events']), 10, 'the server to hear about the volume')
    machine.set_pin(pres, 1)
    await b.wait(lambda: any(e['type'] == 'presence' and e['detail'] == '1' for e in b.ctl()['events']), 10, 'the server to hear someone arrived')
    b.finish(turned=turned, screen_errors=machine.screen.errors)


async def selftest(b):
    """The portal's Self-test: every part in turn, and what it measured comes back as a note."""
    await up(b)
    d = await b.done(b.command(type='selftest'), 50)
    b.check(d['ok'], 'self-test failed: %s' % d.get('error'))
    note = await b.wait(lambda: [e['detail'] for e in b.ctl()['events'] if e['type'] == 'log' and e['detail'].startswith('Self-test')], 10, 'the self-test note')
    b.check(not b.ctl()['unauthorised'], 'asked the server for something without saying who it is')
    machine.sound.tone = 0                  # now a microphone that isn't wired up
    b.ctl(clear=True)
    await b.done(b.command(type='selftest', part='mic'), 30)
    dead = await b.wait(lambda: [e['detail'] for e in b.ctl()['events'] if e['type'] == 'log' and e['detail'].startswith('Self-test')], 10, 'the second note')
    b.finish(note=note[0], dead=dead[0])
LIMITS['selftest'] = 120


async def music(b):
    """Music plays in slices while the robot keeps checking in; a say or a stop ends it."""
    r = await up(b)
    b.ctl(audio_seconds=30)
    beats = b.ctl()['heartbeats']
    await b.done(b.command(type='music', path='/api/device/music/radio'))
    await b.wait(lambda: r.music, 5, 'the music to start')
    await b.asyncio.sleep(2)
    b.check(b.ctl()['heartbeats'] > beats + 3, 'check-ins stopped during music')
    await b.done(b.command(type='music_stop'), 10)
    b.check(not r.music, 'the music did not stop')
    b.finish(lag=r.lag)


async def soak(b):
    """Half a minute of everything at once: memory must not creep up, the screen must stay inside its edges."""
    r = await up(b)
    faces = ('happy', 'sad', 'angry', 'surprised', 'sleepy', 'thinking', 'listening', 'love', 'wink', 'dizzy', 'neutral')

    def used():
        gc.collect()
        return gc.mem_alloc()
    samples = []
    cfg = b.ctl()['config']
    faces_of_clock = __import__('os').getenv('BENCH_CLOCKS').split(',')
    for round_ in range(14):
        b.command(type='expression', name=faces[round_ % len(faces)], seconds=1)
        b.command(type='chest', name=('happy', 'scan', 'wifi', 'warning')[round_ % 4], seconds=1)
        if round_ % 3 == 0:
            b.command(type='matrix', frames='ff00ff00ff00ff00' * 20, ms=40, loops=1)
        if round_ % 4 == 1:
            b.command(type='thinking', on=True)
        if round_ % 4 == 2:
            b.command(type='thinking', on=False)
        if round_ % 5 == 3:
            b.command(type='clock', on=True, seconds=1)
        if round_ % 7 == 4:
            b.command(type='say', text='soak', audio={'id': 'a1'})
        cfg['version'] = 10 + round_
        cfg['face']['theme'] = ('classic', 'soft', 'scanner', 'anime', 'pixel')[round_ % 5]
        cfg['chest']['rotate'] = 90 * (round_ % 4)
        cfg['clock']['face'] = faces_of_clock[round_ % len(faces_of_clock)]
        b.ctl(config=cfg)
        await b.asyncio.sleep(2)
        samples.append(used())
    b.check(not r.fatal, 'a background job gave up: %r' % r.fatal)
    b.finish(first=samples[3], last=samples[-1], grew=samples[-1] - samples[3], screen_errors=machine.screen.errors,
             notes=[e['detail'] for e in b.ctl()['events'] if e['type'] == 'log'])
LIMITS['soak'] = 90


async def acting(b):
    """A scene of a story: its arms move while it is speaking, not after, and its chest wears the scene's drawing."""
    r = await up(b)
    await b.wait(lambda: not r.motion.busy(), 10, 'its arms to settle after starting')
    b.ctl(audio_seconds=3)
    s = machine.sound
    wore = []
    usual = r.chest.play

    def play(key, *a, **k):
        wore.append(key)
        return usual(key, *a, **k)
    r.chest.play = play
    mark = len(machine.log)
    p0 = s.played
    t0 = time.ticks_ms()
    cmd = b.command(type='say', text='and then the dragon sneezed', audio={'id': 'a1'}, expression='surprised', gesture='cheer', show='star')

    d = await b.done(cmd, 20)
    took = time.ticks_diff(time.ticks_ms(), t0)
    moves = [e for e in machine.log[mark:] if e[0] == 'pwm' and e[2] > 0]
    # While the voice was coming out (it lasts three seconds), not once it was over.
    during = [e for e in moves if time.ticks_diff(e[3], t0) < took - 800]
    b.finish(ok=d['ok'], moves=len(moves), during=len(during), spoke=s.played - p0, took=took, chest=wore)


async def cut_in(b):
    """Press the talk button while it speaks: it stops at once, drops the rest, and listens."""
    r = await up(b)
    r.cfg['voice']['recordSeconds'] = 1
    b.ctl(audio_seconds=6)
    s = machine.sound
    p0 = s.played
    machine.later(1000, 0, 0)       # BOOT pressed a second into the sentence
    machine.later(1400, 0, 1)
    first = b.command(type='say', text='a long sentence', audio={'id': 'a1'})
    second = b.command(type='say', text='and another', audio={'id': 'a2'})
    d1 = await b.done(first, 20)
    d2 = await b.done(second, 20)
    spoke = s.played - p0
    heard = await b.wait(lambda: b.ctl()['converse'], 20, 'it to listen after being cut short')
    # The server hears of the cut once: from a check-in, or with the new recording if that goes first.
    told = [e.get('detail') for e in b.ctl()['events'] if e['type'] == 'interrupt'] + [c['cut'] for c in heard if c['cut'] is not None]
    b.finish(spoke=spoke, first=d1, second=d2, told=told)
