# For a run against a real Pico-Bot server (not the pretend one): says what a person would read off
# the robot, and otherwise leaves it alone. Used by hand; see the pull request that added the bench.
import os

import machine


async def scenario(b):
    shown = None
    beat = 0
    while True:
        await b.asyncio.sleep(1)
        r = b.robot
        if not r:
            continue
        lines = r.face.text_lines if r.face.mode == 'text' else None
        if lines != shown:
            shown = lines
            print('FACE', lines)
        beat += 1
        if beat % 5 == 0:
            left = [n for n in os.listdir() if n.endswith('.old') or n.endswith('.new') or n == 'update.json']
            print('STATE', r.mode, r.version, r.config_version, 'left:', left, 'screen errors:', machine.screen.errors[:2], 'sound:', machine.sound.played)
            machine.screen.save('/tmp/live-screen.ppm')
