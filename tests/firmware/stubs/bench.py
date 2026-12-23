# Helpers for the scenarios in tests/firmware/scenarios: talk to the pretend server, wait for
# something to become true, and hand the result back to the test that started this robot.
import json
import os
import socket
import sys
import time

try:
    import asyncio
except ImportError:
    import uasyncio as asyncio

try:
    import asyncio
except ImportError:
    import uasyncio as asyncio

robot = None            # the running Robot, once picobot has made it
PORT = int(os.getenv('BENCH_PORT') or 0)


def ctl(**change):
    """Changes how the pretend server behaves and returns what it has seen so far."""
    body = json.dumps(change).encode()
    s = socket.socket()
    s.connect(socket.getaddrinfo('127.0.0.1', PORT)[0][-1])
    s.write(b'POST /_ctl HTTP/1.0\r\nContent-Length: %d\r\n\r\n' % len(body))
    s.write(body)
    data = b''
    while True:
        part = s.read(4096)
        if not part:
            break
        data += part
    s.close()
    return json.loads(data.split(b'\r\n\r\n', 1)[1])


def command(**cmd):
    return ctl(command=cmd)['id']


async def wait(cond, seconds=10, what='something'):
    start = time.ticks_ms()
    while True:
        try:
            got = cond()
        except Exception:
            got = None
        if got:
            return got
        if time.ticks_diff(time.ticks_ms(), start) > seconds * 1000:
            fail('waited %d s for %s' % (seconds, what))
        await asyncio.sleep_ms(50)


async def done(cmd_id, seconds=10):
    """Waits until the robot reported a command as done; returns its {'id', 'ok', 'error'}."""
    def look():
        for d in ctl()['done']:
            if d['id'] == cmd_id:
                return d
    return await wait(look, seconds, 'command %d to be done' % cmd_id)


def finish(**result):
    result.setdefault('ok', True)
    print('RESULT ' + json.dumps(result))
    raise SystemExit(0)


def fail(message):
    print('RESULT ' + json.dumps({'ok': False, 'error': message}))
    raise SystemExit(3)


def check(cond, message):
    if not cond:
        fail(message)
