# A picture on the face: a company logo, a photo. The portal has already turned it into the screen's
# own dots (shared/picture.ts), so there is nothing to work out here: the file is fetched once, kept
# on the robot (a demo's logo must also show when the hotspot has dropped), and sent to the screen a
# strip at a time through the face's scratch buffer. Only loaded while a picture is wanted.
import os
import time

try:
    import asyncio
except ImportError:
    import uasyncio as asyncio

import net

SIDE = 240
BYTES = SIDE * SIDE * 2
SPARE = 40960       # room on the flash that a picture leaves alone


def path(pid):
    return 'pic-%s.raw' % pid


def kept(pid):
    try:
        return os.stat(path(pid))[6] == BYTES
    except OSError:
        return False


def tidy(keep=()):
    """Deletes the pictures it no longer needs."""
    names = [path(p) for p in keep]
    for name in os.listdir():
        if name.startswith('pic-') and name not in names:
            try:
                os.remove(name)
            except OSError:
                pass


def wanted(score):
    """The pictures a show uses."""
    out = []
    for act in score if isinstance(score, list) else ():
        for s in act.get('s') or ():
            if s and s[0] == 'p' and s[1] not in out:
                out.append(s[1])
    return out


async def fetch(robot, pid):
    """Makes sure the picture is on the robot. Raises an OSError that says why not."""
    if not (isinstance(pid, str) and pid and all(c in '0123456789abcdef' for c in pid)):
        raise OSError('not a picture')
    if kept(pid):
        return
    tidy([pid] + wanted((robot.cfg.get('demo') or {}).get('score')))
    try:
        st = os.statvfs('/')
        if st[0] * st[3] < BYTES + SPARE:
            raise OSError('no room left on the robot for the picture')
    except AttributeError:
        pass
    part = path(pid) + '.part'
    s = robot.server.open_stream('GET', '/api/device/picture?id=' + pid, 0)
    try:
        s.settimeout(10)
        status, length = net.read_head_blocking(s)
        if status != 200:
            raise OSError('the picture could not be fetched: HTTP %d' % status)
        got = 0
        buf = bytearray(2048)
        mv = memoryview(buf)
        with open(part, 'wb') as f:
            while got < BYTES:
                n = s.readinto(mv[:min(2048, BYTES - got)])
                if not n:
                    raise OSError('the picture stopped halfway')
                f.write(mv[:n])
                got += n
                if not robot.busy:
                    robot.tick()
                await asyncio.sleep_ms(0)
        os.rename(part, path(pid))
    except Exception:
        try:
            os.remove(part)
        except OSError:
            pass
        raise
    finally:
        s.close()


class Picture:
    """What Face.show_panel() draws. `seconds` of 0: it stays until it is taken away."""
    name = 'picture'

    def __init__(self, face, pid, seconds=0):
        self.f = face
        self.id = pid
        self.seconds = seconds
        self.since = None       # when it was first seen: a picture asked for mid-sentence waits its turn
        self.fresh = True
        self.y = 0
        self.broken = None

    def over(self, now):
        if self.broken:
            return True
        return bool(self.seconds and self.since is not None and time.ticks_diff(now, self.since) > self.seconds * 1000)

    def tick(self):
        """One strip of the screen at a time, from the top."""
        if self.fresh:
            self.fresh = False
            self.y = 0
            if self.since is None:
                self.since = time.ticks_ms()
        if self.y >= SIDE or self.broken:
            return
        f = self.f
        rows = min(SIDE - self.y, len(f.buf) // (SIDE * 2))
        try:
            with open(path(self.id), 'rb') as file:
                file.seek(self.y * SIDE * 2)
                if file.readinto(memoryview(f.buf)[:rows * SIDE * 2]) != rows * SIDE * 2:
                    raise OSError('the picture is cut short')
        except OSError as e:
            self.broken = str(e)
            return
        f.d.blit(f.buf, 0, self.y, SIDE, rows)
        self.y += rows
