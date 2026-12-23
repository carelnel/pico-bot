# Starts the robot's firmware under MicroPython's unix port the way a board does: it runs main.py,
# with pretend hardware (stubs/) and, beside it, one scenario from scenarios/ that plays the world:
# it drops the Wi-Fi, presses buttons, tells the pretend server to misbehave, and checks the robot.
#
#   cd <a folder holding the firmware files>;  micropython -X heapsize=24M .../boot.py <scenario>
#
# Exit codes: 0 the scenario passed, 3 it failed, 42 the robot called machine.reset(),
# 99 the chip "fell over" (a panic), 4 main.py came back (the robot stopped by itself).
import os
import sys

here = sys.argv[0].rsplit('/', 1)[0]
sys.path.insert(0, here + '/scenarios')
sys.path.insert(0, here + '/stubs')
sys.path.insert(0, '')

import asyncio
import machine
import bench

# "module:function" picks one scenario out of a file of them; "-" runs the robot with none.
name = sys.argv[1] if len(sys.argv) > 1 else '-'
module, _, func = name.partition(':')
scenario = __import__(module) if module != '-' else None
play = getattr(scenario, func or 'scenario', None)
LIMIT_S = int(os.getenv('BENCH_LIMIT') or 0) or getattr(scenario, 'LIMITS', {}).get(func, 60)

_run = asyncio.run


def run_with_scenario(coro):
    async def limit():
        await asyncio.sleep(LIMIT_S)
        bench.fail('the scenario took longer than %d s' % LIMIT_S)

    async def both():
        asyncio.create_task(limit())
        if play:
            asyncio.create_task(play(bench))
        return await coro
    return _run(both())


asyncio.run = run_with_scenario

# Let the scenario get at the robot the firmware makes (picobot.run() keeps it to itself).
def watch(module):
    made = module.Robot

    def Robot(*a, **k):
        bench.robot = made(*a, **k)
        return bench.robot
    module.Robot = Robot


src = open('main.py').read()
# A board waits 3 s for someone to hold BOOT and 10 s before it restarts after a crash. Not here.
for slow, fast in (('WINDOW_MS = 3000', 'WINDOW_MS = 100'), ('RESTART_S = 10', 'RESTART_S = 0')):
    if slow in src:
        src = src.replace(slow, fast)
hook = getattr(scenario, (func or 'scenario') + '_before', None)
if hook:
    hook(bench)                 # before anything of the firmware is loaded
if os.getenv('BENCH_WEB_PORT'):
    # The setup hotspot's page and name service, on ports a test can reach.
    import setup
    setup.WEB_PORT = int(os.getenv('BENCH_WEB_PORT'))
    setup.DNS_PORT = int(os.getenv('BENCH_DNS_PORT'))
if os.getenv('BENCH_WATCH') != '0':
    try:
        import picobot
        watch(picobot)
        hook = getattr(scenario, (func or 'scenario') + '_loaded', None)
        if hook:
            hook(bench, picobot)
    except machine.Panic:
        sys.exit(99)
    except Exception as e:
        # A firmware that doesn't even load is main.py's business: let it find out.
        sys.print_exception(e)
        for m in ('picobot',):
            sys.modules.pop(m, None)
try:
    exec(compile(src, 'main.py', 'exec'), {'__name__': '__main__'})
except machine.Reset:
    print('BENCH reset')
    sys.exit(42)
except machine.Panic:
    print('BENCH panic')
    sys.exit(99)
print('BENCH main.py returned')
sys.exit(4)
