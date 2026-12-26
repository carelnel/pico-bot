# The internet speed test on the robot's face: a dial with a needle, a ring of dots that fills up to
# the speed, and the number underneath, then a card with the result.
# The server does the measuring (this chip's Wi-Fi is far slower than a home line) and sends how it
# is going down one connection that stays open: "down 245.3 40", "up 38.1 75", "done 245.3 38.1 12".
# Only loaded while a test runs, and drawn in small pieces, like the rest of the face.
import framebuf
import math
import random
import time
from array import array

try:
    import asyncio
except ImportError:
    import uasyncio as asyncio

import net
from gc9a01 import mix, rgb565

# The speeds marked round the dial, evenly spaced (shared/speedtest.ts has the same list).
MARKS = (0, 5, 10, 25, 50, 100, 250, 500, 1000)
DOTS = 37
R_DOTS, R_LABELS, NEEDLE = 110, 90, 62
# Arrows running down and up the chest while it downloads and uploads.
_ARROW = (0x18, 0x18, 0x18, 0x18, 0x7E, 0x3C, 0x18, 0x00)


def amount(mbps):
    """How far round the dial a speed is, 0 to 1."""
    if mbps <= 0:
        return 0.0
    last = len(MARKS) - 1
    for i in range(1, last + 1):
        if mbps <= MARKS[i]:
            return (i - 1 + (mbps - MARKS[i - 1]) / (MARKS[i] - MARKS[i - 1])) / last
    return 1.0


def figure(mbps):
    """A speed as shown: ('8.4', 'MBPS'), ('245', 'MBPS'), ('1.2', 'GBPS')."""
    if mbps >= 995:
        return '%.1f' % (mbps / 1000), 'GBPS'
    return ('%d' % int(mbps + 0.5) if mbps >= 99.5 else '%.1f' % mbps), 'MBPS'


def arrows(up):
    """Eight frames of an arrow travelling down (or up) the chest, as the hex the chest plays."""
    rows = tuple(_ARROW[7 - r] for r in range(8)) if up else _ARROW
    out = ''
    for shift in range(8):
        k = -shift if up else shift
        out += ''.join('%02x' % rows[(r - k) % 8] for r in range(8))
    return out


class Gauge:
    name = 'speed'

    def __init__(self, face):
        self.f = face
        self.phase = 'wait'         # wait, find, ping, down, up, done, fail
        self.ping = -1              # milliseconds, while the ping is shown (-1: still being measured)
        self._pulse = 0
        self.mbps = 0.0
        self.target = 0.0           # where the needle is heading, 0 to 1
        self.at = 0.0               # where it is
        self.result = None          # (down, up, ping) once the test is over
        self.fresh = True           # the whole screen needs drawing
        self._lit = None
        self._tip = None
        self._shown = None

    def take(self, parts):
        """One line from the server, split into words."""
        kind = parts[0]
        if kind in ('down', 'up'):
            self.phase = kind
            self.mbps = float(parts[1])
            self.target = amount(self.mbps)
        elif kind == 'done':
            self.phase = kind
            self.result = (float(parts[1]), float(parts[2]), int(parts[3]))
            self.fresh = True
        elif kind in ('wait', 'find', 'fail', 'ping'):
            self.phase = kind
            self.mbps = self.target = 0.0
            self.ping = int(parts[1]) if kind == 'ping' and len(parts) > 1 else -1

    # --- drawing --------------------------------------------------------------------------

    def _text(self, text, cx, y, scale, color, box=0):
        """Blocky text centred on cx. `box` is the width to clear around it, for text that changes."""
        f = self.f
        tw = len(text) * 8
        w, h = max(box, tw * scale), 8 * scale
        mono = bytearray(tw)
        small = framebuf.FrameBuffer(mono, tw, 8, framebuf.MONO_HLSB)
        small.text(text, 0, 0, 1)
        fb = framebuf.FrameBuffer(f.buf, w, h, framebuf.RGB565)
        fb.fill(f.bg)
        x0 = (w - tw * scale) // 2
        for py in range(8):
            for px in range(tw):
                if small.pixel(px, py):
                    fb.fill_rect(x0 + px * scale, py * scale, scale, scale, color)
        f.d.blit(f.buf, cx - w // 2, y, w, h)

    def _colors(self):
        f = self.f
        dim = rgb565(mix(f.bg_hex, f.fg_hex, 0.22))
        soft = rgb565(mix(f.bg_hex, f.fg_hex, 0.5))
        return dim, soft, (f.accent if self.phase == 'up' else f.white if self.phase == 'ping' else f.fg)

    def tick(self):
        """Called many times a second by the face: moves the needle a step and redraws what changed."""
        f = self.f
        dim, soft, color = self._colors()
        if self.fresh:
            self.fresh = False
            f.d.fill(f.bg)
            self._lit = self._tip = self._shown = None
            if self.result:
                self._card(dim, soft)
                return
            for i in range(1, len(MARKS) - 1):
                a = math.radians(135 + 270 * i / (len(MARKS) - 1))
                self._text(str(MARKS[i]), 120 + int(R_LABELS * math.cos(a)), 116 + int(R_LABELS * math.sin(a)), 1, soft)
        if self.result:
            return
        # The needle eases towards the speed, never in jumps, and quivers a little while it measures.
        step = max(-0.04, min(0.04, (self.target - self.at) * 0.3))
        self.at = self.target if abs(step) < 0.001 else self.at + step
        a = self.at
        if self.phase in ('down', 'up') and a > 0.02:
            a += (random.random() - 0.5) * 0.01
        a = max(0.0, min(1.0, a))
        lit = (int(a * DOTS + 0.5), color)
        if self.phase == 'ping':
            # The ping: one dot runs round the ring, like a knock going out and coming back.
            self._pulse += 1
            lit = ('ping', (self._pulse // 2) % DOTS)
            if lit != self._lit:
                was = self._lit[1] if self._lit and self._lit[0] == 'ping' else None
                for i in ([lit[1]] if self._lit is not None else list(range(DOTS))) + ([was] if was is not None else []):
                    t = math.radians(135 + 270 * i / (DOTS - 1))
                    f._dot(120 + int(R_DOTS * math.cos(t)), 120 + int(R_DOTS * math.sin(t)), color if i == lit[1] else dim)
                self._lit = lit
        elif self._lit and self._lit[0] == 'ping':
            t = math.radians(135 + 270 * self._lit[1] / (DOTS - 1))
            f._dot(120 + int(R_DOTS * math.cos(t)), 120 + int(R_DOTS * math.sin(t)), dim)
            self._lit = (0, color)
        elif lit != self._lit:
            was, was_color = self._lit or (-1, None)
            for i in range(DOTS):
                on = i < lit[0]
                if was >= 0 and on == (i < was) and (not on or color == was_color):
                    continue
                t = math.radians(135 + 270 * i / (DOTS - 1))
                f._dot(120 + int(R_DOTS * math.cos(t)), 120 + int(R_DOTS * math.sin(t)), color if on else dim)
            self._lit = lit
        self._needle(a, color)
        text, unit = figure(self.mbps)
        label = {'wait': 'GET READY', 'find': 'GET READY', 'ping': 'MS PING', 'down': unit + ' DOWN', 'up': unit + ' UP'}.get(self.phase, '')
        if self.phase == 'ping':
            text = str(self.ping) if self.ping >= 0 else '--'
        elif self.phase not in ('down', 'up'):
            text = '0'
        if (text, label, color) != self._shown:
            was = self._shown or (None, None, None)
            if (text, color) != (was[0], was[2]):
                self._text(text, 120, 168, 4, color, 128)
            if label != was[1]:
                self._text(label, 120, 206, 1, soft, 88)
            self._shown = (text, label, color)

    def _needle(self, a, color):
        t = math.radians(135 + 270 * a)
        c, s = math.cos(t), math.sin(t)
        tip = (int(120 + NEEDLE * c), int(120 + NEEDLE * s))
        if (tip, color) == self._tip:
            return
        f = self.f
        old = self._tip[0] if self._tip else tip
        # Only the patch that holds the needle before and after is redrawn, in strips that fit the scratch buffer.
        x0, x1 = min(old[0], tip[0], 106) - 4, max(old[0], tip[0], 134) + 4
        y0, y1 = min(old[1], tip[1], 106) - 4, max(old[1], tip[1], 134) + 4
        w = x1 - x0
        pts = ((120 - 5 * s, 120 + 5 * c), (tip[0] - s, tip[1] + c), (tip[0] + s, tip[1] - c), (120 + 5 * s, 120 - 5 * c), (120 - 12 * c, 120 - 12 * s))
        rows = len(f.buf) // (2 * w)
        y = y0
        while y < y1:
            n = min(rows, y1 - y)
            fb = framebuf.FrameBuffer(f.buf, w, n, framebuf.RGB565)
            fb.fill(f.bg)
            flat = array('h')
            for px, py in pts:
                flat.append(int(px + 0.5) - x0)
                flat.append(int(py + 0.5) - y)
            fb.poly(0, 0, flat, f.white, True)
            fb.ellipse(120 - x0, 120 - y, 7, 7, color, True)
            fb.ellipse(120 - x0, 120 - y, 3, 3, f.bg, True)
            f.d.blit(f.buf, x0, y, w, n)
            y += n
        self._tip = (tip, color)

    def _card(self, dim, soft):
        """The result: download big, upload under it, the ping at the bottom, inside the filled ring."""
        f = self.f
        down, up, ping = self.result
        lit = int(amount(down) * DOTS + 0.5)
        for i in range(DOTS):
            t = math.radians(135 + 270 * i / (DOTS - 1))
            f._dot(120 + int(R_DOTS * math.cos(t)), 120 + int(R_DOTS * math.sin(t)), f.fg if i < lit else dim)
        text, unit = figure(down)
        self._text(unit + ' DOWN', 120, 40, 1, soft)
        self._text(text, 120, 54, 5, f.fg)
        text, unit = figure(up)
        self._text(unit + ' UP', 120, 112, 1, soft)
        self._text(text, 120, 126, 4, f.accent)
        if ping >= 0:
            self._text('PING %d MS' % ping, 120, 176, 1, soft)


async def run(robot):
    """Shows the dial and follows the server's test to its end, then keeps the result up for a while."""
    face = robot.face
    g = Gauge(face)
    s = None
    chest = None
    try:
        # It may still be saying that it is about to start: the dial waits for it to finish.
        for _ in range(100):
            if robot.mode == 'idle' and not robot.busy:
                break
            await asyncio.sleep_ms(150)
        else:
            raise OSError('busy with something else')
        robot.scene = None
        robot.revert_at = None
        face.show_panel(g)
        s = robot.server.open_stream('GET', '/api/device/speedtest', 0)
        s.setblocking(False)
        reader = asyncio.StreamReader(getattr(s, 'io', s))
        status, _ = await asyncio.wait_for(net.read_head(reader), 15)
        if status != 200:
            raise OSError('HTTP %d' % status)
        while g.phase not in ('done', 'fail'):
            line = await asyncio.wait_for(reader.readline(), 10)
            if not line:
                break
            parts = line.decode().split()
            if not parts:
                continue
            g.take(parts)
            robot.last_active = time.ticks_ms()     # it doesn't nod off halfway
            mine = robot.mode == 'idle' and not robot.busy
            if g.phase in ('down', 'up') and (g.phase != chest or (mine and robot.chest.key != '_matrix')):
                # (Also when something else took the chest meanwhile: the arrows come back, like the dial.)
                chest = g.phase
                robot.chest.play_frames(arrows(chest == 'up'), 80, 0, 20)
            if face.mode != 'speed' and mine:
                # Something else had the face for a moment (it spoke, someone patted it): back to the dial.
                # (A reaction that is still playing is dropped, or its next step would take the face again.)
                robot.scene = None
                robot.revert_at = None
                face.show_panel(g)
    except Exception as e:
        print('speed test:', e)
    finally:
        if s:
            s.close()
    try:
        if g.result:
            robot.chest.play('happy', 4)
            # The result stays for nine seconds of being seen; when the robot says it out loud
            # meanwhile (its eyes come back to talk), the card returns afterwards.
            seen = waited = 0
            while seen < 9000 and waited < 40000:
                await asyncio.sleep_ms(200)
                waited += 200
                if face.mode == 'speed':
                    seen += 200
                elif robot.mode == 'idle' and not robot.busy:
                    robot.scene = None
                    robot.revert_at = None
                    face.show_panel(g)
                elif robot.mode not in ('idle', 'speaking'):
                    break       # asleep, listening, the clock: the card has had its turn
        elif face.mode == 'speed':
            robot.chest.play('warning', 4)
            robot.express('sad', 4)
    finally:
        if face.mode == 'speed':
            if robot.mode == 'idle':
                robot.idle()
            else:
                face.set(face.expression)
        face.drop_panel(g)
        robot.speed = None
        # Only needed while a test runs: its memory goes back.
        import sys
        sys.modules.pop('speed', None)
