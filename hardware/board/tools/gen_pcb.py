#!/usr/bin/env python3
"""Places every part of design.py on a new board, with its nets, outline, ground fills and labels.

Run it with KiCad's own Python (it needs the pcbnew module, KiCad 9):
    python3 tools/gen_pcb.py place     -> pico-bot-board.kicad_pcb without tracks, plus build/board.dsn
    python3 tools/gen_pcb.py finish    -> reads build/board.ses from the autorouter, fills the ground, saves
"""
import os
import sys

import pcbnew

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import design as D  # noqa: E402
from gen_sch import NAME, ROOT_UUID, uid  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.normpath(os.path.join(HERE, '..'))
BUILD = os.path.join(OUT, 'build')
PCB = os.path.join(OUT, NAME + '.kicad_pcb')
FPDIR = os.environ.get('KICAD_FOOTPRINT_DIR', '/usr/share/kicad/footprints')
MM = pcbnew.FromMM


def P(x, y):
    return pcbnew.VECTOR2I(MM(x), MM(y))


def load_fp(fp_id):
    lib, name = fp_id.split(':')
    path = os.path.join(OUT, 'lib', 'picobot.pretty') if lib == 'picobot' else os.path.join(FPDIR, lib + '.pretty')
    fp = pcbnew.FootprintLoad(path, name)
    if fp is None:
        raise SystemExit('footprint not found: ' + fp_id)
    fp.SetFPID(pcbnew.LIB_ID(lib, name))
    return fp


def add_line(board, a, b, layer, width=0.1):
    s = pcbnew.PCB_SHAPE(board)
    s.SetShape(pcbnew.SHAPE_T_SEGMENT)
    s.SetStart(P(*a))
    s.SetEnd(P(*b))
    s.SetLayer(layer)
    s.SetWidth(MM(width))
    board.Add(s)


def add_arc(board, centre, start, angle, layer, width=0.1):
    s = pcbnew.PCB_SHAPE(board)
    s.SetShape(pcbnew.SHAPE_T_ARC)
    s.SetCenter(P(*centre))
    s.SetStart(P(*start))
    s.SetArcAngleAndEnd(pcbnew.EDA_ANGLE(angle, pcbnew.DEGREES_T))
    s.SetLayer(layer)
    s.SetWidth(MM(width))
    board.Add(s)


def add_text(board, s, x, y, size=1.0, layer=pcbnew.F_SilkS, angle=0, bold=False, justify=None):
    t = pcbnew.PCB_TEXT(board)
    t.SetText(s)
    t.SetPosition(P(x, y))
    t.SetLayer(layer)
    t.SetTextSize(pcbnew.VECTOR2I(MM(size), MM(size)))
    t.SetTextThickness(MM(size * (0.2 if bold else 0.15)))
    t.SetTextAngle(pcbnew.EDA_ANGLE(angle, pcbnew.DEGREES_T))
    if justify == 'left':
        t.SetHorizJustify(pcbnew.GR_TEXT_H_ALIGN_LEFT)
    if justify == 'right':
        t.SetHorizJustify(pcbnew.GR_TEXT_H_ALIGN_RIGHT)
    if layer in (pcbnew.B_SilkS, pcbnew.B_Fab):
        t.SetMirrored(True)
    board.Add(t)
    return t


def outline(board):
    w, h, r = D.BOARD_W, D.BOARD_H, D.CORNER_R
    e = pcbnew.Edge_Cuts
    add_line(board, (r, 0), (w - r, 0), e)
    add_line(board, (w, r), (w, h - r), e)
    add_line(board, (w - r, h), (r, h), e)
    add_line(board, (0, h - r), (0, r), e)
    add_arc(board, (r, r), (0, r), 90, e)
    add_arc(board, (w - r, r), (w - r, 0), 90, e)
    add_arc(board, (w - r, h - r), (w, h - r), 90, e)
    add_arc(board, (r, h - r), (r, h), 90, e)


def zone(board, net, layer, pts, name='', keepout=False, tracks_ok=False):
    z = pcbnew.ZONE(board)
    z.SetLayer(layer)
    if keepout:
        z.SetIsRuleArea(True)
        z.SetDoNotAllowCopperPour(True)
        z.SetDoNotAllowTracks(not tracks_ok)
        z.SetDoNotAllowVias(True)
        z.SetDoNotAllowPads(False)
        z.SetDoNotAllowFootprints(False)
        ls = pcbnew.LSET()
        ls.AddLayer(layer)
        z.SetLayerSet(ls)
    else:
        z.SetNetCode(board.GetNetcodeFromNetname(net))
        z.SetLocalClearance(MM(0.3))
        z.SetMinThickness(MM(0.25))
        z.SetPadConnection(pcbnew.ZONE_CONNECTION_THERMAL)
        z.SetThermalReliefGap(MM(0.35))
        z.SetThermalReliefSpokeWidth(MM(0.8))
        z.SetIslandRemovalMode(pcbnew.ISLAND_REMOVAL_MODE_ALWAYS)
    z.SetZoneName(name)
    ol = z.Outline()
    ol.NewOutline()
    for x, y in pts:
        ol.Append(MM(x), MM(y))
    board.Add(z)
    return z


def schematic_nets():
    """{(ref, pad): net name} from build/netlist.net, which kicad-cli exports from the schematic."""
    from sexpr import find, find_all, parse
    with open(os.path.join(BUILD, 'netlist.net')) as f:
        tree = parse(f.read())
    out = {}
    for net in find_all(find(tree, 'nets'), 'net'):
        name = str(find(net, 'name')[1])
        for node in find_all(net, 'node'):
            out[(str(find(node, 'ref')[1]), str(find(node, 'pin')[1]))] = name
    return out


def place():
    os.makedirs(BUILD, exist_ok=True)
    if os.path.exists(PCB):
        os.remove(PCB)
    board = pcbnew.NewBoard(PCB)
    board.SetCopperLayerCount(2)
    bds = board.GetDesignSettings()
    bds.SetBoardThickness(MM(1.6))
    bds.m_CopperEdgeClearance = MM(0.4)

    # Net names come from the schematic's own netlist, so the board and the schematic agree by name.
    pad_net = schematic_nets()
    nets = {}
    for n in sorted(set(pad_net.values())):
        ni = pcbnew.NETINFO_ITEM(board, n)
        board.Add(ni)
        nets[n] = ni

    for p in D.PARTS:
        fp = load_fp(p['fp'])
        fp.SetReference(p['ref'])
        fp.SetValue(p['value'])
        x, y, r = p['pcb']
        fp.SetPosition(P(x, y))
        fp.SetOrientationDegrees(r)
        fp.SetPath(pcbnew.KIID_PATH('/%s/%s' % (ROOT_UUID, uid('sym', p['ref'], 1))))
        fp.SetSheetname('/')
        fp.SetSheetfile(NAME + '.kicad_sch')
        if p.get('dnp'):
            fp.SetDNP(True)
        if not p.get('bom', True):
            fp.SetExcludedFromBOM(True)
            fp.SetExcludedFromPosFiles(True)
        seen = set()
        for pad in fp.Pads():
            num = pad.GetNumber()
            if not num:
                continue
            seen.add(num)
            net = pad_net.get((p['ref'], num))
            if net:
                pad.SetNet(nets[net])
            if (net or '').startswith('unconnected-'):
                pad.SetPinType('no_connect')
            if p['ref'] in D.SOLID_GND and net == 'GND':
                pad.SetLocalZoneConnection(pcbnew.ZONE_CONNECTION_FULL)
        missing = set(p['pins']) - seen
        if missing:
            raise SystemExit('%s: footprint %s has no pads %s' % (p['ref'], p['fp'], sorted(missing)))
        fp.Value().SetVisible(False)
        board.Add(fp)
        ref = fp.Reference()
        ref.SetTextSize(pcbnew.VECTOR2I(MM(0.8), MM(0.8)))
        ref.SetTextThickness(MM(0.12))
        if p['ref'] in D.REF_AT:
            at = D.REF_AT[p['ref']]
            if at is None:
                ref.SetVisible(False)
            else:
                ref.SetPosition(P(at[0], at[1]))
                ref.SetTextAngle(pcbnew.EDA_ANGLE(at[2], pcbnew.DEGREES_T))
        elif len(fp.Pads()) == 2 and ('Axial' in p['fp'] or 'Diode_THT' in p['fp']):
            a, b = [pad.GetPosition() for pad in fp.Pads()]
            ref.SetPosition(pcbnew.VECTOR2I((a.x + b.x) // 2, (a.y + b.y) // 2))
            ref.SetTextAngle(pcbnew.EDA_ANGLE(90 if a.x == b.x else 0, pcbnew.DEGREES_T))

    outline(board)
    w, h = D.BOARD_W, D.BOARD_H
    # Nothing but bare board under the Wi-Fi antenna at the far end of the FireBeetle.
    ax0 = D.FB_USB_EDGE_X + D.FB_LEN - D.ANTENNA_LEN
    ax1 = D.FB_USB_EDGE_X + D.FB_LEN + 1.0
    ay0 = D.FB_CENTRE_Y - D.ANTENNA_WID / 2
    ay1 = D.FB_CENTRE_Y + D.ANTENNA_WID / 2
    # The antenna sits about 11 mm above this board. No copper fill on either side and nothing at all
    # on the top side; thin tracks may cross on the bottom side, 12.6 mm below the antenna.
    box = [(ax0, ay0), (ax1, ay0), (ax1, ay1), (ax0, ay1)]
    zone(board, None, pcbnew.F_Cu, box, 'antenna: no copper', keepout=True)
    zone(board, None, pcbnew.B_Cu, box, 'antenna: no copper fill', keepout=True, tracks_ok=True)

    for (s, x, y, size, angle) in D.SILK:
        add_text(board, s, x, y, size, angle=angle)
    for (s, x, y, size) in D.SILK_BACK:
        add_text(board, s, x, y, size, layer=pcbnew.B_SilkS)

    def net_of(name):
        return nets[name] if name in nets else nets['/' + name]

    for (net, layer, width, pts) in D.POWER_TRACKS:
        for a, b in zip(pts, pts[1:]):
            t = pcbnew.PCB_TRACK(board)
            t.SetStart(P(*a))
            t.SetEnd(P(*b))
            t.SetWidth(MM(width))
            t.SetLayer(board.GetLayerID(layer))
            t.SetNet(net_of(net))
            t.SetLocked(True)
            board.Add(t)
    for (net, x, y) in D.POWER_VIAS:
        v = pcbnew.PCB_VIA(board)
        v.SetPosition(P(x, y))
        v.SetWidth(pcbnew.F_Cu, MM(1.0))
        v.SetDrill(MM(0.5))
        v.SetNet(net_of(net))
        v.SetLocked(True)
        board.Add(v)

    board.BuildListOfNets()
    pcbnew.SaveBoard(PCB, board)
    # The autorouter gets the board without the ground fills, so it joins every ground pin with a
    # real track. The fills go on afterwards as a bonus, not as the only path.
    board = pcbnew.LoadBoard(PCB)
    ok = pcbnew.ExportSpecctraDSN(board, os.path.join(BUILD, 'board.dsn'))
    full = [(0, 0), (w, 0), (w, h), (0, h)]
    zone(board, 'GND', pcbnew.F_Cu, full, 'GND top')
    zone(board, 'GND', pcbnew.B_Cu, full, 'GND bottom')
    pcbnew.SaveBoard(PCB, board)
    print('placed %d footprints, %d nets, dsn %s' % (len(D.PARTS), len(nets), ok))


def split_at_joints(board):
    """Where an autorouted track ends in the middle of a hand-drawn one, cut the hand-drawn track
    there, so both meet end to end (KiCad's dangling-track check wants that)."""
    tracks = [t for t in board.GetTracks() if t.GetClass() != 'PCB_VIA']
    ends = {}
    for t in tracks:
        for pt in (t.GetStart(), t.GetEnd()):
            ends.setdefault((t.GetNetCode(), t.GetLayer()), set()).add((pt.x, pt.y))
    for t in [t for t in tracks if t.IsLocked()]:
        a = pcbnew.VECTOR2I(int(t.GetStart().x), int(t.GetStart().y))
        b = pcbnew.VECTOR2I(int(t.GetEnd().x), int(t.GetEnd().y))
        length = ((b.x - a.x) ** 2 + (b.y - a.y) ** 2) ** 0.5
        if length == 0:
            continue
        cuts = []
        for (x, y) in ends.get((t.GetNetCode(), t.GetLayer()), ()):
            if (x, y) in ((a.x, a.y), (b.x, b.y)):
                continue
            along = ((x - a.x) * (b.x - a.x) + (y - a.y) * (b.y - a.y)) / length
            off = abs((x - a.x) * (b.y - a.y) - (y - a.y) * (b.x - a.x)) / length
            if 0 < along < length and off <= t.GetWidth() / 2:
                cuts.append((along, x, y))
        last = t
        for (_along, x, y) in sorted(cuts):
            # move the joint onto the centre line, then split
            px = int(round(a.x + (b.x - a.x) * _along / length))
            py = int(round(a.y + (b.y - a.y) * _along / length))
            for o in tracks:
                if o.GetNetCode() == t.GetNetCode() and o.GetLayer() == t.GetLayer() and not o.IsLocked():
                    if (o.GetStart().x, o.GetStart().y) == (x, y):
                        o.SetStart(pcbnew.VECTOR2I(px, py))
                    if (o.GetEnd().x, o.GetEnd().y) == (x, y):
                        o.SetEnd(pcbnew.VECTOR2I(px, py))
            ex, ey = int(last.GetEnd().x), int(last.GetEnd().y)
            rest = pcbnew.PCB_TRACK(board)
            rest.SetStart(pcbnew.VECTOR2I(px, py))
            rest.SetEnd(pcbnew.VECTOR2I(ex, ey))
            rest.SetWidth(t.GetWidth())
            rest.SetLayer(t.GetLayer())
            rest.SetNetCode(t.GetNetCode())
            rest.SetLocked(True)
            last.SetEnd(pcbnew.VECTOR2I(px, py))
            board.Add(rest)
            last = rest


def finish():
    board = pcbnew.LoadBoard(PCB)
    before = len(board.GetTracks())
    ok = pcbnew.ImportSpecctraSES(board, os.path.join(BUILD, 'board.ses'))
    split_at_joints(board)
    filler = pcbnew.ZONE_FILLER(board)
    filler.Fill(board.Zones())
    board.BuildConnectivity()
    pcbnew.SaveBoard(PCB, board)
    tracks = [t for t in board.GetTracks()]
    vias = [t for t in tracks if t.GetClass() == 'PCB_VIA']
    print('hand-drawn before import: %d' % before)
    print('imported: %s, %d track segments, %d vias, %d unrouted' % (ok, len(tracks) - len(vias), len(vias),
                                                                    board.GetConnectivity().GetUnconnectedCount(True)))


if __name__ == '__main__':
    {'place': place, 'finish': finish}[sys.argv[1]]()
