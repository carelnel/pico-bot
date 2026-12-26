# Asks the firmware's sketch.py for the shapes of a die, a coin and so on, for tests/sketch.test.ts to
# compare with what shared/sketch.ts (the portal) makes of the same.
#
#   micropython .../sketchtrace.py script.json      (in a folder holding the firmware)
import json
import sys

sys.path.insert(0, sys.argv[0].rsplit('/', 1)[0] + '/stubs')
sys.path.insert(0, '')

from sketch import shapes

for job in json.load(open(sys.argv[1])):
    print('SHAPES ' + json.dumps(shapes(job['sketch'], job['ms'], job['colors'])))
