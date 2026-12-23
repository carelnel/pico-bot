# The network misbehaving: the Wi-Fi drops, the server goes away, hangs, forgets the robot or moves.
import time

import machine
import network
from basics import up

LIMITS = {}     # seconds a scenario may take, where the usual minute is not enough


async def wifi_drop(b):
    """The router goes away for a while (a power cut, a reboot) and comes back."""
    r = await up(b, 3)
    aps = network.air.aps
    network.air.aps = {}
    b.ctl(mode='refuse')
    frames = r.face.frame
    await b.asyncio.sleep(6)
    b.check(r.face.frame > frames + 20, 'the eyes stopped while the Wi-Fi was away')
    network.air.aps = aps
    b.ctl(mode='ok', clear=True)
    await b.wait(lambda: b.ctl()['heartbeats'] >= 3, 40, 'check-ins after the Wi-Fi came back')
    notes = await b.wait(lambda: [e['detail'] for e in b.ctl()['events'] if e['type'] == 'log'], 10, 'a note about the Wi-Fi')
    b.finish(notes=notes, screen_errors=machine.screen.errors)


async def wifi_flaps(b):
    """Wi-Fi that drops again and again, each time for a moment."""
    r = await up(b, 3)
    wlan = network.WLAN()
    for _ in range(6):
        wlan.drop()
        b.ctl(mode='refuse')
        await b.asyncio.sleep(1.5)
        b.ctl(mode='ok')
        await b.asyncio.sleep(1)
    b.ctl(clear=True)
    await b.wait(lambda: b.ctl()['heartbeats'] >= 3, 30, 'check-ins after the flapping')
    b.finish(mode=r.mode)


async def server_away(b):
    """The server is switched off for a while: the robot carries on alone, then notices it is back."""
    r = await up(b, 3)
    b.ctl(mode='refuse')
    frames = r.face.frame
    machine.set_pin(1, 1)                   # meanwhile people come and go, a lot
    for i in range(120):
        r.event('touch')
    await b.wait(lambda: r.offline, 50, 'the robot to decide it is on its own')
    b.check(len(r.events) <= 41, 'things to tell the server pile up without end: %d' % len(r.events))
    b.check(r.face.frame > frames + 100, 'the eyes stopped while the server was away')
    b.ctl(mode='ok', clear=True)
    await b.wait(lambda: not r.offline and b.ctl()['heartbeats'] >= 2, 30, 'the robot to find the server again')
    notes = await b.wait(lambda: [e['detail'] for e in b.ctl()['events'] if e['type'] == 'log'], 10, 'a note about being back')
    b.finish(notes=notes)
LIMITS['server_away'] = 110


async def server_hangs(b):
    """The server takes the call and then says nothing (it is overloaded, or half way through a restart)."""
    r = await up(b, 3)
    b.ctl(mode='hang')
    r.lag = 0
    frames = r.face.frame
    start = time.ticks_ms()
    await b.asyncio.sleep(12)
    b.check(r.face.frame > frames + 150, 'the eyes froze while the server hung: %d frames in 12 s' % (r.face.frame - frames))
    lag = r.lag
    # A say whose sound can't be fetched: it must give up in seconds, not hold everything for half a minute.
    b.ctl(mode='ok')
    await up(b, 1)
    b.ctl(mode='hang')
    t0 = time.ticks_ms()
    try:
        await b.asyncio.wait_for(r.say('hello', {'id': 'a1'}), 60)
    except Exception as e:
        b.fail('saying something while the server hangs raised %r' % e)
    held = time.ticks_diff(time.ticks_ms(), t0)
    b.ctl(mode='ok', clear=True)
    await b.wait(lambda: b.ctl()['heartbeats'] >= 2, 30, 'check-ins after the hang')
    b.finish(lag=lag, held=held)
LIMITS['server_hangs'] = 110


async def pairing(b):
    """A robot nobody has paired yet shows its code and waits; once paired it starts checking in."""
    await b.wait(lambda: b.robot and b.robot.face.text_lines == ('PAIR', '4821'), 30, 'the pairing code on the face')
    b.check(b.ctl()['heartbeats'] == 0, 'it checked in before it was paired')
    b.ctl(paired=True)
    await b.wait(lambda: b.ctl()['heartbeats'] >= 2, 20, 'check-ins after pairing')
    b.finish(screen_errors=machine.screen.errors)


async def forgotten(b):
    """The server no longer knows this robot (it was removed in the portal): new pairing, on purpose."""
    await up(b)
    b.ctl(unknown=True)
    await b.asyncio.sleep(20)
    b.fail('it kept going although the server said it does not know this robot')


async def moved(b):
    """The server has a new address: the robot asks the network and finds it."""
    import net
    r = await up(b)
    net.BROADCAST = '127.0.0.1'
    net.DISCOVERY_PORT = int(__import__('os').getenv('BENCH_UDP'))
    good = r.server.url
    r.server.set_url('http://127.0.0.1:9')          # nothing listens there any more
    await b.wait(lambda: r.server.url == good, 60, 'the robot to find the server at its new address')
    b.ctl(clear=True)
    await b.wait(lambda: b.ctl()['heartbeats'] >= 2, 20, 'check-ins at the new address')
    b.finish(saved=net.load_state().get('server'))
LIMITS['moved'] = 100
