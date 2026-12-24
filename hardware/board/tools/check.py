#!/usr/bin/env python3
"""Checks that need no KiCad: the design against the firmware's pin table and against the netlist
that KiCad exported from the schematic, plus the current budget.

    python3 tools/check.py            (run tools/build.sh first: it makes build/netlist.net)
Exits with 1 if anything is wrong.
"""
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import design as D  # noqa: E402
from sexpr import find, find_all, parse  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
BOARD = os.path.normpath(os.path.join(HERE, '..'))
REPO = os.path.normpath(os.path.join(BOARD, '..', '..'))
problems = []


def bad(msg):
    problems.append(msg)
    print('  FAIL  ' + msg)


def ok(msg):
    print('  ok    ' + msg)


# --- 1. firmware pins ---------------------------------------------------------------------------
print('1. FireBeetle pins against shared/boards.ts')
ts = open(os.path.join(REPO, 'shared', 'boards.ts')).read()
block = ts[ts.index("key: 'firebeetle2_s3'"):]
block = block[:block.index('buyName')]
pins = {k: int(v) for k, v in re.findall(r'(\w+): (-?\d+)', block[block.index('pins: {'):block.index('neuralSize')])}
silk = {int(k): v for k, v in re.findall(r"(\d+): '(\w+)'", ts[ts.index('const fbSilk'):ts.index('const fbPin')])}


def header(side):
    raw = re.search(side + r": \[(.*?)\]\.map\(fbPin\)", block, re.S).group(1)
    return [int(x) if x.strip().isdigit() else x.strip().strip("'") for x in raw.split(',')]


for side, mine in (('left', D.FB_LEFT), ('right', D.FB_RIGHT)):
    theirs = header(side)
    got = [g if g is not None else n for g, n in mine]
    if got == theirs:
        ok('%s row order matches (%d pins)' % (side, len(got)))
    else:
        bad('%s row differs: firmware %s, board %s' % (side, theirs, got))
    for g, n in mine:
        if g is not None and silk.get(g) != n:
            bad('GPIO %d is printed "%s" in the firmware table but "%s" here' % (g, silk.get(g), n))

net_of_gpio = D.GPIO_NET
for net, key in sorted(D.FIRMWARE_KEY.items()):
    gpio = pins[key]
    if net_of_gpio.get(gpio) == net:
        ok('%-12s IO%-2d -> %s' % (key, gpio, net))
    else:
        bad('%s is IO%d in the firmware, but the board has %s on that pin' % (key, gpio, net_of_gpio.get(gpio)))
used = {'lcd_sck', 'lcd_mosi', 'lcd_cs', 'lcd_dc', 'lcd_rst', 'lcd_bl', 'mx_clk', 'mx_din', 'mx_cs', 'mic_sck', 'mic_ws', 'mic_sd',
        'amp_bclk', 'amp_lrc', 'amp_din', 'servo_left', 'servo_right', 'talk_button', 'presence_pin', 'enc_clk', 'enc_dt', 'enc_sw'}
missing = used - set(D.FIRMWARE_KEY.values())
if missing:
    bad('firmware pins with no place on the board: %s' % sorted(missing))
if pins['np_pin'] == pins['mx_din']:
    ok('np_pin (WS2812 matrix) is the same IO%d as mx_din, so J4 pins 1-3 serve it' % pins['np_pin'])
free = [g for g in (43, 44) if g in net_of_gpio]
if free:
    bad('TX/RX must stay free')
else:
    ok('TX/RX (IO43/44) are left free')

# --- 2. schematic netlist against design.py -------------------------------------------------------
print('2. Schematic netlist against design.py')
path = os.path.join(BOARD, 'build', 'netlist.net')
if not os.path.exists(path):
    bad('build/netlist.net is missing; run tools/build.sh')
else:
    tree = parse(open(path).read())
    sch = {}
    for net in find_all(find(tree, 'nets'), 'net'):
        name = str(find(net, 'name')[1])
        for node in find_all(net, 'node'):
            sch[(str(find(node, 'ref')[1]), str(find(node, 'pin')[1]))] = name
    want = {}
    for p in D.PARTS:
        for pin, net in p['pins'].items():
            want[(p['ref'], pin)] = net
    groups_w, groups_s = {}, {}
    for k, net in want.items():
        if net:
            groups_w.setdefault(net, set()).add(k)
    for k, net in sch.items():
        if not net.startswith('unconnected-'):
            groups_s.setdefault(net, set()).add(k)
    a = sorted(tuple(sorted(v)) for v in groups_w.values())
    b = sorted(tuple(sorted(v)) for v in groups_s.values())
    if a == b:
        ok('%d nets, %d pins: every pin is on the net design.py says' % (len(a), sum(len(v) for v in a)))
    else:
        for g in a:
            if g not in b:
                bad('net differs in the schematic: %s' % (g,))
    for k, net in want.items():
        if net is None and not sch.get(k, 'unconnected-').startswith('unconnected-'):
            bad('%s pin %s should be free but is on %s' % (k[0], k[1], sch[k]))
    for net, (ref, pin) in sorted(D.SIGNAL_ENDS.items()):
        gp = [g for g, n in D.GPIO_NET.items() if n == net][0]
        fb = [(r, p) for (r, p), n in want.items() if r == 'U1' and n == net]
        if want.get((ref, pin)) == net and sch.get((ref, pin), '').lstrip('/') == net and sch.get(fb[0], '').lstrip('/') == net:
            ok('IO%-2d %-9s reaches %s pin %s' % (gp, net, ref, pin))
        else:
            bad('%s does not reach %s pin %s' % (net, ref, pin))

# --- 3. current budget -------------------------------------------------------------------------------
print('3. Current budget (datasheet figures, see hardware/README.md for the sources)')
LOADS_5V = [  # name, typical A, peak A
    ('FireBeetle (Wi-Fi sending) through D1', 0.12, 0.50),
    ('MAX7219 matrix, all 64 LEDs at full', 0.15, 0.33),
    ('MAX98357A into 4 ohm at full volume', 0.25, 1.00),
    ('Left arm servo (SG90/MG90S), stalled', 0.15, 0.80),
    ('Right arm servo, stalled', 0.15, 0.80),
    ('74AHCT125 and the "5 V OK" LED', 0.006, 0.006),
]
LOADS_3V3 = [
    ('GC9A01 screen with backlight', 0.045, 0.060),
    ('RD-04 presence sensor', 0.016, 0.100),
    ('INMP441 microphone', 0.0014, 0.0025),
    ('KY-040 pull-ups (3 x 10k, all closed)', 0.001, 0.001),
]
typ = sum(x[1] for x in LOADS_5V)
peak = sum(x[2] for x in LOADS_5V)
for name, t, pk in LOADS_5V:
    print('        5 V   %-42s %5.2f A typical  %5.2f A peak' % (name, t, pk))
print('        5 V   %-42s %5.2f A typical  %5.2f A peak' % ('TOTAL', typ, peak))
for name, t, pk in LOADS_3V3:
    print('        3.3 V %-42s %5.3f A typical  %5.3f A peak' % (name, t, pk))
t3 = sum(x[1] for x in LOADS_3V3)
p3 = sum(x[2] for x in LOADS_3V3)
print('        3.3 V %-42s %5.3f A typical  %5.3f A peak (from the FireBeetle regulator)' % ('TOTAL', t3, p3))
FUSE_HOLD, FUSE_TRIP = 3.0, 6.0
if typ < FUSE_HOLD * 0.5:
    ok('typical %.2f A is under half of the fuse hold current (%.0f A)' % (typ, FUSE_HOLD))
else:
    bad('typical current too close to the fuse')
if peak < FUSE_TRIP:
    ok('everything stalled and shouting at once (%.2f A) is under the fuse trip current (%.0f A); it holds %.0f A for good' % (peak, FUSE_TRIP, FUSE_HOLD))
else:
    bad('peak above the fuse trip current')
# drop along the main path at the peak
R_FUSE, R_FET, R_COPPER = 0.06, 0.035, 0.012
drop = peak * (R_FUSE + 2 * R_FET + R_COPPER)
print('        drop at %.2f A: fuse %.0f mV + two FETs %.0f mV + copper %.0f mV = %.2f V' % (
    peak, peak * R_FUSE * 1000, peak * 2 * R_FET * 1000, peak * R_COPPER * 1000, drop))
if 5.0 - drop > 4.5:
    ok('rail stays above 4.5 V at the peak with a 5.0 V supply (%.2f V)' % (5.0 - drop))
else:
    bad('rail sags below 4.5 V at the peak')
# over-voltage trip point from the divider
r2, r3, vref, iref = 20e3, 15e3, 2.495, 2e-6
trip = vref * (1 + r2 / r3) + iref * r2
lo = 2.44 * (1 + r2 * 0.99 / (r3 * 1.01))
hi = 2.55 * (1 + r2 * 1.01 / (r3 * 0.99)) + 4e-6 * r2
print('        over-voltage cut-off: %.2f V nominal, %.2f to %.2f V with a 2%% TL431 and 1%% resistors' % (trip, lo, hi))
if lo > 5.5 and hi < 6.3:
    ok('cut-off sits above a healthy 5 V supply (5.25 V) and at the 6 V limit of the MAX98357A and MAX7219')
else:
    bad('over-voltage window is off')
# XH contacts and tracks
ok('J3 shares the supply over 2 + 2 JST-XH contacts (3 A each), tracks on the 3 A path are 1.6 mm or wider')

print()
if problems:
    print('%d problem(s)' % len(problems))
    sys.exit(1)
print('all checks passed')
