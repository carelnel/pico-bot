# Starting up when something is wrong: crashes, bad settings, bad pins, a weak power supply.
import machine
from basics import up

LIMITS = {}     # seconds a scenario may take, where the usual minute is not enough


async def healthy(b):
    """Runs, checks in, and reports what it had to say after whatever happened before."""
    import os
    r = await up(b, 3)
    await b.asyncio.sleep(0.5)
    notes = [e['detail'] for e in b.ctl()['events'] if e['type'] == 'log']
    pwm = [x for x in machine.log if x[0] == 'pwm' and x[2] > 0]
    b.finish(notes=notes, files=sorted(os.listdir()), trouble=r.trouble, presence=bool(r.presence), knob=bool(r.knob),
             arms_moved=len(pwm), chime=machine.sound.written, state=b.ctl()['last'])


async def dies(b):
    """The power dips as soon as it is up (the arms and the speaker starting on a weak supply)."""
    await b.wait(lambda: b.robot, 20, 'the robot to start')
    machine.panic()


async def freezes(b):
    """The drawing code hits an error on every frame."""
    r = await up(b)

    def broken():
        raise ValueError('a face that cannot be drawn')
    r.face.tick = broken
    await b.asyncio.sleep(30)
    b.fail('the robot kept running with its animation dead')


async def stumbles(b):
    """The drawing code hits an error twice, then is fine: the animation restarts, the robot stays up."""
    r = await up(b)
    real = r.face.tick
    count = [0]

    def flaky():
        count[0] += 1
        if count[0] in (3, 12):
            raise ValueError('a passing glitch')
        real()
    r.face.tick = flaky
    await b.asyncio.sleep(4)
    frames = r.face.frame
    await b.asyncio.sleep(1)
    b.check(r.face.frame > frames + 10, 'the animation did not come back')
    notes = await b.wait(lambda: [e['detail'] for e in b.ctl()['events'] if e['type'] == 'log'], 10, 'a note')
    import os
    b.finish(notes=notes, logged='error.log' in os.listdir())


async def in_rescue(b):
    """In rescue mode: it checks in, says so, and refuses ordinary commands. (No robot object here.)"""
    await b.wait(lambda: b.ctl()['last'] and b.ctl()['last'].get('mode') == 'rescue', 30, 'a check-in from rescue mode')
    d = await b.done(b.command(type='expression', name='happy'), 20)
    b.check(d['ok'] is False, 'rescue mode should refuse ordinary commands')
    b.finish(error=d.get('error'))


async def rescued(b):
    """In rescue mode: wait for the portal to send an update or a restart. (No robot object here.)"""
    await b.wait(lambda: b.ctl()['last'] and b.ctl()['last'].get('mode') == 'rescue', 30, 'a check-in from rescue mode')
    seen = b.ctl()
    refused = b.command(type='expression', name='happy')
    d = await b.done(refused, 20)
    b.check(d['ok'] is False, 'rescue mode should refuse ordinary commands')
    import os
    if os.getenv('BENCH_FILES'):
        b.command(type='update', files=[n.strip() for n in os.getenv('BENCH_FILES').split(',')], version='9.9.9')
    else:
        b.command(type='reboot')
    await b.asyncio.sleep(40)
    b.fail('rescue mode did not restart after the update')
LIMITS['rescued'] = 90
