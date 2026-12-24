# Demo mode: the show the robot plays by itself, and how it behaves in front of people when the
# connection lets it down.
import json
import time

import machine
import network
from basics import up

LIMITS = {}     # seconds a scenario may take, where the usual minute is not enough


def _score(r):
    return (r.cfg.get('demo') or {}).get('score')


async def every_step(b):
    """Every step of every act of the show as the portal writes it: none of them trips the robot up."""
    r = await up(b)
    score = _score(r)
    b.check(score and len(score) >= 5, 'the show did not arrive with the settings')
    import show
    steps = waits = 0
    for act in score:
        for s in act['s']:
            waits += show.step(r, s)
            steps += 1
            for _ in range(3):
                r.tick()
    r.idle()
    for _ in range(5):
        r.tick()
    b.finish(acts=[a['k'] for a in score], steps=steps, seconds=waits // 1000, screen_errors=machine.screen.errors, lit=machine.screen.lit(), mode=r.face.mode)


async def one_act(b):
    """The portal starts one act: the robot plays it to the end by itself, then is its usual self again."""
    r = await up(b)
    s = machine.sound
    played = s.played
    frames = r.face.frame
    began = time.ticks_ms()
    d = await b.done(b.command(type='show', act='hello', score=[a for a in _score(r) if a['k'] == 'hello']))
    b.check(d['ok'], 'the show was refused: %s' % d.get('error'))
    await b.wait(lambda: r.mode == 'show', 5, 'the show to start')
    refused = await b.done(b.command(type='expression', name='sad', ambient=True))     # a fidget must not barge in
    await b.wait(lambda: r.show is None, 30, 'the show to end')
    took = time.ticks_diff(time.ticks_ms(), began)
    await b.wait(lambda: [e for e in b.ctl()['events'] if e['type'] == 'show_end'], 10, 'word of the show ending')
    events = [e['type'] for e in b.ctl()['events'] if e['type'].startswith('show')]
    b.finish(mode=r.mode, face=r.face.expression, took=took, events=events, frames=r.face.frame - frames, tune=s.played - played,
             fidget_ok=refused['ok'], screen_errors=machine.screen.errors, loaded='show' in __import__('sys').modules)


async def stops(b):
    """A press on the talk button stops the show at once; so does the portal's Stop."""
    r = await up(b)
    await b.done(b.command(type='show', score=_score(r)))
    await b.wait(lambda: r.mode == 'show', 5, 'the show to start')
    await b.asyncio.sleep(1.2)
    machine.set_pin(0, 0)
    await b.asyncio.sleep_ms(200)
    machine.set_pin(0, 1)
    await b.wait(lambda: r.show is None, 3, 'the button to stop the show')
    by_button = r.mode
    listened = [e for e in r.events if e['type'] == 'button']
    await b.asyncio.sleep(1)
    await b.done(b.command(type='show', score=_score(r)))
    await b.wait(lambda: r.mode == 'show', 5, 'the show to start again')
    await b.done(b.command(type='show_stop'))
    await b.wait(lambda: r.show is None, 3, 'the portal to stop the show')
    # Something to say comes first: the show makes way.
    await b.done(b.command(type='show', score=_score(r)))
    await b.wait(lambda: r.mode == 'show', 5, 'the show to start a third time')
    said = await b.done(b.command(type='say', text='hello', audio={'id': 'a1'}), 20)
    b.finish(by_button=by_button, listened=len(listened), mode=r.mode, said=said['ok'], show=r.show is None)


async def odd_scores(b):
    """A show that makes no sense (from a newer or a broken server) is refused or skipped through, never a crash."""
    r = await up(b)
    odd = [
        None, 'a show', [], [None, 7, 'x'], [{'k': 'x'}], [{'k': 'x', 's': 'steps'}],
        [{'k': 'x', 's': [['zz', 1], ['f'], ['f', 7], ['c', None], ['m', 'nothex', 'fast'], ['g', 'moonwalk'], ['t'], ['n'], ['k', 'no-such-face'], ['b', 440], ['b', 'la', 'la'], ['l', 'left'], ['w', 'long'], [], ['w', 300]]}],
        [{'k': 'x', 'n': 'clock', 's': [['k', ''], ['w', 200]]}],
    ]
    results = []
    for score in odd:
        d = await b.done(b.command(type='show', score=score))
        results.append(d['ok'])
        if score is None:
            # No show in the command: it plays the one that came with its settings. Not all of it, here.
            await b.wait(lambda: r.mode == 'show', 5, 'its own show to start')
            r.stop_show()
        await b.wait(lambda: r.show is None, 10, 'an odd show to be over')
    good = await b.done(b.command(type='expression', name='happy', seconds=1))
    beats = b.ctl()['heartbeats']
    await b.wait(lambda: b.ctl()['heartbeats'] >= beats + 2, 15, 'check-ins after the odd shows')
    b.finish(results=results, still_fine=good['ok'], mode=r.mode, screen_errors=machine.screen.errors)


async def hotspot_drops(b):
    """In a demo the hotspot goes away: no Wi-Fi warning on its chest, it fidgets by itself, the
    talk button starts the show with nobody to ask, and it is back in touch when the hotspot is."""
    r = await up(b, 3)
    b.check(r.in_demo(), 'demo mode did not arrive with the settings')
    aps = network.air.aps
    network.air.aps = {}
    network.WLAN().drop()
    b.ctl(mode='refuse')
    chests = set()
    faces = set()
    frames = r.face.frame

    async def watch(seconds):
        for _ in range(int(seconds * 10)):
            chests.add(r.chest.key)
            faces.add(r.face.mode if r.face.mode != 'eyes' else r.face.expression)
            await b.asyncio.sleep_ms(100)
    await watch(22)
    b.check(r.missed >= 2, 'it did not notice the server was gone')
    fidgets = len(faces)
    # With no server to hear a question, the talk button plays the show instead.
    machine.set_pin(0, 0)
    await b.asyncio.sleep_ms(200)
    machine.set_pin(0, 1)
    await b.wait(lambda: r.mode == 'show', 5, 'the show to start from the button')
    await watch(4)
    machine.set_pin(0, 0)
    await b.asyncio.sleep_ms(200)
    machine.set_pin(0, 1)
    await b.wait(lambda: r.show is None, 3, 'the button to stop the show')
    b.check(r.face.frame > frames + 150, 'the eyes stopped while the hotspot was away')
    network.air.aps = aps
    b.ctl(mode='ok', clear=True)
    await b.wait(lambda: b.ctl()['heartbeats'] >= 2, 60, 'check-ins after the hotspot came back')
    b.finish(chests=sorted(chests), fidgets=fidgets, texts=[f for f in faces if f in ('text',)], screen_errors=machine.screen.errors, missed=r.missed)
LIMITS['hotspot_drops'] = 120


async def cold_start(b):
    """Switched on at the demo before the hotspot is up: no "WI-FI ?" and no setup page on its face.
    It starts alone, plays the show from its button, and joins when the hotspot appears."""
    r = None

    def started():
        return b.robot if b.robot and getattr(b.robot, 'show', 0) is None and b.robot.mode == 'idle' and b.robot.offline else None
    r = await b.wait(started, 40, 'the robot to start by itself without any Wi-Fi')
    b.check(r.alone_start, 'it should have started alone')
    b.check(r.face.mode == 'eyes', 'its face shows %s instead of its eyes' % r.face.mode)
    await b.asyncio.sleep(1)
    machine.set_pin(0, 0)
    await b.asyncio.sleep_ms(200)
    machine.set_pin(0, 1)
    await b.wait(lambda: r.mode == 'show', 5, 'the show to start from the button, with no network at all')
    r.stop_show()
    await b.wait(lambda: r.show is None, 3, 'the show to stop')
    network.air.aps = {'home': ('secret', -55)}
    b.ctl(mode='ok', clear=True)
    await b.wait(lambda: b.ctl()['heartbeats'] >= 2, 70, 'check-ins once the hotspot is there')
    b.finish(offline=r.offline, face=r.face.mode, alone=r.alone_start)
LIMITS['cold_start'] = 130


async def curly(b):
    """A phone's hotspot is called "Sam’s iPhone" with a curly apostrophe; the name was typed with a straight one."""
    r = await up(b, 2)
    b.finish(ssid=r._ssid())

