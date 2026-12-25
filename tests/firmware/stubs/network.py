# A pretend `network`: one Wi-Fi radio that behaves like the ESP32's, awkward corners included
# (asking for the signal while disconnected raises, connecting twice raises, a scan while it is
# connecting raises).
import json
import os
import time

STA_IF = 0
AP_IF = 1
STAT_IDLE = 1000
STAT_CONNECTING = 1001
STAT_GOT_IP = 1010
STAT_NO_AP_FOUND = 201
STAT_WRONG_PASSWORD = 202


class Air:
    """What is on the air: {name: (password, signal)}. Tests change it as they go."""
    aps = {'home': ('secret', -55)}
    if os.getenv('BENCH_AIR'):      # {"name": ["password", signal], ...}
        aps = {k: tuple(v) for k, v in json.loads(os.getenv('BENCH_AIR')).items()}
    join_ms = 300           # how long joining takes
    scan_ms = 200
    calls = []


air = Air


def hostname(name=None):
    return 'pico-bot'


class WLAN:
    PM_NONE = 0
    _made = {}

    def __new__(cls, which=STA_IF):
        if which in cls._made:
            return cls._made[which]
        self = super().__new__(cls)
        cls._made[which] = self
        self.which = which
        self.on = False
        self.ssid = None
        self.password = None
        self.state = 'idle'         # idle, connecting, connected, failed
        self.since = 0
        self.ap_name = None
        self.joined_ms = None
        return self

    def __init__(self, which=STA_IF):
        pass

    def active(self, on=None):
        if on is None:
            return self.on
        self.on = on
        if not on:
            self.state = 'idle'

    def _step(self):
        if self.state == 'connecting' and time.ticks_diff(time.ticks_ms(), self.since) >= Air.join_ms:
            ap = Air.aps.get(self.ssid)
            if ap and ap[0] == self.password:
                self.state = 'connected'
                if getattr(self, 'joined_ms', None) is None:
                    self.joined_ms = time.ticks_add(self.since, Air.join_ms)    # when it first got on (the radio does this by itself, asked or not)
            else:
                self.why = STAT_WRONG_PASSWORD if ap else STAT_NO_AP_FOUND
                # like the chip, it keeps trying by itself
                self.since = time.ticks_ms()
        elif self.state == 'connected' and self.ssid not in Air.aps:
            self.drop()

    def drop(self):
        """The router went away: the chip notices and starts trying to get back by itself."""
        if self.state == 'connected':
            self.state = 'connecting'
            self.since = time.ticks_ms()
            self.why = STAT_NO_AP_FOUND

    def connect(self, ssid=None, password=None):
        Air.calls.append(('connect', ssid))
        self._step()
        if self.state == 'connecting':
            raise OSError('Wifi Internal Error')
        self.ssid, self.password = ssid, password
        self.state = 'connecting'
        self.why = STAT_CONNECTING
        self.since = time.ticks_ms()

    def disconnect(self):
        Air.calls.append(('disconnect',))
        self.state = 'idle'

    def isconnected(self):
        self._step()
        return self.state == 'connected'

    def status(self, what=None):
        self._step()
        if what == 'rssi':
            if self.state != 'connected':
                raise OSError('Wifi Not Connected')
            return Air.aps[self.ssid][1]
        if self.state == 'connected':
            return STAT_GOT_IP
        if self.state == 'connecting':
            return getattr(self, 'why', STAT_CONNECTING)
        return STAT_IDLE

    def scan(self):
        self._step()
        if self.state == 'connecting':
            raise OSError('Wifi Unknown Error 0x3002')    # "STA is connecting, scan are not allowed!"
        time.sleep_ms(Air.scan_ms)
        return [(name.encode(), b'\x00' * 6, 6, ap[1], 3, False) for name, ap in Air.aps.items()]

    def config(self, *a, **k):
        if a:
            if a[0] in ('ssid', 'essid'):
                return self.ap_name if self.which == AP_IF else self.ssid
            return None
        if self.which == AP_IF and ('ssid' in k or 'essid' in k):
            self.ap_name = k.get('ssid') or k.get('essid')

    def ifconfig(self, *a):
        if self.which == AP_IF:
            return ('192.168.4.1', '255.255.255.0', '192.168.4.1', '192.168.4.1')
        return ('127.0.0.1', '255.255.255.0', '192.168.1.1', '192.168.1.1') if self.state == 'connected' else ('0.0.0.0', '0.0.0.0', '0.0.0.0', '0.0.0.0')
