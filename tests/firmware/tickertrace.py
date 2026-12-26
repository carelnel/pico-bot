# Asks the firmware's ticker.py for the shapes of a stopwatch, a timer and so on, for
# tests/ticker.test.ts to compare with what shared/ticker.ts (the portal) makes of the same.
#
#   micropython .../tickertrace.py script.json      (in a folder holding the firmware)
import json
import sys

sys.path.insert(0, sys.argv[0].rsplit('/', 1)[0] + '/stubs')
sys.path.insert(0, '')

from ticker import shapes

for job in json.load(open(sys.argv[1])):
    print('SHAPES ' + json.dumps(shapes(job['card'], job['ms'], job['colors'])))
