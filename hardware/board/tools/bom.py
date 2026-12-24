#!/usr/bin/env python3
"""Writes the parts list from design.py: fab/pico-bot-board-bom.csv and docs/parts-list.md."""
import csv
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import design as D  # noqa: E402

BOARD = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
GENERIC = {
    'R_Axial': 'Resistor, metal film, 0.25 W, axial (6.3 mm body)',
    'TestPoint': 'No part: bare pad for a meter probe',
    'MountingHole': 'No part: 3.2 mm hole for an M3 screw',
}


def natural(ref):
    m = re.match(r'([A-Z]+)(\d+)', ref)
    return (m.group(1), int(m.group(2)))


groups = {}
for p in D.PARTS:
    fp = p['fp'].split(':')[-1]
    buy = p.get('buy')
    if buy == 'same as Q1':
        buy = next(q['buy'] for q in D.PARTS if q['ref'] == 'Q1')
    if not buy:
        buy = next((v for k, v in GENERIC.items() if fp.startswith(k)), '')
        if fp.startswith('R_Axial'):
            buy += ', %s' % p['value']
    groups.setdefault((p['value'], fp, buy), []).append(p['ref'])

rows = sorted(((sorted(refs, key=natural), v, fp, buy) for (v, fp, buy), refs in groups.items()),
              key=lambda r: natural(r[0][0]))
os.makedirs(os.path.join(BOARD, 'fab'), exist_ok=True)
os.makedirs(os.path.join(BOARD, 'docs'), exist_ok=True)
with open(os.path.join(BOARD, 'fab', 'pico-bot-board-bom.csv'), 'w', newline='') as f:
    w = csv.writer(f)
    w.writerow(['Reference', 'Qty', 'Value', 'Footprint', 'What to buy'])
    for refs, v, fp, buy in rows:
        w.writerow([' '.join(refs), len(refs), v, fp, buy])
with open(os.path.join(BOARD, 'docs', 'parts-list.md'), 'w') as f:
    f.write('# Parts list for the body board\n\nWritten by `tools/bom.py` from `tools/design.py`. Do not edit by hand.\n\n')
    f.write('| On the board | Qty | Value | What to buy |\n|---|---|---|---|\n')
    for refs, v, fp, buy in rows:
        if buy.startswith('No part'):
            continue
        f.write('| %s | %d | %s | %s |\n' % (' '.join(refs), len(refs), v, buy.replace('|', '/')))
print('parts list: %d lines' % len(rows))
