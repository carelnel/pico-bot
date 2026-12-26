# A picture, or the song that is playing, on the face instead of the eyes.
import os
import time

import machine


async def up(b):
    await b.wait(lambda: b.ctl()['heartbeats'] >= 3, 30, 'the robot to check in')
    await b.wait(lambda: b.robot.mode == 'idle' and b.robot.face.mode == 'eyes', 20, 'its eyes')
    return b.robot


def pictures():
    return [n for n in os.listdir() if n.startswith('pic-')]


async def picture(b):
    """The picture arrives once, fills the screen dot for dot, gives way to words and comes back, and the portal takes it away."""
    r = await up(b)
    pid = 'abc123abc123'
    d = await b.done(b.command(type='picture', on=True, picture=pid))
    b.check(d['ok'], 'the picture was refused: %s' % d.get('error'))
    await b.wait(lambda: r.face.mode == 'picture' and r.picture.y >= 240, 10, 'the picture on the screen')
    with open('pic-%s.raw' % pid, 'rb') as f:
        same = f.read() == bytes(machine.screen.px)
    b.check(same, 'the screen shows something else than the picture')
    await b.wait(lambda: b.ctl()['last'].get('expression') == 'picture', 10, 'the portal to hear about it')
    state = b.ctl()['last']
    # Something to say comes first; then it is back by itself.
    await b.done(b.command(type='say', text='hello', audio={'id': 'a1'}), 20)
    await b.wait(lambda: r.face.mode == 'picture' and r.picture.y >= 240, 20, 'the picture to come back')
    # Asked for again: not fetched again.
    await b.done(b.command(type='picture', on=True, picture=pid, seconds=1))
    await b.wait(lambda: r.face.mode == 'eyes' and r.picture is None, 10, 'the picture to go after its time')
    fetched = [f for f in b.ctl()['fetched'] if f == pid]
    # Another one takes its place on the flash.
    await b.done(b.command(type='picture', on=True, picture='def456def456'))
    left = pictures()
    await b.wait(lambda: r.face.mode == 'picture', 10, 'the second picture')
    await b.done(b.command(type='picture', on=False))
    await b.wait(lambda: r.face.mode == 'eyes', 10, 'the eyes to come back')
    # One the server doesn't have is refused, and nothing half is left behind.
    bad = await b.done(b.command(type='picture', on=True, picture='000000000000'))
    b.finish(state=state, fetched=len(fetched), left=left, refused=not bad['ok'], after=pictures(), mode=r.face.mode, screen_errors=machine.screen.errors)


async def playing(b):
    """The song is on its face with the ring going round, for a moment or for as long as it plays."""
    r = await up(b)
    song = {'title': ['SULTANS OF SWING'], 'artist': ['DIRE STRAITS'], 'duration': 6}
    d = await b.done(b.command(type='playing', on=True, at=2, **song))
    b.check(d['ok'], 'the song was refused: %s' % d.get('error'))
    await b.wait(lambda: r.face.mode == 'playing', 10, 'the song on its face')
    lit = machine.screen.lit()
    first = r.playing.at(time.ticks_ms())
    await b.asyncio.sleep(2.2)
    later = r.playing.at(time.ticks_ms())
    # Taken away when the music stops.
    await b.done(b.command(type='playing', on=False, ambient=True))
    await b.wait(lambda: r.face.mode == 'eyes' and r.playing is None, 10, 'the eyes to come back')
    # For a moment.
    await b.done(b.command(type='playing', on=True, at=0, seconds=1, **song))
    await b.wait(lambda: r.face.mode == 'playing', 10, 'the song again')
    await b.wait(lambda: r.face.mode == 'eyes', 10, 'the moment to be over')
    # A picture goes before the song; another face sent from the portal ends both.
    await b.done(b.command(type='playing', on=True, at=0, **song))
    await b.done(b.command(type='picture', on=True, picture='abc123abc123'))
    await b.wait(lambda: r.face.mode == 'picture', 10, 'the picture over the song')
    await b.done(b.command(type='expression', name='happy'))
    await b.asyncio.sleep(0.5)
    b.finish(lit=lit, first=first, later=later, gone=r.picture is None and r.playing is None, mode=r.face.mode, screen_errors=machine.screen.errors, notes=[e['detail'] for e in b.ctl()['events'] if e['type'] == 'log'])


async def cut(b):
    """A picture that stops arriving halfway is refused, leaves nothing behind, and the eyes carry on."""
    r = await up(b)
    b.ctl(pictureCut=50000)
    d = await b.done(b.command(type='picture', on=True, picture='abc123abc123'), 40)
    b.finish(refused=not d['ok'], why=d.get('error'), left=pictures(), mode=r.face.mode)


async def ticker(b):
    """A timer ticks on its face by itself, gives way to words and comes back, counting covers it for
    a moment, a tap takes it off, and one that is told to go goes. Its eyes never pop up in between two."""
    r = await up(b)
    d = await b.done(b.command(type='ticker', on=True, ambient=True, kind='timer', label='PASTA', total=600, at=133000))
    b.check(d['ok'], 'the timer was refused: %s' % d.get('error'))
    await b.wait(lambda: r.face.mode == 'ticker', 10, 'the timer on its face')
    lit = machine.screen.lit()
    first = r.ticker.at(time.ticks_ms())
    before = bytes(machine.screen.px)
    await b.asyncio.sleep(2.2)
    ticked = bytes(machine.screen.px) != before
    ran = r.ticker.at(time.ticks_ms()) - first
    await b.wait(lambda: b.ctl()['last'].get('expression') == 'ticker', 10, 'the portal to hear about it')
    # A fidget doesn't take its face, words do, and then it is back.
    await b.done(b.command(type='expression', name='wink', seconds=3, ambient=True))
    stayed = r.face.mode == 'ticker'
    await b.done(b.command(type='say', text='hello', audio={'id': 'a1'}), 20)
    await b.wait(lambda: r.face.mode == 'ticker', 20, 'the timer to come back')
    # Counting to two covers it, and gives it back without the eyes in between.
    await b.done(b.command(type='ticker', on=True, kind='count', label='', total=2, **{'from': 1}))
    await b.wait(lambda: r.ticker.passing, 10, 'the counting')
    faces = set()

    def back():
        faces.add(r.face.mode)
        return not r.ticker.passing
    await b.wait(back, 10, 'the timer after the counting')
    label = r.ticker.card['label']
    # Being spoken to ends breathing along; the timer stays.
    await b.done(b.command(type='ticker', on=True, kind='breathe', label='', total=56))
    r.mode = 'listening'
    await b.wait(lambda: not r.ticker.passing, 10, 'the breathing to stop')
    r.idle()
    await b.wait(lambda: r.face.mode == 'ticker', 10, 'the timer again')
    # Covered and stopped by the server meanwhile: it isn't back afterwards.
    await b.done(b.command(type='ticker', on=True, kind='count', label='', total=2, **{'from': 1}))
    await b.done(b.command(type='ticker', on=False, ambient=True))
    await b.wait(lambda: r.face.mode == 'eyes' and r.ticker is None, 10, 'the eyes')
    # A picture for a moment goes over a stopwatch.
    await b.done(b.command(type='ticker', on=True, ambient=True, kind='stopwatch', label='', total=0, at=0))
    await b.done(b.command(type='picture', on=True, picture='abc123abc123', seconds=1))
    await b.wait(lambda: r.face.mode == 'picture', 10, 'the picture')
    await b.wait(lambda: r.face.mode == 'ticker', 10, 'the stopwatch after the picture')
    # Asleep it runs on, and is there when it wakes.
    await b.done(b.command(type='sleep'))
    slept = r.face.mode
    r.poke()
    await b.wait(lambda: r.face.mode == 'ticker', 10, 'the stopwatch after the nap')
    # On hold the digits stand still.
    await b.done(b.command(type='ticker', on=True, ambient=True, kind='focus', label='FOCUS', total=1500, at=480000, paused=True))
    await b.asyncio.sleep(1.3)
    held = r.ticker.at(time.ticks_ms())
    r.drop_panels()
    await b.wait(lambda: r.face.mode == 'eyes', 10, 'the eyes at the end')
    b.finish(lit=lit, ticked=ticked, ran=ran, stayed=stayed, faces=sorted(faces), label=label, slept=slept, held=held, screen_errors=machine.screen.errors, notes=[e['detail'] for e in b.ctl()['events'] if e['type'] == 'log'])
