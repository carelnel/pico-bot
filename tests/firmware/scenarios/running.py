# How the robot itself runs: getting on the Wi-Fi at power-on, a connection that goes quiet in the
# middle of a sentence, the wake word connection dying without a word, a robot left on for weeks,
# parts that are not plugged in yet, and what a check-in costs.
import json
import socket
import time

import machine
import network
from basics import up

try:
    import asyncio
except ImportError:
    import uasyncio as asyncio

LIMITS = {}


async def quick_join(b):
    """At power-on the radio is asked to join before the little show, and is on by the time it is over."""
    r = await up(b)
    calls = list(network.air.calls)
    b.finish(calls=calls[:4], last=json.load(open('robot.json')).get('lastNet'), on=r.wlan.isconnected(),
             frames=r.face.frame, joined_ms=time.ticks_diff(network.WLAN().joined_ms, machine.started))


async def stalls(b):
    """The sound of a sentence stops arriving half way (weak Wi-Fi): the face keeps moving while it
    waits, it gives up after a few seconds, and it doesn't mouth the sentence all over again."""
    r = await up(b)
    b.ctl(audio_seconds=4, audioStall=32000)        # one second arrives, the rest never does
    frames = r.face.frame
    began = time.ticks_ms()
    last = [began]
    stood = [0]
    tick = r.tick

    def watched():
        # The longest the face stood still, seen from inside (nothing else gets a turn while it speaks).
        tick()
        now = time.ticks_ms()
        stood[0] = max(stood[0], time.ticks_diff(now, last[0]))
        last[0] = now
    r.tick = watched
    await r.say('this sentence is cut off half way', {'id': 'a1'})
    r.tick = tick
    held = time.ticks_diff(time.ticks_ms(), began)
    b.ctl(audioStall=0)
    await b.wait(lambda: any('cut short' in e['detail'] for e in b.ctl()['events'] if e['type'] == 'log'), 10, 'the note about the voice being cut short')
    # And one that never starts: the server takes the call for the sound and says nothing.
    r.interrupted = False
    b.ctl(mode='hang')
    frames = r.face.frame
    machine.later(2500, r_talk_pin(), 0)            # two and a half seconds in, someone presses "be quiet"
    began = time.ticks_ms()
    await r.say('never heard', {'id': 'a2'})
    r.tick = tick
    hush = time.ticks_diff(time.ticks_ms(), began)
    machine.set_pin(r_talk_pin(), 1)
    b.ctl(mode='ok')
    b.finish(held=held, stood=stood[0], hush=hush, hush_frames=r.face.frame - frames, interrupted=r.interrupted, mode=r.mode,
             speaker_left_on=list(machine.sound.busy))
LIMITS['stalls'] = 90


async def music_stalls(b):
    """A radio station that stops sending: the robot carries on (face, check-ins, a tap to stop) and lets the music go."""
    r = await up(b)
    b.ctl(audio_seconds=30, audioStall=64000)       # two seconds of music, then nothing
    await b.done(b.command(type='music', path='/api/device/music/x'))
    await b.wait(lambda: r.music, 5, 'the music to start')
    await b.asyncio.sleep(3)
    r.lag = 0
    beats = b.ctl()['heartbeats']
    frames = r.face.frame
    began = time.ticks_ms()
    await b.wait(lambda: not r.music, 15, 'it to give up on music that stopped arriving')
    gave_up = time.ticks_diff(time.ticks_ms(), began)
    b.finish(lag=r.lag, gave_up=gave_up, beats=b.ctl()['heartbeats'] - beats, frames=r.face.frame - frames, speaker_left_on=list(machine.sound.busy))


def r_talk_pin():
    import config
    return config.PINS.get('talk_button', 0)


def _small_buffers():
    # A PC lets megabytes pile up on a connection nobody reads; a robot's chip a few kilobytes.
    opened = asyncio.open_connection

    async def small(host, port, *a, **k):
        reader, writer = await opened(host, port, *a, **k)
        try:
            writer.s.setsockopt(1, 7, 4096)         # SOL_SOCKET, SO_SNDBUF
        except Exception as e:
            print('bench: could not shrink the buffer:', e)
        return reader, writer
    asyncio.open_connection = small


async def wake_word(b):
    """The wake word connection: sound flows, a call is answered out loud, and when the connection
    dies without a word the robot notices within seconds, so the talk button works again."""
    _small_buffers()
    r = await up(b)
    await b.wait(lambda: r.wake.connected, 20, 'the wake word connection')
    await b.wait(lambda: b.ctl()['wake']['bytes'] > 60000, 20, 'the microphone to reach the server')
    played = machine.sound.played
    b.ctl(wakeCall=1)
    await b.wait(lambda: machine.sound.played > played and b.ctl()['wake']['ready'] >= 1, 20, 'the answer to a call to be played')
    await b.wait(lambda: r.mode == 'idle', 10, 'it to be itself again after answering')
    # Now the connection dies: the server takes nothing more and says nothing, and nobody hangs up.
    b.ctl(wakeDead=True)
    began = time.ticks_ms()
    await b.wait(lambda: not r.wake.connected, 40, 'it to notice the dead wake word connection')
    noticed = time.ticks_diff(time.ticks_ms(), began)
    # The talk button, right now: it must not be handed to the dead connection.
    before = len(b.ctl()['converse'])
    r.cfg['voice']['recordSeconds'] = 1
    machine.set_pin(r_talk_pin(), 0)
    await b.asyncio.sleep(0.3)
    machine.set_pin(r_talk_pin(), 1)
    await b.wait(lambda: len(b.ctl()['converse']) > before, 20, 'the talk button to work after the connection died')
    await b.wait(lambda: r.mode == 'idle' and not r.busy, 20, 'the answer to be played')
    b.ctl(wakeDead=False)
    await b.wait(lambda: r.wake.connected, 30, 'the wake word connection to come back')
    sessions = b.ctl()['wake']['sessions']
    b.check(not r.fatal, 'a background job gave up: %r' % r.fatal)
    b.finish(noticed=noticed, sessions=sessions, lag=r.lag)
LIMITS['wake_word'] = 150


async def weeks(b):
    """The chip's millisecond clock starts again every 12 days, and a moment remembered for longer
    than half of that looks as if it were still to come. Nothing may wait for such a moment."""
    r = await up(b)
    now = time.ticks_ms()
    later = time.ticks_add(now, 3600000)       # "an hour from now" is what a week ago looks like
    out = {}
    # The knob was turned a week ago: new settings from the server must still set the volume.
    r.knob_at = later
    cfg = b.ctl()['config']
    cfg['version'] += 1
    cfg['voice']['volume'] = cfg['voice']['level'] = 33
    cfg['face']['sleepAfterMinutes'] = 1
    b.ctl(config=cfg)
    await b.wait(lambda: r.config_version == cfg['version'], 15, 'the new settings')
    out['volume'] = r.volume
    # Nobody has spoken to it for a week: it nods off as its settings say.
    r.last_active = later
    await b.wait(lambda: r.mode == 'sleeping', 5, 'it to fall asleep after a week of quiet')
    r.poke()
    # Nobody walked past for a week.
    r.presence.present = False
    r.presence.since = later
    out['away'] = r.presence.away_ms() > 3600000
    # It last moved an arm to a word a week ago: it still does.
    r.motion.steps = None
    r.motion.settling = None
    r.beat_at = later
    r.audio.level = 255
    r._talk_tick()
    out['beat'] = r.motion.busy()
    r.audio.level = 0
    r.idle()
    # The door at home was left alone for ten minutes, a week ago.
    r.server._door_off = time.ticks_add(now, -1000)
    r.server.link = {'tls': True, 'cert': 'AAAA', 'door': 1}
    try:
        await r.server.reach('home')
    except Exception as e:
        print('reach:', e)
    out['door_off'] = r.server._door_off
    # And it says how long it has really been on.
    r._up_ms += 20 * 86400000
    beats = b.ctl()['heartbeats']
    r.server.link = {}
    r.server.go('home')
    r.server.silent = False
    await b.wait(lambda: b.ctl()['heartbeats'] > beats + 1, 20, 'another check-in')
    out['uptime_days'] = b.ctl()['last']['uptime'] // 86400
    b.finish(**out)


async def bare(b):
    """A board with nothing plugged in yet but set up for everything: no touch chip on its wires,
    a microphone that hears nothing. It stays quick on its feet and says what is missing."""
    r = await up(b)
    machine.sound.tone = 0
    r.lag = 0
    frames = r.face.frame
    reads = machine.I2C.reads
    await b.asyncio.sleep(6)
    lag = r.lag
    per_s = (r.face.frame - frames) / 6
    asked = machine.I2C.reads - reads
    # The talk button still gets an answer (the server hears silence and says so).
    r.cfg['voice']['recordSeconds'] = 1
    machine.set_pin(r_talk_pin(), 0)
    await b.asyncio.sleep(0.3)
    machine.set_pin(r_talk_pin(), 1)
    got = await b.wait(lambda: b.ctl()['converse'], 20, 'the recording to reach the server')
    await b.wait(lambda: r.mode == 'idle' and not r.busy, 20, 'the answer to be played')
    notes = [e['detail'] for e in b.ctl()['events'] if e['type'] == 'log']
    b.finish(lag=lag, frames_a_second=per_s, asked=asked, notes=notes, peak=got[0]['peak'], trouble=r.trouble)


async def thrifty(b):
    """A check-in every two seconds, for weeks: it must not read its files or measure its storage every time."""
    r = await up(b)
    import diag
    import net
    counts = {'state': 0, 'storage': 0}
    load, storage = net.load_state, diag.storage

    def counted_load():
        counts['state'] += 1
        return load()

    def counted_storage():
        counts['storage'] += 1
        return storage()
    net.load_state = counted_load
    diag.storage = counted_storage
    beats = b.ctl()['heartbeats']
    await b.wait(lambda: b.ctl()['heartbeats'] >= beats + 20, 30, 'twenty check-ins')
    # A network added from the portal still shows up in the next check-in.
    await b.done(b.command(type='wifi', ssid='office', password='x'))
    await b.wait(lambda: 'office' in b.ctl()['last']['networks'], 10, 'the new network in a check-in')
    b.finish(state_reads=counts['state'], storage_reads=counts['storage'], networks=b.ctl()['last']['networks'])
