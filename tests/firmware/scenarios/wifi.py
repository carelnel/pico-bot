# Which Wi-Fi it is on: the strongest at power-on, one picked in the portal, what happens when that
# one doesn't work out, and what it tells the portal about the networks around it.
import json

import network
from basics import up

LIMITS = {}

deaf = set()        # networks from which the server can't be reached


def _hear(picobot):
    """The server doesn't answer on some networks (a guest network, another VLAN)."""
    request = picobot.net.Server.request

    async def filtered(self, *a, **k):
        if network.WLAN().ssid in deaf or not network.WLAN().isconnected():
            raise OSError('no way to the server from here')
        return await request(self, *a, **k)
    picobot.net.Server.request = filtered


def kept():
    return json.load(open('robot.json'))


def now(r):
    return {'ssid': r._ssid(), 'rssi': network.WLAN().status('rssi'), 'pick': kept().get('pick'), 'noServer': kept().get('noServer'),
            'known': [n['ssid'] for n in kept().get('networks', [])]}


async def start(b):
    r = await up(b)
    b.finish(calls=network.air.calls, **now(r))


async def look(b):
    """The portal asks for the networks around, for a while: it hears about them again and again."""
    r = await up(b)
    network.air.scan_ms = 1500                      # a real scan takes long: the face must not wait for it
    frames = r.face.frame
    await b.done(b.command(type='wifi_scan', seconds=8))

    def lists():
        return [x['nets'] for x in b.ctl()['reports'] if x['kind'] == 'networks']
    await b.wait(lists, 10, 'the first list')
    first = r.face.frame - frames
    lag = r.lag
    network.air.aps['cafe'] = ('latte', -35)
    await b.wait(lambda: len(lists()) >= 2, 12, 'a second list')
    await b.wait(lambda: not r.looking, 12, 'it to stop looking')
    b.finish(lists=lists(), frames=first, lag=lag, on=r._ssid(), mode=r.mode)


async def join(b):
    """The portal picks networks, one after the other: BENCH_JOIN = [{ssid, password?}, ...]."""
    import os
    await up(b)
    r = b.robot
    deaf.update(json.loads(os.getenv('BENCH_DEAF') or '[]'))
    out = []
    for want in json.loads(os.getenv('BENCH_JOIN')):
        d = await b.done(b.command(type='wifi_join', **want), 50)
        b.ctl(clear=True)
        await b.wait(lambda: b.ctl()['heartbeats'] >= 2, 20, 'check-ins afterwards')
        out.append(dict(now(r), done=d['ok'], error=d.get('error'), told=b.ctl()['last'].get('pick')))
    await b.done(b.command(type='wifi_auto'))
    await b.wait(lambda: b.ctl()['last'].get('pick') == '', 10, 'the pick to be forgotten')
    await b.wait(lambda: r.face.expression == 'neutral', 10, 'its usual face')
    b.finish(steps=out, mode=r.mode)
LIMITS['join'] = 150


def join_loaded(b, picobot):
    _hear(picobot)


async def deaf_start(b):
    """The strongest network it knows has no way to the server: it finds the one that has."""
    r = await up(b)
    await b.wait(lambda: kept().get('noServer'), 10, 'it to remember where the server is out of reach')
    notes = await b.wait(lambda: [e['detail'] for e in b.ctl()['events'] if e['type'] == 'log'], 10, 'a note about it')
    b.finish(notes=notes, offline=r.offline, **now(r))
LIMITS['deaf_start'] = 100


def deaf_start_loaded(b, picobot):
    deaf.add('strong')
    _hear(picobot)


async def server_off(b):
    """The server is off altogether: looking for it on the other networks changes nothing for good."""
    b.ctl(mode='refuse')
    await b.wait(lambda: b.robot and b.robot.offline, 80, 'it to carry on alone')
    r = b.robot
    b.ctl(mode='ok')
    await up(b)
    b.finish(calls=[c for c in network.air.calls if c[0] == 'connect'], **now(r))
LIMITS['server_off'] = 120
