# Updating over Wi-Fi: a good one, downloads that go wrong, power lost in the middle.
import machine
from basics import up

LIMITS = {}     # seconds a scenario may take, where the usual minute is not enough


async def update(b):
    """Asks for an update. A good one ends in a restart (so this scenario never finishes by itself);
    a refused one is reported, and the robot must simply carry on."""
    import os
    r = await up(b)
    names = [n.strip() for n in os.getenv('BENCH_FILES').split(',')]
    cmd = b.command(type='update', files=names, version='9.9.9')
    d = await b.done(cmd, 60)
    # Only a failed update gets here: a good one restarted the board before the next line.
    left = [n for n in os.listdir() if n.endswith('.new') or n.endswith('.old') or n == 'update.json']
    frames = r.face.frame
    await b.asyncio.sleep(1)
    b.finish(error=d.get('error'), done_ok=d['ok'], left=left, alive=r.face.frame > frames, mode=r.mode)
LIMITS['update'] = 100


def interrupted_loaded(b, picobot):
    """The power goes during the swap, after a few files have changed places."""
    import ota

    class Os:
        count = 0

        def __getattr__(self, name):
            return getattr(__import__('os'), name)

        def rename(self, a, b_):
            if a.endswith('.py.new'):
                Os.count += 1
                if Os.count == 7:
                    machine.panic()
            return __import__('os').rename(a, b_)
    ota.os = Os()


interrupted = update


def full_loaded(b, picobot):
    """The flash fills up during the swap, after a few files have changed places."""
    import ota

    class Os:
        count = 0

        def __getattr__(self, name):
            return getattr(__import__('os'), name)

        def rename(self, a, b_):
            if a.endswith('.py.new'):
                Os.count += 1
                if Os.count == 7:
                    raise OSError(28)
            return __import__('os').rename(a, b_)
    ota.os = Os()


full = update
LIMITS['full'] = 100


async def after(b):
    """After an update (or a rollback): what version runs, and what was left lying around."""
    import os
    r = await up(b, 3)
    await b.asyncio.sleep(1)
    left = [n for n in os.listdir() if n.endswith('.new') or n.endswith('.old') or n == 'update.json']
    notes = [e['detail'] for e in b.ctl()['events'] if e['type'] == 'log']
    b.finish(version=r.version, left=left, notes=notes, state=b.ctl()['last'], unauthorised=b.ctl()['unauthorised'])
