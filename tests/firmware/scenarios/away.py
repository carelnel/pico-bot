# Away from home: the robot is on a Wi-Fi that is not its own, where the address its server has at
# home may belong to anybody. What it must never do there is tell that address who it is.
import json

import network
from basics import up

LIMITS = {}
SECRET = '5ec7e75ec7e75ec7e75ec7e75ec7e75ec7e75ec7e75ec7e7'
HOME = ('secret', -55)
OFFICE = ('guest1234', -60)


def _board(b, link):
    """A robot that was paired at home, told about the other ways in, and taught the office Wi-Fi."""
    config = b.ctl()['config']
    config['link'] = link
    b.ctl(config=config)            # (its server goes on saying the same)
    with open('robot.json', 'w') as f:
        json.dump({'secret': SECRET, 'paired': True, 'homeNets': ['home'], 'link': link,
                   'networks': [{'ssid': 'office', 'password': OFFICE[0]}]}, f)


def _secret():
    with open('robot.json') as f:
        return json.load(f).get('secret')


def stranger_before(b):
    # Encryption at home is on, there is no away address, and it is switched on at the office.
    # Something there has home's address, and would say "I don't know you" to a check-in.
    _board(b, {'away': '', 'door': 1, 'tls': True, 'cert': 'AAAA', 'ca': '', 'wake': True})
    network.air.aps = {'office': OFFICE}
    b.ctl(secret=SECRET, proves=False, unknown=True)


async def stranger(b):
    """Switched on where home's address is somebody else's machine, with no away address to use."""
    await b.wait(lambda: '/api/device/hello' in b.ctl()['unauthorised'], 30, 'the robot to ask the address who it is')
    await b.asyncio.sleep(12)
    c = b.ctl()
    b.check(not c['told'], 'it told a stranger its secret: %s' % c['told'])
    b.check(_secret() == SECRET, 'it threw its pairing away on a stranger\'s word')
    b.check(b.robot.server.silent, 'it does not know it is keeping quiet')
    b.finish(asked=c['unauthorised'].count('/api/device/hello'))
LIMITS['stranger'] = 70


def roams_before(b):
    _board(b, {'away': 'https://127.0.0.1:9', 'door': 8098, 'tls': False, 'cert': '', 'ca': '', 'wake': True})
    network.air.aps = {'home': HOME, 'office': OFFICE}
    b.ctl(secret=SECRET, proves=True)


async def roams(b):
    """Running at home, then the Wi-Fi changes under it (carried out on a battery, or home's Wi-Fi
    drops and the phone's hotspot is in range) and home's address is a stranger's. Then back."""
    r = await up(b, 3)
    b.check(r.server.route == 'home' and not r.server.silent, 'at home it should use the home connection')
    b.ctl(proves=False)
    network.air.aps = {'office': OFFICE}
    await b.asyncio.sleep_ms(300)
    b.ctl(unknown=True, clear=True)
    await b.wait(lambda: r._ssid() == 'office', 50, 'the robot to join the office Wi-Fi')
    await b.wait(lambda: '/api/device/hello' in b.ctl()['unauthorised'], 30, 'the robot to ask the address who it is')
    await b.asyncio.sleep(8)
    c = b.ctl()
    b.check(not c['told'], 'it told a stranger its secret: %s' % c['told'])
    b.check(_secret() == SECRET, 'it threw its pairing away on a stranger\'s word')
    # Home again.
    # Nothing answers while the Wi-Fi changes, for longer than a question to the address may take (3 s).
    # Otherwise the server could prove itself in answer to one asked on 'office', and the robot would
    # rightly take that for a home network.
    b.ctl(mode='refuse')
    network.air.aps = {'home': HOME}
    await b.asyncio.sleep(4)
    b.ctl(mode='ok', proves=True, unknown=False, clear=True)
    await b.wait(lambda: b.ctl()['heartbeats'] >= 2 and r.server.route == 'home', 80, 'check-ins once it is home again')
    with open('robot.json') as f:
        nets = json.load(f).get('homeNets')
    b.check(nets == ['home'], 'the office Wi-Fi came to count as home: %s' % nets)
    b.finish(route=r.server.route)
LIMITS['roams'] = 200


def moved_before(b):
    # A new router: a Wi-Fi name the robot has never seen its server on, and the server has a new
    # address there. (config.py still holds the old one, where nothing answers.)
    _board(b, {'away': 'https://127.0.0.1:9', 'door': 8098, 'tls': False, 'cert': '', 'ca': '', 'wake': True})
    network.air.aps = {'office': OFFICE}
    b.ctl(secret=SECRET, proves=True)


def moved_loaded(b, picobot):
    import os
    import net
    net.BROADCAST = '127.0.0.1'
    net.DISCOVERY_PORT = int(os.getenv('BENCH_UDP'))


async def moved(b):
    """The server is found by asking the network, on a Wi-Fi that is new to the robot, because it proves itself."""
    r = await up(b, 2)
    with open('robot.json') as f:
        state = json.load(f)
    b.finish(saved=state.get('server'), nets=state.get('homeNets'), route=r.server.route, told=b.ctl()['told'])
LIMITS['moved'] = 90
