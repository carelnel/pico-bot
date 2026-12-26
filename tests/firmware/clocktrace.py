# Asks the firmware's clock.py for the shapes of clock faces, for tests/clock-parity.test.ts to
# compare with what shared/clock.ts (the portal's preview) makes of the same time and settings.
#
#   micropython .../clocktrace.py script.json      (in a folder holding the firmware)
import json
import sys

sys.path.insert(0, sys.argv[0].rsplit('/', 1)[0] + '/stubs')
sys.path.insert(0, '')

from clock import shapes

for job in json.load(open(sys.argv[1])):
    print('SHAPES ' + json.dumps(shapes(job['face'], job['t'], job['opts'], job['colors'], job['weather'])))
