# Updating over Wi-Fi without ending up with half a program.
#
#   1. Every file is fetched to <name>.new and checked: its length, its SHA-256 when the server
#      sends one, and that it is Python that at least parses. Nothing is replaced before all are in.
#   2. The swap is written down first (update.json). Each old file is copied to <name>.old, then
#      the new one takes its place in one step, so every file is always there, old or new: the
#      power can go at any moment and the robot still has a main.py to start with.
#   3. The new version runs "on trial". Once it has checked in with the server, the old files go.
#      If it can't start twice in a row, or the power went during the swap, main.py puts the old
#      files back (rollback) and says so on the Diagnostics page.
#
# This file and main.py are what a robot needs to recover, so they lean on nothing else here.
import json
import os

JOURNAL = 'update.json'
NOTES = 'notes.json'


def _load(name):
    try:
        with open(name) as f:
            return json.load(f)
    except (OSError, ValueError):
        return None


def _save(name, data):
    with open(name + '.tmp', 'w') as f:
        json.dump(data, f)
    os.rename(name + '.tmp', name)


def _exists(name):
    try:
        os.stat(name)
        return True
    except OSError:
        return False


def _remove(name):
    try:
        os.remove(name)
    except OSError:
        pass


def note(what, detail=''):
    """Something to tell the server once the robot is running again (kept in notes.json until then)."""
    try:
        notes = _load(NOTES)
        if not isinstance(notes, list):
            notes = []
        notes.append(('%s|%s' % (what, detail))[:190])
        _save(NOTES, notes[-8:])
    except Exception:
        pass


def take_notes():
    notes = _load(NOTES)
    _remove(NOTES)
    return notes if isinstance(notes, list) else []


def journal():
    """None, or {'state': 'swap' | 'trial', 'files': [...], 'version': ..., 'from': ...}."""
    j = _load(JOURNAL)
    return j if isinstance(j, dict) and isinstance(j.get('files'), list) else None


def _copy(src, dst):
    buf = bytearray(1024)
    with open(src, 'rb') as a:
        with open(dst + '.part', 'wb') as b:
            while True:
                n = a.readinto(buf)
                if not n:
                    break
                b.write(memoryview(buf)[:n])
    os.rename(dst + '.part', dst)


def _parses(name):
    """False when a .py file is not Python (a cut-off or mangled download, or a server handing
    out the file's byte values as numbers, which has happened). Skipped where the board has no
    room to try."""
    import gc
    gc.collect()
    try:
        with open(name) as f:
            text = f.read()
        if text.lstrip()[:1].isdigit():
            return False
        compile(text, name, 'exec')
    except MemoryError:
        pass
    except NameError:       # a build without compile()
        pass
    except Exception:
        return False
    gc.collect()
    return True


def _get(server, name, tick=None):
    import binascii
    import hashlib

    import net
    headers = {}
    s = server.open_stream('GET', '/api/device/firmware/' + name, 0)
    try:
        s.settimeout(15)
        status, length = net.read_head_blocking(s, headers)
        if status != 200 or not length:
            raise OSError('%s: HTTP %d' % (name, status))
        try:
            st = os.statvfs('/')
            if st[0] * st[3] < length + 8192:
                raise OSError('no room left on the robot for %s' % name)
        except (AttributeError, IndexError):
            pass
        sha = hashlib.sha256()
        got = 0
        buf = bytearray(1024)
        mv = memoryview(buf)
        with open(name + '.new', 'wb') as f:
            while got < length:
                n = s.readinto(mv[:min(1024, length - got)])
                if not n:
                    break
                f.write(mv[:n])
                sha.update(mv[:n])
                got += n
                if tick:
                    tick()
    finally:
        s.close()
    if got != length:
        raise OSError('%s: got %d of %d bytes' % (name, got, length))
    want = headers.get('x-sha256')
    if want and binascii.hexlify(sha.digest()).decode() != want.lower():
        raise OSError('%s arrived damaged' % name)
    if name.endswith('.py') and not _parses(name + '.new'):
        raise OSError('%s is not a whole program file' % name)


def check(names):
    """An update names program files, and only those: never config.py (this robot's pins and
    Wi-Fi), never a path, never nothing at all."""
    if not names or not isinstance(names, list):
        raise OSError('the update names no files')
    for name in names:
        if not isinstance(name, str) or not name.endswith('.py') or '/' in name or name in ('config.py', 'boot.py'):
            raise OSError('%s is not a program file' % name)


def discard(names):
    for name in names:
        _remove(name + '.new')


def fetch_one(server, name, tick=None):
    """Fetches one file to <name>.new and checks it. Tried three times: Wi-Fi has its hiccups."""
    for attempt in (1, 2, 3):
        try:
            _get(server, name, tick)
            return
        except Exception as e:
            print('update: %s (try %d of 3)' % (e, attempt))
            _remove(name + '.new')
            if attempt == 3:
                raise


def fetch(server, names, tick=None):
    """Fetches every file. If one won't come, nothing is left behind and the reason is raised."""
    import gc
    check(names)
    discard(names)
    try:
        for name in names:
            fetch_one(server, name, tick)
            gc.collect()
    except Exception:
        discard(names)
        raise


def swap(names, version=None, was=None):
    """Puts the fetched files in place, keeping each old one as <name>.old until the new version
    has proved itself (commit) or failed (rollback)."""
    check(names)
    for name in names:
        if not _exists(name + '.new'):
            raise OSError('%s was not fetched' % name)
    _save(JOURNAL, {'state': 'swap', 'files': names, 'version': version, 'from': was})
    for name in names:
        _remove(name + '.old')
        if _exists(name):       # (a file this version adds has no old one)
            _copy(name, name + '.old')
        os.rename(name + '.new', name)      # takes the old one's place in one step
    _save(JOURNAL, {'state': 'trial', 'files': names, 'version': version, 'from': was})


def rollback():
    """Puts the old files back. Safe at any point of an interrupted swap. True if there was one to undo."""
    j = journal()
    if not j:
        return False
    for name in j['files']:
        if _exists(name + '.old'):
            os.rename(name + '.old', name)
        _remove(name + '.new')
        _remove(name + '.old.part')
    _remove(JOURNAL)
    return True


def commit():
    """The new version works: the old files can go."""
    j = journal()
    if not j:
        return
    for name in j['files']:
        _remove(name + '.old')
    _remove(JOURNAL)
