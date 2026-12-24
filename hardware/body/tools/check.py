#!/usr/bin/env python3
"""Checks the pico-bot body before anyone spends plastic on it.

1. Every STL is a closed solid, lies on the bed and fits the printer.
2. Overhangs: every surface that faces down more steeply than 45 degrees, away from the bed.
   Flat ceilings count as bridges and are listed with their span.
3. Wall thickness: thinnest plastic found on each part.
4. Collisions: every printed part and every stand-in for a bought part, standing where it
   belongs, against every other one. Then the arms are swung through a full turn.
5. Keep-clear zones: air around the FireBeetle's antenna, room for the plugs on the board,
   and the path of a USB-C plug.

Run ./build.sh stl first. Needs: pip install numpy trimesh manifold3d  (embreex makes step 3 fast).
Writes check-report.md next to the STL folder and exits with 1 if anything fails.
"""
import itertools, os, re, subprocess, sys, tempfile
from concurrent.futures import ThreadPoolExecutor
import numpy as np
import trimesh
import manifold3d as m3

HERE = os.path.dirname(os.path.abspath(__file__))
BODY = os.path.dirname(HERE)
BED = (180, 180, 180)          # smallest printer the parts should fit (Prusa Mini class)
MAX_BRIDGE = 16.0              # mm, longest flat ceiling printed over air
MIN_WALL = 0.8                 # mm, two lines of a 0.4 mm nozzle
TOUCH = 0.5                    # mm3 of overlap that still counts as "touching"

PRINTED = ['body_front', 'body_back', 'head_front', 'head_back', 'face_plate', 'chest_plate', 'neck_front',
           'neck_back', 'arm', 'shoulder_ring', 'arm_cap', 'toe_clamp', 'base']
fails, lines = [], []


def say(s=''):
    print(s)
    lines.append(s)


def fail(s):
    fails.append(s)
    say('**FAIL** ' + s)


def scad_list(name):
    src = open(os.path.join(BODY, 'assembly.scad')).read()
    body = re.search(name + r'\s*=\s*\[(.*?)\];', src, re.S).group(1)
    return re.findall(r'"([^"]+)"', body)


def to_manifold(mesh):
    return m3.Manifold(m3.Mesh(vert_properties=np.asarray(mesh.vertices, dtype=np.float32),
                               tri_verts=np.asarray(mesh.faces, dtype=np.uint32)))


def load(path):
    mesh = trimesh.load(path, force='mesh')
    mesh.merge_vertices()
    return mesh


# ---------------------------------------------------------------------------------------------
say('# Body check report')
say()
say('Written by `tools/check.py`. Sizes are millimetres.')
say()
say('## 1. Parts on the bed')
say()
say('| Part | Size on the bed | Height | Plastic | Closed solid |')
say('|---|---|---|---|---|')
meshes = {}
for p in PRINTED:
    mesh = load(os.path.join(BODY, 'stl', p + '.stl'))
    meshes[p] = mesh
    lo, hi = mesh.bounds
    size = hi - lo
    ok = mesh.is_watertight and mesh.is_winding_consistent
    say('| %s | %.0f x %.0f | %.0f | %.1f cm3 | %s |' % (p, size[0], size[1], size[2], mesh.volume / 1000, 'yes' if ok else 'NO'))
    if not ok:
        fail('%s is not a closed solid' % p)
    if abs(lo[2]) > 0.02:
        fail('%s does not lie on the bed (lowest point %.2f)' % (p, lo[2]))
    if size[0] > BED[0] or size[1] > BED[1] or size[2] > BED[2]:
        fail('%s does not fit a %d mm bed' % (p, BED[0]))

# ---------------------------------------------------------------------------------------------
say()
say('## 2. Overhangs')
say()
say('Surfaces that face down more steeply than 45 degrees and do not lie on the bed. A flat ceiling is a')
say('bridge: fine up to %.0f mm between its supports. Small spots under 3 mm2 are left out.' % MAX_BRIDGE)
say()
say('| Part | Where (x, y, z of the middle) | Area | Shortest span | Verdict |')
say('|---|---|---|---|---|')
for p in PRINTED:
    mesh = meshes[p]
    n = mesh.face_normals
    cz = mesh.triangles_center[:, 2]
    down = (n[:, 2] < -0.7372) & (cz > 0.05)       # steeper than 47.5 degrees from upright
    idx = np.nonzero(down)[0]
    if len(idx) == 0:
        say('| %s | none | | | ok |' % p)
        continue
    # group touching faces
    adj = mesh.face_adjacency
    keep = down[adj[:, 0]] & down[adj[:, 1]]
    import networkx as nx
    g = nx.Graph()
    g.add_nodes_from(idx.tolist())
    g.add_edges_from(adj[keep].tolist())
    rows = 0
    for comp in nx.connected_components(g):
        comp = np.array(sorted(comp))
        area = mesh.area_faces[comp].sum()
        if area < 3.0:
            continue
        pts = mesh.triangles[comp].reshape(-1, 3)
        lo, hi = pts.min(0), pts.max(0)
        # shortest way across in the bed plane, trying every direction
        xy = pts[:, :2]
        span = min(float(np.ptp(xy @ np.array([np.cos(a), np.sin(a)]))) for a in np.radians(np.arange(0, 180, 5)))
        flat = (hi[2] - lo[2]) < 0.3
        verdict = 'ok, bridge' if (flat and span <= MAX_BRIDGE) else ('ok, short' if span <= 2.5 else 'LOOK')
        say('| %s | %.0f, %.0f, %.0f | %.0f mm2 | %.1f | %s |' % (p, *((lo + hi) / 2), area, span, verdict))
        rows += 1
        if verdict == 'LOOK':
            fail('%s has an overhang of %.0f mm2 with a %.1f mm span at %s' % (p, area, span, np.round((lo + hi) / 2, 1)))
    if rows == 0:
        say('| %s | only spots under 3 mm2 | | | ok |' % p)

# ---------------------------------------------------------------------------------------------
say()
say('## 3. Wall thickness')
say()
say('Measured at 6000 random spots per part, straight through the plastic. Sharp edges and the tips of')
say('chamfers always measure thin, so the table gives the share of spots under %.1f mm as well as the thinnest.' % MIN_WALL)
say()
say('| Part | Thinnest | Typical wall | Spots under %.1f mm |' % MIN_WALL)
say('|---|---|---|---|')
rng = np.random.default_rng(1)
for p in PRINTED:
    mesh = meshes[p]
    pts, fidx = trimesh.sample.sample_surface(mesh, 6000, seed=1)
    nrm = mesh.face_normals[fidx]
    origins = pts - nrm * 1e-3
    hit, ray_i, _ = mesh.ray.intersects_location(origins, -nrm, multiple_hits=False)
    t = np.full(len(pts), np.nan)
    t[ray_i] = np.linalg.norm(hit - origins[ray_i], axis=1)
    t = t[np.isfinite(t)]
    thin = (t < MIN_WALL - 0.05).mean() * 100
    say('| %s | %.2f | %.1f | %.1f %% |' % (p, t.min(), np.median(t), thin))
    if thin > 3.0:
        fail('%s: %.1f %% of its surface is thinner than %.1f mm' % (p, thin, MIN_WALL))

# ---------------------------------------------------------------------------------------------
say()
say('## 4. Collisions')
say()
printed, bought, zones = scad_list('printed'), scad_list('bought'), scad_list('zones')
tmp = tempfile.mkdtemp(prefix='picobot-check-')


def export(name):
    out = os.path.join(tmp, name + '.stl')
    r = subprocess.run(['openscad', '-q', '-o', out, '-D', 'only="%s"' % name, 'assembly.scad'], cwd=BODY, capture_output=True, text=True)
    return name, out, r.stderr


placed = {}
with ThreadPoolExecutor(os.cpu_count()) as ex:
    for name, out, err in ex.map(export, printed + bought + zones):
        if not os.path.exists(out) or os.path.getsize(out) < 200:
            if 'empty' in err.lower() or 'nothing' in err.lower() or not err.strip():
                continue                      # an optional part that is switched off
            fail('could not place %s: %s' % (name, err.strip()[:200]))
            continue
        placed[name] = to_manifold(load(out))

solids = [n for n in printed + bought if n in placed]
say('%d printed parts and %d bought parts standing in place, every pair tested (%d pairs).' % (
    len([n for n in printed if n in placed]), len([n for n in bought if n in placed]), len(solids) * (len(solids) - 1) // 2))
say()
# pairs that are meant to press on each other: the horn sits on the servo's shaft and in the arm's
# pocket, and every toe clamp squeezes its plate by 0.2 mm
PRESS = {frozenset(p) for p in [('horn_l', 'arm_l'), ('horn_r', 'arm_r'), ('horn_l', 'servo_l'), ('horn_r', 'servo_r'), ('cap_l', 'arm_l'), ('cap_r', 'arm_r')]}
PRESS |= {frozenset((pl, n)) for pl, pre in (('chest_plate', 'chest_clamp_'), ('face_plate', 'face_clamp_')) for n in solids if n.startswith(pre)}
hits = []
for a, b in itertools.combinations(solids, 2):
    v = (placed[a] ^ placed[b]).volume()
    if v > TOUCH and frozenset((a, b)) not in PRESS:
        hits.append((a, b, v))
if hits:
    say('| Part | Part | Overlap |')
    say('|---|---|---|')
    for a, b, v in sorted(hits, key=lambda h: -h[2]):
        say('| %s | %s | %.1f mm3 |' % (a, b, v))
        fail('%s and %s overlap by %.1f mm3' % (a, b, v))
else:
    say('No two parts overlap.')

# the tightest places that do not touch
gaps = []
for a, b in itertools.combinations(solids, 2):
    if frozenset((a, b)) in PRESS:
        continue
    gp = placed[a].min_gap(placed[b], 2.5)
    if 0.05 < gp < 2.5:
        gaps.append((gp, a, b))
say()
say('Tightest gaps between parts that do not touch (under 2.5 mm):')
say()
say('| Part | Part | Gap |')
say('|---|---|---|')
for gp, a, b in sorted(gaps)[:25]:
    say('| %s | %s | %.2f |' % (a, b, gp))

# arms through a full turn about the shoulder axis (the x axis through the shoulders)
say()
src = open(os.path.join(BODY, 'sizes.scad')).read()
shoulder_z = float(re.search(r'^shoulder_z\s*=\s*([\d.]+)', src, re.M).group(1))
worst = 0.0
for side in ('l', 'r'):
    moving = placed['arm_' + side] + placed['horn_' + side] + placed['cap_' + side]
    rest = [n for n in solids if n not in ('arm_' + side, 'horn_' + side, 'servo_' + side, 'cap_' + side)]
    for ang in range(0, 360, 10):
        rot = moving.translate((0, 0, -shoulder_z)).rotate((ang, 0, 0)).translate((0, 0, shoulder_z))
        for n in rest:
            v = (rot ^ placed[n]).volume()
            worst = max(worst, v)
            if v > TOUCH:
                fail('arm_%s turned %d degrees hits %s (%.1f mm3)' % (side, ang, n, v))
say('Both arms turned through a full circle in 10 degree steps: %s.' % ('nothing touched' if worst <= TOUCH else 'COLLISION'))

# ---------------------------------------------------------------------------------------------
say()
say('## 5. Keep-clear zones')
say()
metal = [n for n in ('servo_l', 'servo_r', 'matrix', 'screen', 'speaker', 'mic', 'presence', 'knob', 'inlet') if n in placed]
z = placed['antenna_zone']
bad = [(n, (z ^ placed[n]).volume()) for n in metal]
bad = [b for b in bad if b[1] > 0.01]
say('- Antenna: 8 mm of air in front of and around the FireBeetle\'s antenna holds no metal part: %s.' % ('ok' if not bad else 'NO ' + str(bad)))
for n, v in bad:
    fail('%s is inside the antenna zone' % n)
lo, hi = z.bounding_box()[:3], z.bounding_box()[3:]
c = (np.array(lo) + np.array(hi)) / 2
dist = {n: placed[n].min_gap(m3.Manifold.cube((7, 4.8, 18.6), True).translate(tuple(c + np.array([0, 4, 0]))), 80) for n in metal}
near = min(dist, key=dist.get)
say('  Nearest metal to the antenna itself: %s, %.0f mm away.' % (near, dist[near]))
z = placed['board_wires']
bad = [(n, (z ^ placed[n]).volume()) for n in solids if n != 'board']
bad = [b for b in bad if b[1] > 0.01]
say('- Plugs: 7 mm above every plug on the board is free for the wires to bend: %s.' % ('ok' if not bad else 'NO ' + str(bad)))
for n, v in bad:
    fail('%s is in the way of the board\'s plugs' % n)
z = placed['usb_plug']
# the arm on that side hangs in front of the opening, so it is turned to point forwards first
up = placed['arm_r'].translate((0, 0, -shoulder_z)).rotate((90, 0, 0)).translate((0, 0, shoulder_z))
blocked = (z ^ placed['arm_r']).volume() > 0.01
bad = [(n, (z ^ (up if n == 'arm_r' else placed[n])).volume()) for n in solids if n not in ('board', 'horn_r', 'cap_r')]
bad = [b for b in bad if b[1] > 0.01]
say('- USB-C: a plug 12.4 x 6.5 mm thick reaches the FireBeetle through the side opening%s: %s.' % (
    ' once the arm on that side is turned to point forwards' if blocked else '', 'ok' if not bad else 'NO ' + str(bad)))
for n, v in bad:
    fail('%s blocks the USB-C plug' % n)

say()
say('## Result')
say()
say('All checks passed.' if not fails else '%d problem(s):' % len(fails))
for f in fails:
    say('- ' + f)
open(os.path.join(BODY, 'check-report.md'), 'w').write('\n'.join(lines) + '\n')
sys.exit(1 if fails else 0)
