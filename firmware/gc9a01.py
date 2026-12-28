# Driver for the GC9A01 1.28" 240x240 round SPI screen (the robot's face).
# Pure MicroPython: no extra library to install. Draws by sending rectangles of pixels, so the
# face never needs a whole-screen buffer (115 KB) in memory.
import time
from machine import Pin, PWM

_INIT = (
    (0xEF, b''), (0xEB, b'\x14'), (0xFE, b''), (0xEF, b''), (0xEB, b'\x14'),
    (0x84, b'\x40'), (0x85, b'\xff'), (0x86, b'\xff'), (0x87, b'\xff'), (0x88, b'\x0a'),
    (0x89, b'\x21'), (0x8A, b'\x00'), (0x8B, b'\x80'), (0x8C, b'\x01'), (0x8D, b'\x01'),
    (0x8E, b'\xff'), (0x8F, b'\xff'), (0xB6, b'\x00\x20'), (0x3A, b'\x05'),
    (0x90, b'\x08\x08\x08\x08'), (0xBD, b'\x06'), (0xBC, b'\x00'), (0xFF, b'\x60\x01\x04'),
    (0xC3, b'\x13'), (0xC4, b'\x13'), (0xC9, b'\x22'), (0xBE, b'\x11'), (0xE1, b'\x10\x0e'),
    (0xDF, b'\x21\x0c\x02'), (0xF0, b'\x45\x09\x08\x08\x26\x2a'), (0xF1, b'\x43\x70\x72\x36\x37\x6f'),
    (0xF2, b'\x45\x09\x08\x08\x26\x2a'), (0xF3, b'\x43\x70\x72\x36\x37\x6f'), (0xED, b'\x1b\x0b'),
    (0xAE, b'\x77'), (0xCD, b'\x63'), (0x70, b'\x07\x07\x04\x0e\x0f\x09\x07\x08\x03'), (0xE8, b'\x34'),
    (0x62, b'\x18\x0d\x71\xed\x70\x70\x18\x0f\x71\xef\x70\x70'),
    (0x63, b'\x18\x11\x71\xf1\x70\x70\x18\x13\x71\xf3\x70\x70'),
    (0x64, b'\x28\x29\xf1\x01\xf1\x00\x07'),
    (0x66, b'\x3c\x00\xcd\x67\x45\x45\x10\x00\x00\x00'),
    (0x67, b'\x00\x3c\x00\x00\x00\x01\x54\x10\x32\x98'),
    (0x74, b'\x10\x85\x80\x00\x00\x4e\x00'), (0x98, b'\x3e\x07'), (0x35, b''), (0x21, b''),
)


def _parts(hex_color):
    """'#93e3fb' -> (147, 227, 251). Something that isn't a colour comes out white rather than
    stopping the face from being drawn."""
    try:
        h = hex_color.lstrip('#')
        return int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)
    except (ValueError, AttributeError, IndexError):
        return 255, 255, 255


def rgb565(hex_color):
    """'#93e3fb' -> 16-bit colour, in the byte order framebuf and the screen agree on."""
    r, g, b = _parts(hex_color)
    c = ((r & 0xF8) << 8) | ((g & 0xFC) << 3) | (b >> 3)
    # framebuf stores pixels little-endian; the GC9A01 reads them big-endian.
    return ((c & 0xFF) << 8) | (c >> 8)


def mix(c1, c2, amount):
    """Blends two '#rrggbb' colours; amount 0..1 towards c2."""
    a, b = _parts(c1), _parts(c2)
    return '#%02x%02x%02x' % tuple(int(x + (y - x) * amount) for x, y in zip(a, b))


def read_id(sck, mosi, cs, dc, rst):
    """Asks the screen which chip it has, before the SPI bus is started. There is no wire back from
    the screen, but the chip can answer on the data wire itself. True when it says GC9A01; many
    screens stay silent, so False says nothing."""
    clk = Pin(sck, Pin.OUT, value=0)
    data = Pin(mosi, Pin.OUT, value=0)
    dc = Pin(dc, Pin.OUT, value=0)
    cs = Pin(cs, Pin.OUT, value=1)
    rst = Pin(rst, Pin.OUT, value=0)
    time.sleep_ms(1)
    rst(1)
    time.sleep_ms(10)
    cs(0)
    for i in range(7, -1, -1):
        data((0x04 >> i) & 1)
        clk(1)
        clk(0)
    data.init(Pin.IN, Pin.PULL_UP)
    dc(1)
    got = 0
    for _ in range(40):
        got = (got << 1) | data()
        clk(1)
        clk(0)
    cs(1)
    data.init(Pin.OUT, value=0)
    # (Its answer starts a bit or a byte later on some.)
    return any((got >> i) & 0xFFFFFF == 0x009A01 for i in range(17))


class GC9A01:
    width = 240
    height = 240

    def __init__(self, spi, cs, dc, rst, bl=-1, madctl=0x08):
        self.spi = spi
        self.cs = Pin(cs, Pin.OUT, value=1)
        self.dc = Pin(dc, Pin.OUT, value=0)
        self.rst = Pin(rst, Pin.OUT, value=1)
        self.bl = None
        if bl >= 0:
            self.bl = PWM(Pin(bl))
            self.bl.freq(1000)
        self._row = bytearray(240 * 2)
        self.reset()
        for cmd, data in _INIT:
            self._cmd(cmd, data)
        self._cmd(0x36, bytes([madctl]))
        self._cmd(0x11)
        time.sleep_ms(120)
        self._cmd(0x29)
        time.sleep_ms(20)
        self.brightness(80)

    def reset(self):
        self.rst(1)
        time.sleep_ms(10)
        self.rst(0)
        time.sleep_ms(10)
        self.rst(1)
        time.sleep_ms(120)

    def _cmd(self, cmd, data=b''):
        self.cs(0)
        self.dc(0)
        self.spi.write(bytes([cmd]))
        if data:
            self.dc(1)
            self.spi.write(data)
        self.cs(1)

    def _window(self, x, y, w, h):
        x1, y1 = x + w - 1, y + h - 1
        self._cmd(0x2A, bytes([x >> 8, x & 0xFF, x1 >> 8, x1 & 0xFF]))
        self._cmd(0x2B, bytes([y >> 8, y & 0xFF, y1 >> 8, y1 & 0xFF]))
        self.cs(0)
        self.dc(0)
        self.spi.write(b'\x2c')
        self.dc(1)

    def blit(self, buf, x, y, w, h):
        """Sends w*h pixels (a framebuf's bytearray, RGB565) to the screen at x, y."""
        self._window(x, y, w, h)
        self.spi.write(memoryview(buf)[:w * h * 2])
        self.cs(1)

    def fill_rect(self, x, y, w, h, color):
        if w <= 0 or h <= 0:
            return
        row = self._row
        lo, hi = color & 0xFF, color >> 8
        for i in range(0, w * 2, 2):
            row[i] = lo
            row[i + 1] = hi
        self._window(x, y, w, h)
        line = memoryview(row)[:w * 2]
        for _ in range(h):
            self.spi.write(line)
        self.cs(1)

    def fill(self, color):
        self.fill_rect(0, 0, 240, 240, color)

    def brightness(self, percent):
        if self.bl:
            self.bl.duty_u16(int(65535 * max(0, min(100, percent)) / 100))
