# Asks the firmware's playing.py for the shapes of a song on the face, for tests/playing.test.ts to
# compare with what shared/playing.ts (the portal) makes of the same song.
#
#   micropython .../playtrace.py script.json      (in a folder holding the firmware)
import json
import sys

sys.path.insert(0, sys.argv[0].rsplit('/', 1)[0] + '/stubs')
sys.path.insert(0, '')

from playing import shapes

for job in json.load(open(sys.argv[1])):
    print('SHAPES ' + json.dumps(shapes(job['card'], job['at'], job['colors'])))
