#!/usr/bin/env python3
"""Writes the schematic, the project's own symbol library and the KiCad project file from design.py.

Plain Python, no KiCad needed to run it, only KiCad's symbol libraries to copy the standard
symbols from (KICAD_SYMBOL_DIR, default /usr/share/kicad/symbols).

Pins join by net name: every pin gets a short wire with a label (or a power symbol) on its end.
"""
import json
import math
import os
import sys
import uuid

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import design as D  # noqa: E402
from sexpr import Q, dump, find, find_all, parse  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.normpath(os.path.join(HERE, '..'))
NAME = 'pico-bot-board'
SYMDIR = os.environ.get('KICAD_SYMBOL_DIR', '/usr/share/kicad/symbols')
NS = uuid.UUID('6f1f0c1e-7a57-4d0b-9c58-70696f626f74')
ROOT_UUID = str(uuid.uuid5(NS, 'root-sheet'))
STUB = 2.54


def uid(*key):
    return Q(str(uuid.uuid5(NS, '/'.join(str(k) for k in key))))


def num(v):
    return round(float(v), 4)


def font(size=1.27, hide=False, justify=None):
    e = ['effects', ['font', ['size', size, size]]]
    if justify:
        e.append(['justify'] + justify)
    if hide:
        e.append(['hide', 'yes'])
    return e


# --- symbols -----------------------------------------------------------------------------------
_lib_cache = {}


def lib_symbol(lib_id):
    """A library symbol as it has to appear inside a schematic: named Lib:Name, parents folded in."""
    lib, name = lib_id.split(':')
    if lib == 'picobot':
        return box_symbol(name, lib_id)
    if lib not in _lib_cache:
        with open(os.path.join(SYMDIR, lib + '.kicad_sym')) as f:
            _lib_cache[lib] = {s[1]: s for s in find_all(parse(f.read()), 'symbol')}
    sym = _lib_cache[lib][name]
    ext = find(sym, 'extends')
    if ext is not None:
        parent = _lib_cache[lib][ext[1]]
        merged = [c for c in parent if not (isinstance(c, list) and c[0] == 'property')]
        props = {p[1]: p for p in find_all(parent, 'property')}
        props.update({p[1]: p for p in find_all(sym, 'property')})
        out = []
        for c in merged:
            if isinstance(c, list) and c[0] == 'symbol':
                c = [c[0], Q(name + c[1][len(ext[1]):])] + c[2:]
            out.append(c)
        first_sub = next(i for i, c in enumerate(out) if isinstance(c, list) and c[0] == 'symbol')
        out[first_sub:first_sub] = list(props.values())
        sym = out
    return ['symbol', Q(lib_id)] + list(sym[2:])


def box_symbol(name, lib_id):
    spec = D.CUSTOM_SYMBOLS[name]
    left = spec.get('left', [])
    right = spec.get('right', [])
    rows = max(len(left), len(right))
    w = spec['width']
    top = 2.54 * math.ceil((rows - 1) / 2)
    y_top = top + 2.54
    y_bot = top - 2.54 * (rows - 1) - 2.54
    body = ['symbol', Q(name + '_1_1'),
            ['rectangle', ['start', num(-w / 2), num(y_top)], ['end', num(w / 2), num(y_bot)],
             ['stroke', ['width', 0.254], ['type', 'default']], ['fill', ['type', 'background']]]]
    for side, pins in (('L', left), ('R', right)):
        for i, (number, pname, kind) in enumerate(pins):
            x = -w / 2 - 2.54 if side == 'L' else w / 2 + 2.54
            body.append(['pin', kind, 'line', ['at', num(x), num(top - 2.54 * i), 0 if side == 'L' else 180],
                         ['length', 2.54],
                         ['name', Q(pname), font()], ['number', Q(number), font()]])
    return ['symbol', Q(lib_id),
            ['pin_names', ['offset', 1.016]],
            ['exclude_from_sim', 'no'], ['in_bom', 'yes'], ['on_board', 'yes'],
            ['property', Q('Reference'), Q(spec['ref']), ['at', num(-w / 2), num(y_top + 1.27), 0], font(justify=['left'])],
            ['property', Q('Value'), Q(name), ['at', num(-w / 2), num(y_bot - 1.27), 0], font(justify=['left'])],
            ['property', Q('Footprint'), Q(''), ['at', 0, 0, 0], font(hide=True)],
            ['property', Q('Datasheet'), Q(''), ['at', 0, 0, 0], font(hide=True)],
            ['property', Q('Description'), Q(spec['desc']), ['at', 0, 0, 0], font(hide=True)],
            body]


def symbol_pins(sym):
    """[(unit, number, x, y, angle, hidden)] in symbol coordinates (y up)."""
    out = []
    for sub in find_all(sym, 'symbol'):
        unit = int(sub[1].rsplit('_', 2)[1])
        for p in find_all(sub, 'pin'):
            at = find(p, 'at')
            out.append((unit, str(find(p, 'number')[1]), float(at[1]), float(at[2]), float(at[3]) if len(at) > 3 else 0.0,
                        find(p, 'hide') is not None))
    return out


def rot(x, y, deg):
    r = math.radians(deg)
    return (x * math.cos(r) - y * math.sin(r), x * math.sin(r) + y * math.cos(r))


def to_sheet(X, Y, r, x, y):
    rx, ry = rot(x, y, r)
    return (num(X + rx), num(Y - ry))


# --- sheet items ---------------------------------------------------------------------------------
class Sheet:
    def __init__(self):
        self.items = []
        self.libs = {}
        self.seen = set()
        self.pwr = 0
        self.named = set()
        self.connected = {}  # net -> [(ref, pin)]
        self.pin_at = {}     # (ref, pin) -> (point, outward direction, net)
        self.wired = set()   # pins joined by a drawn wire, which get no label of their own
        for chain in D.SCH_WIRES:
            for el in chain:
                if isinstance(el, str):
                    ref, pin = el.split('.')
                    self.wired.add((ref, pin))

    def use(self, lib_id):
        if lib_id not in self.libs:
            self.libs[lib_id] = lib_symbol(lib_id)
        return self.libs[lib_id]

    def wire(self, a, b):
        key = ('w', a, b)
        if a == b or key in self.seen:
            return
        self.seen.add(key)
        self.items.append(['wire', ['pts', ['xy', a[0], a[1]], ['xy', b[0], b[1]]],
                           ['stroke', ['width', 0], ['type', 'default']], uid_item('wire', a, b)])

    def label(self, net, at, direction):
        key = ('l', net, at)
        if key in self.seen:
            return
        self.seen.add(key)
        dx, dy = direction
        if dx < 0:
            ang, just = 180, ['right', 'bottom']
        elif dx > 0:
            ang, just = 0, ['left', 'bottom']
        elif dy < 0:
            ang, just = 90, ['left', 'bottom']
        else:
            ang, just = 270, ['right', 'bottom']
        self.items.append(['label', Q(net), ['at', at[0], at[1], ang], font(justify=just), uid_item('label', net, at)])

    def junction(self, at):
        key = ('j', at)
        if key in self.seen:
            return
        self.seen.add(key)
        self.items.append(['junction', ['at', at[0], at[1]], ['diameter', 0], ['color', 0, 0, 0, 0], uid_item('junction', at)])

    def chain(self, chain):
        """A drawn wire through pins ('R1.2') and free points ((x, y)). A free point at either end
        gets the net's label."""
        pts = []
        net = None
        for el in chain:
            if isinstance(el, str):
                ref, pin = el.split('.')
                at, _d, n = self.pin_at[(ref, pin)]
                net = net or n
                assert n == net, 'wire %s joins %s and %s' % (chain, net, n)
                pts.append(at)
            else:
                pts.append((num(el[0]), num(el[1])))
        for a, b in zip(pts, pts[1:]):
            if a[0] != b[0] and a[1] != b[1]:
                mid = (b[0], a[1])
                self.wire(a, mid)
                self.wire(mid, b)
            else:
                self.wire(a, b)
        for i in (0, -1):
            if not isinstance(chain[i], str):
                other = pts[1] if i == 0 else pts[-2]
                here = pts[i]
                d = (0 if here[0] == other[0] else (1 if here[0] > other[0] else -1),
                     0 if here[1] == other[1] else (1 if here[1] > other[1] else -1))
                if net in D.POWER_NETS:
                    self.power(net, here, d)
                else:
                    self.label(net, here, d)
        if net not in D.POWER_NETS and net not in self.named and all(isinstance(e, str) for e in chain) and pts[0] != pts[-1]:
            self.named.add(net)
            a, b = pts[0], pts[1]
            self.label(net, a, (0, -1) if a[1] == b[1] else (1, 0))
        if net not in D.POWER_NETS and not all(isinstance(e, str) for e in chain):
            self.named.add(net)

    def no_connect(self, at):
        self.items.append(['no_connect', ['at', at[0], at[1]], uid_item('nc', at)])

    def power(self, net, at, direction):
        key = ('p', net, at)
        if key in self.seen:
            return
        self.seen.add(key)
        self.pwr += 1
        lib_id = 'power:' + net
        self.use(lib_id)
        dy = direction[1]
        upside = (net == 'GND' and dy < 0) or (net != 'GND' and dy > 0)
        self.instance('#PWR%02d' % self.pwr, net, lib_id, at[0], at[1], 180 if upside else 0, power=True)

    def flag(self, net, x, y):
        self.pwr += 1
        self.use('power:PWR_FLAG')
        self.instance('#FLG%02d' % self.pwr, 'PWR_FLAG', 'power:PWR_FLAG', x, y, 0, power=True)
        if net in D.POWER_NETS:
            self.wire((x, y), (num(x + 2.54), y))
            self.power(net, (num(x + 2.54), y), (0, 1 if net == 'GND' else -1))
        else:
            self.wire((x, y), (num(x + 2.54), y))
            self.label(net, (num(x + 2.54), y), (1, 0))

    def text(self, x, y, s, size):
        self.items.append(['text', Q(s), ['exclude_from_sim', 'no'], ['at', x, y, 0],
                           ['effects', ['font', ['size', size, size]] + ([['bold', 'yes']] if size > 2 else []),
                            ['justify', 'left', 'bottom']], uid_item('text', x, y)])

    def instance(self, ref, value, lib_id, X, Y, r, unit=1, footprint='', power=False, dnp=False, in_bom=True, extra=None, text=None):
        sym = self.libs[lib_id]
        props = {p[1]: p for p in find_all(sym, 'property')}

        ends = [to_sheet(X, Y, r, x, y) for (u, _n, x, y, _a, _h) in symbol_pins(sym) if u in (0, unit)]
        two_pin = lib_id.startswith('Device:') and len(ends) == 2
        where = dict(text or {})
        if two_pin and not text:
            if ends[0][0] == ends[1][0]:   # stands upright on the sheet
                where = {'Reference': (2.54, -1.27, 'left'), 'Value': (2.54, 1.27, 'left')}
            else:
                where = {'Reference': (0, -2.54, None), 'Value': (0, 3.81, None)}

        def prop(name, val, hide=None):
            src = props.get(name)
            at = find(src, 'at') if src else ['at', 0, 0, 0]
            px, py = to_sheet(X, Y, r, float(at[1]), float(at[2]))
            eff = find(src, 'effects') if src else font(hide=True)
            hidden = (find(eff, 'hide') is not None) if hide is None else hide
            just = find(eff, 'justify')
            just = list(just[1:]) if just and r == 0 else None
            if name in where:
                dx, dy, j = where[name]
                px, py, just = num(X + dx), num(Y + dy), ([j] if j else None)
            # KiCad turns a symbol's text with the symbol; undo that so the text always reads left to right.
            ang = 90 if r in (90, 270) else 0
            if just and r in (90, 180):
                just = [{'left': 'right', 'right': 'left'}.get(j, j) for j in just]
            e = font(hide=hidden, justify=just)
            return ['property', Q(name), Q(val), ['at', px, py, ang], e]

        inst = ['symbol', ['lib_id', Q(lib_id)], ['at', X, Y, r], ['unit', unit],
                ['exclude_from_sim', 'no'], ['in_bom', 'yes' if in_bom and not power else 'no'], ['on_board', 'yes'],
                ['dnp', 'yes' if dnp else 'no'], uid_item('sym', ref, unit),
                prop('Reference', ref, hide=True if power else None),
                prop('Value', value, hide=True if value == 'PWR_FLAG' else None),
                prop('Footprint', footprint, hide=True),
                prop('Datasheet', '', hide=True),
                prop('Description', str(props['Description'][2]) if 'Description' in props else '', hide=True)]
        for k, v in (extra or {}).items():
            inst.append(['property', Q(k), Q(v), ['at', X, Y, 0], font(hide=True)])
        for (u, number, _x, _y, _a, _h) in symbol_pins(sym):
            if u in (0, unit):
                inst.append(['pin', Q(number), uid_item('pin', ref, number)])
        inst.append(['instances', ['project', Q(NAME), ['path', Q('/' + ROOT_UUID), ['reference', Q(ref)], ['unit', unit]]]])
        self.items.append(inst)

    def place(self, p):
        sym = self.use(p['sym'])
        pins = symbol_pins(sym)
        units = p['sch'] if isinstance(p['sch'], dict) else {1: p['sch']}
        extra = {}
        if p.get('buy'):
            extra['Buy'] = p['buy']
        top_y = max([y for (_u, _n, _x, y, _a, _h) in pins] or [0])
        for unit, (X, Y, r) in units.items():
            self.instance(p['ref'], p['value'], p['sym'], X, Y, r, unit=unit, footprint=p['fp'], dnp=p.get('dnp', False),
                          in_bom=p.get('bom', True), extra=extra, text=p.get('text'))
            for (u, number, x, y, a, hidden) in pins:
                if u not in (0, unit):
                    continue
                end = to_sheet(X, Y, r, x, y)
                ox, oy = rot(-math.cos(math.radians(a)), -math.sin(math.radians(a)), r)
                direction = (round(ox), round(-oy))
                net = p['pins'].get(number)
                if net is None:
                    if number in p['pins']:
                        self.no_connect(end)
                    continue
                self.connected.setdefault(net, []).append((p['ref'], number))
                self.pin_at[(p['ref'], number)] = (end, direction, net)
                if (p['ref'], number) in self.wired:
                    continue
                length = STUB
                if p['sym'].startswith('picobot:') and net in D.POWER_NETS:
                    # Boxes have a pin every 2.54 mm: push the power symbols out past the labels.
                    length = 17.78 if net == 'GND' else (2.54 if direction[1] == 0 and y == top_y else 20.32)
                    if p['ref'] == 'U1' and net != 'GND':
                        length = 5.08
                far = (num(end[0] + length * direction[0]), num(end[1] + length * direction[1]))
                self.wire(end, far)
                if net in D.POWER_NETS:
                    self.power(net, far, direction)
                else:
                    self.label(net, far, direction)


_n = [0]


def uid_item(*key):
    return ['uuid', uid(*key)]


def build():
    sh = Sheet()
    for p in D.PARTS:
        sh.place(p)
    for chain in D.SCH_WIRES:
        sh.chain(chain)
    ends = {}
    for it in sh.items:
        if it[0] == 'wire':
            for xy in it[1][1:]:
                ends[(xy[1], xy[2])] = ends.get((xy[1], xy[2]), 0) + 1
    for pt, n in ends.items():
        if n >= 3 or (n >= 2 and any(v[0] == pt for v in sh.pin_at.values()) and n + 1 >= 3):
            sh.junction(pt)
    for net, x, y in D.PWR_FLAGS:
        sh.flag(net, x, y)
    for x, y, s, size in D.SCH_NOTES:
        sh.text(x, y, s, size)
    doc = ['kicad_sch', ['version', '20250114'], ['generator', Q('pico-bot-gen')], ['generator_version', Q('9.0')],
           ['uuid', Q(ROOT_UUID)], ['paper', Q('A3')],
           ['title_block', ['title', Q(D.TITLE)], ['rev', Q(D.REV)], ['company', Q('pico-bot, open hardware (CERN-OHL-P v2)')],
            ['comment', 1, Q('Not built or tested yet. Check hardware/README.md before ordering.')]],
           ['lib_symbols'] + [sh.libs[k] for k in sorted(sh.libs)]]
    doc += sh.items
    doc.append(['sheet_instances', ['path', Q('/'), ['page', Q('1')]]])
    doc.append(['embedded_fonts', 'no'])
    return sh, doc


def write_symbol_lib():
    lib = ['kicad_symbol_lib', ['version', '20241209'], ['generator', Q('pico-bot-gen')], ['generator_version', Q('9.0')]]
    for name in D.CUSTOM_SYMBOLS:
        s = box_symbol(name, 'picobot:' + name)
        lib.append(['symbol', Q(name)] + s[2:])
    os.makedirs(os.path.join(OUT, 'lib'), exist_ok=True)
    with open(os.path.join(OUT, 'lib', 'picobot.kicad_sym'), 'w') as f:
        f.write(dump(lib) + '\n')


def write_project():
    classes = [{
        'name': 'Default', 'clearance': D.CLASS_CLEARANCE['Default'], 'track_width': D.CLASS_WIDTH['Default'],
        'via_diameter': 0.8, 'via_drill': 0.4, 'microvia_diameter': 0.3, 'microvia_drill': 0.1,
        'diff_pair_gap': 0.25, 'diff_pair_via_gap': 0.25, 'diff_pair_width': 0.2,
        'bus_width': 12, 'wire_width': 6, 'line_style': 0, 'priority': 2147483647,
        'pcb_color': 'rgba(0, 0, 0, 0.000)', 'schematic_color': 'rgba(0, 0, 0, 0.000)',
    }]
    for i, cname in enumerate(c for c in D.CLASS_WIDTH if c != 'Default'):
        classes.append({'name': cname, 'clearance': D.CLASS_CLEARANCE[cname], 'track_width': D.CLASS_WIDTH[cname],
                        'via_diameter': 1.0 if D.CLASS_WIDTH[cname] >= 0.8 else 0.8, 'via_drill': 0.5 if D.CLASS_WIDTH[cname] >= 0.8 else 0.4,
                        'priority': i, 'pcb_color': 'rgba(0, 0, 0, 0.000)', 'schematic_color': 'rgba(0, 0, 0, 0.000)'})
    pro = {
        'board': {
            'design_settings': {
                'defaults': {},
                'rules': {
                    'min_clearance': 0.2, 'min_track_width': 0.25, 'min_via_diameter': 0.7, 'min_through_hole_diameter': 0.3,
                    'min_via_annular_width': 0.15, 'min_copper_edge_clearance': 0.4, 'min_hole_clearance': 0.25,
                    'min_hole_to_hole': 0.5, 'min_resolved_spokes': 1, 'min_silk_clearance': 0.0, 'min_text_height': 0.8, 'min_text_thickness': 0.12,
                    'solder_mask_to_copper_clearance': 0.0,
                },
                'rule_severities': {
                    'lib_footprint_issues': 'ignore', 'lib_footprint_mismatch': 'ignore',
                    'silk_overlap': 'ignore', 'silk_over_copper': 'ignore', 'silk_edge_clearance': 'ignore',
                    'starved_thermal': 'warning',
                },
                'track_widths': [0.0, 0.3, 0.6, 0.8, 1.2, 1.6],
                'via_dimensions': [{'diameter': 0.0, 'drill': 0.0}, {'diameter': 0.8, 'drill': 0.4}, {'diameter': 1.0, 'drill': 0.5}],
            },
        },
        'libraries': {'pinned_footprint_libs': ['picobot'], 'pinned_symbol_libs': ['picobot']},
        'meta': {'filename': NAME + '.kicad_pro', 'version': 3},
        'net_settings': {
            'classes': classes,
            'meta': {'version': 4},
            'net_colors': None,
            'netclass_assignments': None,
            'netclass_patterns': [{'netclass': c, 'pattern': n if n in D.POWER_NETS else '/' + n} for n, c in D.NET_CLASS.items()],
        },
        'schematic': {'legacy_lib_dir': '', 'legacy_lib_list': []},
        'sheets': [[ROOT_UUID, 'Root']],
        'text_variables': {},
    }
    with open(os.path.join(OUT, NAME + '.kicad_pro'), 'w') as f:
        json.dump(pro, f, indent=2)
        f.write('\n')
    with open(os.path.join(OUT, 'sym-lib-table'), 'w') as f:
        f.write('(sym_lib_table\n\t(version 7)\n\t(lib (name "picobot")(type "KiCad")(uri "${KIPRJMOD}/lib/picobot.kicad_sym")(options "")(descr "pico-bot body board symbols"))\n)\n')
    with open(os.path.join(OUT, 'fp-lib-table'), 'w') as f:
        f.write('(fp_lib_table\n\t(version 7)\n\t(lib (name "picobot")(type "KiCad")(uri "${KIPRJMOD}/lib/picobot.pretty")(options "")(descr "pico-bot body board footprints"))\n)\n')


if __name__ == '__main__':
    sheet, doc = build()
    with open(os.path.join(OUT, NAME + '.kicad_sch'), 'w') as f:
        f.write(dump(doc) + '\n')
    write_symbol_lib()
    write_project()
    print('schematic: %d parts, %d nets' % (len(D.PARTS), len(sheet.connected)))
