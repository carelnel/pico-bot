#!/usr/bin/env python3
"""Writes the two footprints that KiCad's own library doesn't have: the FireBeetle in its socket
strips and the amplifier breakout. Sizes come from design.py."""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import design as D  # noqa: E402

OUT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'lib', 'picobot.pretty'))


def line(x1, y1, x2, y2, layer, w=0.12):
    return '\t(fp_line (start %.3f %.3f) (end %.3f %.3f) (stroke (width %.2f) (type solid)) (layer "%s"))' % (x1, y1, x2, y2, w, layer)


def rect(x1, y1, x2, y2, layer, w=0.12):
    return '\t(fp_rect (start %.3f %.3f) (end %.3f %.3f) (stroke (width %.2f) (type solid)) (fill no) (layer "%s"))' % (x1, y1, x2, y2, w, layer)


def text(kind, s, x, y, layer, size=1.0, hide=False, angle=0):
    if kind in ('Reference', 'Value'):
        head = '\t(property "%s" "%s" (at %.3f %.3f %d) (layer "%s")%s' % (kind, s, x, y, angle, layer, ' (hide yes)' if hide else '')
    else:
        head = '\t(fp_text user "%s" (at %.3f %.3f %d) (layer "%s")' % (s, x, y, angle, layer)
    return head + ' (effects (font (size %.2f %.2f) (thickness %.2f))))' % (size, size, size * 0.15)


def pad(name, x, y, size=1.7, drill=1.0, square=False):
    return '\t(pad "%s" thru_hole %s (at %.3f %.3f) (size %.2f %.2f) (drill %.2f) (layers "*.Cu" "*.Mask"))' % (
        name, 'rect' if square else 'circle', x, y, size, size, drill)


def footprint(name, descr, body):
    return '\n'.join(['(footprint "%s"' % name, '\t(version 20241229)', '\t(generator "pico-bot-gen")', '\t(layer "F.Cu")',
                      '\t(descr "%s")' % descr, '\t(attr through_hole)'] + body + [')', ''])


def firebeetle():
    usb = -D.FB_L1_FROM_USB_EDGE            # x of the FireBeetle's USB-C edge
    far = usb + D.FB_LEN
    edge = (D.FB_WID - D.FB_ROW_SPACING) / 2  # pin row to the long edge
    top = -D.FB_ROW_SPACING - edge
    bot = edge
    roff = D.FB_R1_PIN_OFFSET * 2.54
    b = [text('Reference', 'REF**', usb + 12, top + 3.2, 'F.SilkS', 1.0),
         text('Value', 'FireBeetle2_ESP32S3', usb + 30, -D.FB_ROW_SPACING / 2, 'F.Fab', 1.0)]
    # outline of the FireBeetle itself and its USB-C plug
    b.append(rect(usb, top, far, bot, 'F.Fab', 0.1))
    over = max(0.0, -D.FB_USB_EDGE_X)       # how far the USB-C end hangs over the carrier board's edge
    marks = [(far, top, far - 3, top), (far, top, far, top + 3), (far, bot, far - 3, bot), (far, bot, far, bot - 3)]
    if over == 0:
        marks += [(usb, top, usb + 3, top), (usb, top, usb, top + 3), (usb, bot, usb + 3, bot), (usb, bot, usb, bot - 3)]
    for (x1, y1, x2, y2) in marks:
        b.append(line(x1, y1, x2, y2, 'F.SilkS', 0.15))
    mid = -D.FB_ROW_SPACING / 2
    b.append(rect(usb, mid - 4.5, usb + 7.3, mid + 4.5, 'F.Fab', 0.1))
    b.append(text('user', 'USB-C', usb + over + 1.5, mid, 'F.SilkS', 1.0, angle=90))
    b.append(text('user', 'antenna', far - 1.6, mid, 'F.SilkS', 0.8, angle=90))
    # socket strips: silk box, courtyard only around the strips so low parts may sit under the module
    n_l, n_r = len(D.FB_LEFT), len(D.FB_RIGHT)
    b.append(rect(-1.33, -1.33, (n_l - 1) * 2.54 + 1.33, 1.33, 'F.SilkS'))
    b.append(rect(roff - 1.33, -D.FB_ROW_SPACING - 1.33, roff + (n_r - 1) * 2.54 + 1.33, -D.FB_ROW_SPACING + 1.33, 'F.SilkS'))
    b.append(rect(-1.8, -1.8, (n_l - 1) * 2.54 + 1.8, 1.8, 'F.CrtYd', 0.05))
    b.append(rect(roff - 1.8, -D.FB_ROW_SPACING - 1.8, roff + (n_r - 1) * 2.54 + 1.8, -D.FB_ROW_SPACING + 1.8, 'F.CrtYd', 0.05))
    for i, (gpio, name) in enumerate(D.FB_LEFT):
        b.append(pad('L%d' % (i + 1), i * 2.54, 0, square=(i == 0)))
        b.append(text('user', name if gpio is None else '%d' % gpio, i * 2.54, 2.73, 'F.SilkS', 0.8, angle=90))
    for i, (gpio, name) in enumerate(D.FB_RIGHT):
        b.append(pad('R%d' % (i + 1), roff + i * 2.54, -D.FB_ROW_SPACING, square=(i == 0)))
        b.append(text('user', name if gpio is None else '%d' % gpio, roff + i * 2.54, -D.FB_ROW_SPACING + 2.1, 'F.SilkS', 0.8, angle=90))
    return footprint('FireBeetle2_ESP32S3_Sockets',
                     'DFRobot FireBeetle 2 ESP32-S3 (DFR0975) in 1x18 and 1x14 female header strips. Origin: the RST pin.', b)


def amp():
    # Adafruit 3006 board file: 17.78 x 19.05 mm, 7-pin row 2.54 mm in from one edge, speaker
    # terminal holes 3.5 mm apart and 12.954 mm from the pin row.
    b = [text('Reference', 'REF**', 7.62, -7.6, 'F.SilkS', 1.0),
         text('Value', 'MAX98357A', 7.62, -5.5, 'F.Fab', 1.0)]
    b.append(rect(-1.27, -16.51, 16.51, 2.54, 'F.SilkS'))
    b.append(rect(-1.27, -16.51, 16.51, 2.54, 'F.Fab', 0.1))
    b.append(rect(-1.8, -1.8, 17.04, 1.8, 'F.CrtYd', 0.05))
    b.append(rect(4.4, -14.4, 10.75, -11.5, 'F.CrtYd', 0.05))
    for i, name in enumerate(['LRC', 'BCLK', 'DIN', 'GAIN', 'SD', 'GND', 'VIN']):
        b.append(pad(str(i + 1), i * 2.54, 0, square=(i == 0)))
        b.append(text('user', name, i * 2.54, -3.4, 'F.SilkS', 0.8, angle=90))
    b.append(pad('8', 5.82, -12.954, size=1.9, drill=1.1))
    b.append(pad('9', 9.32, -12.954, size=1.9, drill=1.1))
    b.append(text('user', '-', 4.0, -12.954, 'F.SilkS', 1.0))
    b.append(text('user', '+', 11.2, -12.954, 'F.SilkS', 1.0))
    return footprint('MAX98357A_Breakout_Socket',
                     'MAX98357A breakout (Adafruit 3006 layout) on a 1x7 socket strip, plus two pins for its speaker holes. Origin: LRC.', b)


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    for name, body in (('FireBeetle2_ESP32S3_Sockets', firebeetle()), ('MAX98357A_Breakout_Socket', amp())):
        with open(os.path.join(OUT, name + '.kicad_mod'), 'w') as f:
            f.write(body)
    print('footprints written to', OUT)
