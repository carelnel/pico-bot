# Ordinary life: starting, commands, talking, the knob and the sensor, sound.
import asyncio
import gc
import json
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
    r.cfg['voice']['listenSeconds'] = 1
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
    """The server says it has heard the end of the sentence: the recording ends there and the answer
    is played. So it does when that word is lost on the way and the answer itself is the first
    thing to arrive. A server that says nothing gets the longest recording there is."""
    r = await up(b)
    r.cfg['voice']['listenSeconds'] = 4
    out = {}
    for name, ctl in (('told', dict(heardEnoughAt=32000)), ('lost', dict(heardEnoughAt=32000, loses102=True)), ('whole', dict(heardEnoughAt=0, loses102=False))):
        b.ctl(clear=True, **ctl)              # one second in
        played = machine.sound.played
        began = time.ticks_ms()
        r.listen()
        got = await b.wait(lambda: b.ctl()['converse'], 20, 'the recording to reach the server (%s)' % name)
        out[name + '_ms'] = time.ticks_diff(time.ticks_ms(), began)
        await b.wait(lambda: r.mode == 'idle' and machine.sound.played >= played + 16000, 20, 'the answer to be played (%s)' % name)
        out[name] = got[0]['bytes']
    b.finish(early=got[0]['early'], pieces=got[0]['pieces'], **out)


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


async def find_parts(b):
    """The portal's "Check what is connected": what answers, what is missing, and what is wired wrongly."""
    r = await up(b)
    P = b.config.PINS if hasattr(b, 'config') else __import__('config').PINS
    amp = (P['amp_bclk'], P['amp_lrc'], P['amp_din'])

    async def look():
        b.ctl(clear=True)
        d = await b.done(b.command(type='find_parts'), 60)
        b.check(d['ok'], 'the check failed: %s' % d.get('error'))
        got = await b.wait(lambda: [x for x in b.ctl()['reports'] if x['kind'] == 'parts'], 10, 'what it found')
        b.check(not [e for e in b.ctl()['events'] if e['type'] in ('press', 'volume')], 'looking at the wires counted as using them')
        return got[0]
    loose = await look()                    # no amplifier; nothing on the wires of the sensor and the knob
    machine.sound.hears = amp
    machine.set_pin(r.fitted['presence_pin'], 0)
    machine.set_pin(r.fitted['enc_clk'], 1)
    machine.set_pin(r.fitted['enc_dt'], 1)
    fine = await look()
    machine.sound.hears = (amp[1], amp[0], amp[2])
    swapped = await look()
    machine.sound.hears = None
    machine.sound.whine = True
    beeping = await look()
    machine.sound.whine = False
    machine.bridged.append((amp[0], amp[2]))
    touching = await look()
    machine.bridged.clear()
    machine.sound.tone = 0                  # a microphone that isn't wired up either
    deaf = await look()
    b.finish(loose=loose, fine=fine, swapped=swapped, beeping=beeping, touching=touching, deaf=deaf, volume=r.volume, screen_errors=machine.screen.errors)
LIMITS['find_parts'] = 180


async def switch_on(b):
    """Sound that was left out when the program was made, switched on from the portal: it restarts with it."""
    r = await up(b)
    if r.audio:
        b.finish(audio=r.hello['capabilities']['audio'], servos=r.hello['capabilities']['servos'], trouble=r.trouble)
        return
    said = await b.done(b.command(type='parts', touch='pad'), 20)      # (the presence sensor is on that pin)
    b.check(said['ok'] is False and 'pin 1 is already used by the presence sensor' in said['error'], 'it should have refused: %s' % said)
    b.command(type='parts', audio=True)
    await b.asyncio.sleep(30)
    b.check(False, 'it did not restart')


async def screen_id(b):
    """A screen that says which chip it has, asked before the robot starts to draw."""
    import gc9a01
    said = []
    for bits in ('00000000' '10011010' '00000001', '0' '00000000' '10011010' '00000001', '1' * 40, ''):
        queue = [int(x) for x in bits]
        machine.answering[15] = lambda: queue.pop(0) if queue else 0
        said.append(gc9a01.read_id(17, 15, 18, 3, 38))
    machine.answering.clear()
    b.finish(said=said)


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
    r.cfg['voice']['listenSeconds'] = 1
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


BTN = {'left': (43, 0), 'center': (44, 0), 'right': (0, 1)}     # pin, and how it rests


def buttons_before(b):
    machine.set_pin(0, 1)       # its pads are bridged for active low, so it rests high


buttons_quiet_before = buttons_before
conversation_before = buttons_before
wake_taps_before = buttons_before


async def press(b, name, *ms):
    """Touches a button: 80 ms on, 100 ms off, 80 ms on, ..."""
    n, rest = BTN[name]
    level = rest
    for t in ms:
        level = 1 - level
        machine.set_pin(n, level)
        await b.asyncio.sleep_ms(t)
    machine.set_pin(n, rest)


async def buttons(b):
    """The three touch buttons: every kind of press is told apart, and does what the settings say."""
    r = await up(b)
    b.check([x.name for x in r.buttons] == ['left', 'center', 'right'], 'not all three buttons started: %s' % r.trouble)
    cfg = b.ctl()['config']
    cfg['version'] = 2
    ask = {'tap': 'ask', 'double': 'ask', 'triple': 'ask', 'hold': 'ask'}
    cfg['buttons'] = {'left': ask, 'center': {'tap': 'louder', 'hold': 'sleep'}, 'right': {'tap': 'talk', 'hold': 'mute'}, 'gap': 350, 'hold': 700}
    b.ctl(config=cfg)
    await b.wait(lambda: r.config_version == 2, 15, 'the settings')
    r.cfg['voice']['listenSeconds'] = 1

    def heard():
        return [e.get('detail') for e in b.ctl()['events'] if e['type'] == 'press']
    seen = []
    for name, ms in (('left', (80,)), ('left', (80, 100, 80)), ('left', (80, 100, 80, 100, 80)), ('left', (1000,)), ('left', (5,))):
        b.ctl(clear=True)
        await press(b, name, *ms)
        await b.asyncio.sleep(1.2)
        seen.append(heard())
    # How soon the server hears of it: a check-in goes out at once, not at the next two-second beat.
    b.ctl(clear=True)
    t0 = time.ticks_ms()
    await press(b, 'left', 1000)
    await b.wait(heard, 5, 'the press to arrive')
    soon = time.ticks_diff(time.ticks_ms(), t0) - 1000
    # Done by the robot itself.
    volume = r.volume
    await press(b, 'center', 80)
    await b.wait(lambda: r.volume == min(100, volume + 10), 5, 'it to get louder')
    await press(b, 'center', 900)
    await b.wait(lambda: r.mode == 'sleeping', 5, 'it to doze off')
    await press(b, 'center', 900)
    await b.wait(lambda: r.mode == 'idle', 5, 'it to wake up')
    await press(b, 'right', 900)
    await b.wait(lambda: r.muted, 5, 'it to be mute')
    b.check(not b.ctl()['converse'], 'holding the talking button should not make it listen as well')
    await press(b, 'right', 900)
    await b.wait(lambda: not r.muted, 5, 'its sound to come back')
    # Tap to talk: no waiting for a second tap, and no second recording afterwards.
    listen = r.listen
    at = []

    def noted(*a):
        at.append(time.ticks_ms())
        listen(*a)
    r.listen = noted
    await press(b, 'right', 80)
    t0 = time.ticks_ms()
    await b.wait(lambda: at, 5, 'it to listen')
    talk = time.ticks_diff(at[0], t0)
    await b.wait(lambda: b.ctl()['converse'] and r.mode == 'idle' and not r.asking, 20, 'the answer')
    await b.asyncio.sleep(1)
    talks = len(b.ctl()['converse'])
    # The same button again, a second into a long recording: "that's all".
    b.ctl(clear=True)
    r.cfg['voice']['listenSeconds'] = 6
    machine.later(1500, 0, 0)
    machine.later(1600, 0, 1)
    await press(b, 'right', 80)
    got = await b.wait(lambda: b.ctl()['converse'], 20, 'the second recording')
    await b.wait(lambda: r.mode == 'idle' and not r.asking and not r.busy, 20, 'the second answer')
    await b.asyncio.sleep(1)
    b.finish(seen=seen, soon=soon, talk=talk, talks=talks, short=got[0]['sound'], again=len(b.ctl()['converse']), trouble=r.trouble, screen_errors=machine.screen.errors)
LIMITS['buttons'] = 90


async def conversation(b):
    """A double tap: it listens at the first, and after each answer again by itself, until nobody says
    anything, a button is pressed, or the server says that was a goodbye. And one more turn after a
    question of its own, tapped once."""
    r = await up(b)
    r.cfg['buttons'] = {'left': {'tap': 'ask'}, 'center': {}, 'right': {'tap': 'talk', 'double': 'converse', 'hold': 'mute'}, 'gap': 350, 'hold': 700}
    r.cfg['voice']['listenSeconds'] = 1
    open_ = {'heard': 'x', 'say': 'Go on', 'expression': 'happy', 'audio': {'id': 'a1'}, 'open': True}
    quiet = {'heard': '', 'say': '', 'expression': 'neutral', 'audio': None}
    bye = {'heard': 'x', 'say': 'Bye', 'expression': 'happy', 'audio': {'id': 'a1'}, 'open': False}
    out = {}

    async def rests():
        await b.wait(lambda: b.ctl()['converse'], 20, 'the first question to arrive')
        await b.wait(lambda: r.mode == 'idle' and not r.asking and not r.busy and not r.talking, 30, 'it to rest')
        await b.asyncio.sleep(1.5)
        return [c['asked'] for c in b.ctl()['converse']]

    # Two taps, three answers, then silence.
    b.ctl(clear=True, replies=[open_, open_, open_, quiet])
    at = []
    exchange = r._exchange

    async def noted(*a):
        at.append(time.ticks_ms())
        return await exchange(*a)
    r._exchange = noted
    # (Its recording keeps the robot to itself, so the second tap comes from outside.)
    t0 = time.ticks_ms()
    machine.later(180, 0, 0)
    machine.later(260, 0, 1)
    await press(b, 'right', 80)
    await b.wait(lambda: at, 10, 'it to listen')
    out['first'] = time.ticks_diff(at[0], t0) if at else None
    out['double'] = await rests()
    out['pressed'] = [e.get('detail') for e in b.ctl()['events'] if e['type'] == 'press']
    # One tap: one question.
    b.ctl(clear=True, replies=[open_, open_])
    await press(b, 'right', 80)
    out['single'] = await rests()
    # One tap, and it asks something back: one more.
    asks = dict(open_)
    asks['again'] = 'answer'
    b.ctl(clear=True, replies=[asks, open_])
    await press(b, 'right', 80)
    out['asked'] = await rests()
    # "Let's talk" in one tap, and a goodbye.
    talk = dict(open_)
    talk['again'] = 'talk'
    b.ctl(clear=True, replies=[talk, open_, bye])
    await press(b, 'right', 80)
    out['lets_talk'] = await rests()
    # From the portal; and a tap in the second turn says "that's all" long before the longest it listens.
    r.cfg['voice']['listenSeconds'] = 8
    b.ctl(clear=True, heardEnoughAt=0, replies=[open_, quiet])
    r.listen(None, True)
    machine.later(1000, 43, 1)      # (a button pressed for this turn, too)
    machine.later(1080, 43, 0)
    t0 = time.ticks_ms()
    await b.asyncio.sleep(0.2)
    r.cfg['voice']['listenSeconds'] = 8
    out['any'] = await rests()
    out['any_ms'] = time.ticks_diff(time.ticks_ms(), t0)
    # Cut in on an answer with the button that talks: the conversation goes on with the new question.
    r.cfg['voice']['listenSeconds'] = 1
    b.ctl(clear=True, audio_seconds=6, replies=[open_, bye])
    s = machine.sound
    p0 = s.played
    r.listen(None, True)
    await b.wait(lambda: b.ctl()['converse'] or r.mode == 'speaking', 20, 'the first question')
    machine.later(900, 0, 0)
    machine.later(980, 0, 1)
    out['cut'] = await rests()
    out['cut_played'] = s.played - p0
    b.finish(screen_errors=machine.screen.errors, **out)
LIMITS['conversation'] = 150


async def wake_taps(b):
    """With the wake word on, the button that talks goes through that connection: a second tap makes
    it a conversation, a later one ends it; and it looks up when the server says it listens again."""
    r = await up(b)
    r.cfg['wake'] = {'enabled': True, 'port': b.ctl()['wakePort']}
    r.cfg['buttons'] = {'left': {'tap': 'ask'}, 'center': {}, 'right': {'tap': 'talk', 'double': 'converse', 'hold': 'mute'}, 'gap': 350, 'hold': 700}
    await b.wait(lambda: r.wake.connected, 20, 'the wake word connection')
    b.ctl(wakeHolds=True)
    await press(b, 'right', 80, 100, 80)
    await b.wait(lambda: r.mode == 'listening', 10, 'it to listen')
    await b.asyncio.sleep(1.5)
    await press(b, 'right', 80)
    await b.wait(lambda: r.mode == 'idle', 10, 'it to let the matter rest')
    told = b.ctl()['wake']['told']
    b.ctl(wakeHolds=False, wakeAgain=True, wakeCall=1)
    await b.wait(lambda: b.ctl()['wake']['ready'] >= 1, 20, 'the answer to a call')
    await b.wait(lambda: r.mode == 'listening', 10, 'it to listen on')
    b.finish(told=told)
LIMITS['wake_taps'] = 90


async def tones(b):
    """The little sounds around listening: go ahead, got it, never mind. Each at its moment, whole, and
    never into its own microphone."""
    r = await up(b)
    notes = b.ctl()['config']['tones']
    names = {json.dumps(v): k for k, v in notes.items()}
    r.cfg['voice']['listenSeconds'] = 3
    s = machine.sound
    heard = []
    real = r.audio.notes

    def noted(what, tick=None):
        b.check(0 not in s.busy, 'a tone while the microphone is open')
        p0 = s.played
        t0 = time.ticks_ms()
        real(what, tick)
        heard.append((names[json.dumps(what)], s.played - p0, time.ticks_diff(time.ticks_ms(), t0)))
    r.audio.notes = noted
    empty = {'heard': '', 'say': '', 'expression': 'neutral', 'audio': None}
    out = {}

    async def ask(**ctl):
        del heard[:]
        b.ctl(clear=True, **ctl)
        r.listen()
        got = await b.wait(lambda: b.ctl()['converse'], 20, 'the recording')
        await b.wait(lambda: r.mode == 'idle' and not r.asking and not r.busy, 20, 'it to rest')
        out['said'] = got[0].get('tones')
        return [h[0] for h in heard]
    out['spoke'] = await ask(heardEnoughAt=32000)
    out['whole'] = [h[1] for h in heard]
    out['took'] = [h[2] for h in heard]
    # Nobody spoke: no "102" (the server knows this robot has a tone for it), and an empty answer.
    out['nobody'] = await ask(heardEnoughAt=32000, loses102=True, replies=[empty])
    # Muted, or switched off: nothing, and the server is told that it won't sound.
    r.audio.volume = 0
    out['muted'] = await ask(heardEnoughAt=32000)
    out['muted_says'] = out['said']
    r.audio.volume = 70
    r.cfg['tones'] = {'start': [], 'heard': [], 'nothing': notes['nothing']}
    out['off'] = await ask(heardEnoughAt=32000)
    r.cfg['tones'] = notes
    # Through the wake word connection.
    r.cfg['wake'] = {'enabled': True, 'port': b.ctl()['wakePort'], 'chime': True}
    await b.wait(lambda: r.wake.connected, 20, 'the wake word connection')

    async def call(n, **ctl):
        del heard[:]
        ready = b.ctl()['wake']['ready']
        b.ctl(wakeCall=n, **ctl)
        await b.wait(lambda: b.ctl()['wake']['ready'] > ready, 20, 'the answer to a call')
        await b.asyncio.sleep(0.5)
        return [h[0] for h in heard]
    out['called'] = await call(1, wakeWord={'word': True})
    r.cfg['wake']['chime'] = False
    out['called_quietly'] = await call(2)
    out['no_words'] = await call(3, reply=empty)
    r.wake.inbox.append({'event': 'again', 'talk': True})
    del heard[:]
    await b.wait(lambda: r.mode == 'listening', 10, 'it to listen on')
    await b.asyncio.sleep(0.5)
    r.wake.inbox.append({'event': 'idle'})
    await b.wait(lambda: r.mode == 'idle', 10, 'it to stop')
    await b.asyncio.sleep(0.5)
    out['on_and_out'] = [h[0] for h in heard]
    # The same sound as the portal plays.
    import audio
    pcm = audio.render(notes['start'], 70)
    out['samples'] = len(pcm) // 2
    out['pcm'] = [(lambda v: v - 65536 if v > 32767 else v)(pcm[2 * i] | pcm[2 * i + 1] << 8) for i in range(0, len(pcm) // 2, 37)]
    b.finish(**out)
LIMITS['tones'] = 120


async def buttons_quiet(b):
    """While it speaks any button hushes it; without a server a question is dropped, not kept for later."""
    r = await up(b)
    r.cfg['buttons'] = {'left': {'tap': 'ask'}, 'center': {}, 'right': {'tap': 'talk'}, 'gap': 350, 'hold': 700}
    b.ctl(audio_seconds=6)
    p0 = machine.sound.played
    machine.later(1000, 43, 1)
    machine.later(1100, 43, 0)
    d = await b.done(b.command(type='say', text='a long sentence', audio={'id': 'a1'}), 20)
    spoke = machine.sound.played - p0
    await b.asyncio.sleep(1)
    hushed = [e.get('detail') for e in b.ctl()['events'] if e['type'] == 'press']
    b.ctl(mode='error', clear=True)
    await press(b, 'left', 80)          # it doesn't know yet that the server is gone
    await b.wait(lambda: r.missed >= 2, 30, 'it to miss the server')
    left = [e for e in r.events if e['type'] == 'press']
    await press(b, 'left', 80)          # and now it does
    await b.wait(lambda: r.face.expression == 'confused', 5, 'a puzzled face')
    b.ctl(mode='ok')
    await b.wait(lambda: r.missed == 0, 30, 'the server to be back')
    await b.asyncio.sleep(1)
    b.finish(ok=d['ok'], spoke=spoke, hushed=hushed, left=left, late=[e.get('detail') for e in b.ctl()['events'] if e['type'] == 'press'])
LIMITS['buttons_quiet'] = 90


async def buttons_wrong(b):
    """A button on a pin that can't work is left out with a reason; the others and the talk button still work."""
    r = await up(b)
    b.finish(fitted=[x.name for x in r.buttons], trouble=r.trouble)


buttons_test_before = buttons_before


async def buttons_test(b):
    """The portal's "Test its parts" for the buttons: says which were felt, and which rests the wrong way."""
    await up(b)

    async def note(*presses):
        b.ctl(clear=True)
        for ms, name in presses:
            n, rest = BTN[name]
            machine.later(ms, n, 1 - rest)
            machine.later(ms + 100, n, rest)
        await b.done(b.command(type='selftest', part='buttons'), 30)
        got = await b.wait(lambda: [e['detail'] for e in b.ctl()['events'] if e['type'] == 'log' and e['detail'].startswith('Self-test')], 10, 'the note')
        b.check(not [e for e in b.ctl()['events'] if e['type'] == 'press'], 'a touch for the test also did what the button does')
        return got[0]
    # (The test starts when the command arrives, up to two seconds from now, and listens for ten.)
    every = await note((3500, 'left'), (4000, 'center'), (4500, 'right'))
    some = await note((3500, 'left'))
    machine.set_pin(44, 1)
    stuck = await note((3500, 'left'))
    b.finish(every=every, some=some, stuck=stuck)
LIMITS['buttons_test'] = 90


async def card(b):
    """Asked for its address: big letters in place of the eyes while it speaks and a while after, and
    then the eyes again. Without one, the eyes stay."""
    r = await up(b)
    seen = []
    speak = r.face.speak

    def spy(level):
        seen.append(r.face.mode)
        speak(level)
    r.face.speak = spy
    c = {'title': 'ADDRESS', 'lines': ['192.168.', '100.123'], 'seconds': 1}
    await r.say('My address is on my face.', None, 'happy', None, None, None, None, None, c)
    b.check(seen and all(m == 'text' for m in seen), 'the card was not up while it spoke')
    b.check(r.mode == 'idle' and r.face.mode == 'text', 'the card went away with the last word')
    # Turning the volume knob shows its ring over the card; the card comes back after it.
    r.face.show_volume(40, False, 100)
    await b.wait(lambda: not r.face.overlay_until, 5, 'the volume ring to go')
    b.check(r.face.mode == 'text' and r.face.card is c, 'the card was lost under the volume ring')
    await b.wait(lambda: r.face.mode == 'eyes', 10, 'the eyes to come back')
    # And by itself, as a command.
    await r.run({'id': 1, 'type': 'text', 'text': '0.17.0', 'seconds': 1, 'card': {'title': 'VERSION', 'lines': ['0.17.0'], 'seconds': 1}})
    b.check(r.face.card and r.face.card['title'] == 'VERSION', 'a card sent by itself was not shown')
    await b.wait(lambda: r.face.mode == 'eyes', 10, 'the eyes to come back again')
    del seen[:]
    await r.say('Just talking.', None, 'happy')
    b.check(seen and all(m == 'eyes' for m in seen), 'text on the face in ordinary talk')
    # In a conversation it listens on at once, with the card still up for its time; then it looks up.
    r.cfg['voice']['listenSeconds'] = 3
    hears = []
    hear = r.face.hear

    def listened(level):
        hears.append(r.face.mode)
        hear(level)
    r.face.hear = listened
    told = {'heard': 'x', 'say': 'It is on my face', 'expression': 'happy', 'audio': {'id': 'a1'}, 'open': True, 'card': dict(c, seconds=2)}
    quiet = {'heard': '', 'say': '', 'expression': 'neutral', 'audio': None}
    b.ctl(clear=True, replies=[told, quiet])
    r.listen(None, True)
    await b.wait(lambda: len(b.ctl()['converse']) == 2 and r.mode == 'idle', 40, 'the conversation to end')
    second = hears[hears.index('text'):] if 'text' in hears else []
    b.check(second and second[-1] == 'eyes', 'the card did not stay up while it listened on, or stayed for good: %r' % (second[:3] + second[-3:]))
    b.finish()


async def sketch(b):
    """A die with the answer: it tumbles while it speaks, lies still, survives the volume ring without
    being thrown again, and makes way for the eyes. One it doesn't know leaves the words."""
    r = await up(b)
    c = {'title': 'DICE', 'lines': ['4'], 'seconds': 2, 'sketch': {'kind': 'dice', 'n': 4}}
    pictures = set()
    tick = r.face.tick

    def spy():
        tick()
        if r.face.sketch:
            pictures.add(r.face.sketch._shown)
    r.face.tick = spy
    await r.say('It rolls, and rolls, and it is a four. That is what I call a good throw, my friend.', None, 'happy', None, None, None, None, None, c)
    b.check(r.face.mode == 'text' and r.face.sketch, 'the drawing went away with the last word')
    await b.wait(lambda: 11 in pictures, 5, 'the die to lie still')
    rest = bytes(machine.screen.px)
    r.face.show_volume(40, False, 100)
    await b.wait(lambda: not r.face.overlay_until, 5, 'the volume ring to go')
    r.revert_at = time.ticks_add(time.ticks_ms(), 1000)
    await b.asyncio.sleep(0.4)
    same = bytes(machine.screen.px) == rest
    await b.wait(lambda: r.face.mode == 'eyes' and r.face.sketch is None, 10, 'the eyes to come back')
    # By itself, as a command, and one from a newer server that it can't draw.
    await r.run({'id': 1, 'type': 'text', 'text': '12', 'seconds': 1, 'card': {'title': '', 'lines': ['12'], 'seconds': 1, 'sketch': {'kind': 'days', 'n': 12, 'label': 'FRIDAY'}}})
    own = bool(r.face.sketch)
    await r.run({'id': 2, 'type': 'text', 'text': '12', 'seconds': 1, 'card': {'title': '', 'lines': ['12'], 'seconds': 1, 'sketch': {'kind': 'unicorn', 'n': 12}}})
    words = r.face.mode == 'text' and r.face.sketch is None and machine.screen.lit() > 100
    await b.wait(lambda: r.face.mode == 'eyes', 10, 'the eyes to come back again')
    b.finish(pictures=len(pictures), same=same, own=own, words=words, screen_errors=machine.screen.errors)


async def mic_check(b):
    """The portal's Mic & speaker page: a few seconds of what the microphone hears, at the loudness set in the portal."""
    r = await up(b)
    machine.Sound.tone = 400
    first = await b.done(b.command(type='mic_check', seconds=2), 15)
    b.check(first['ok'], 'the robot said it could not: %s' % first.get('error'))
    config = b.ctl()['config']
    config['voice']['micShift'] = 13
    config['version'] = 'louder'
    b.ctl(config=config)
    await b.wait(lambda: r.audio.mic_shift == 13, 10, 'the new loudness')
    await b.done(b.command(type='mic_check', seconds=2), 15)
    config['voice']['micShift'] = 0         # nothing set in the portal: as config.py says
    config['version'] = 'as it was'
    b.ctl(config=config)
    await b.wait(lambda: r.audio.mic_shift == 14, 10, 'the loudness of config.py')
    b.check(r.mode == 'idle' and not r.busy, 'it did not come to rest: %s' % r.mode)
    b.finish(mics=b.ctl()['mics'])
