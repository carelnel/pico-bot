# Wi-Fi, the robot's identity, and talking to the server: plain HTTP at home, and (from 0.12)
# encrypted to the server's door at home or through an away address when home is out of reach.
import binascii
import json
import os
import socket
import sys
import time

import machine
import network

try:
    import asyncio
except ImportError:
    import uasyncio as asyncio

STATE_FILE = 'robot.json'
BROADCAST = '255.255.255.255'
DISCOVERY_PORT = 41234
SETTINGS_FILE = 'settings.json'


# --- who am I -------------------------------------------------------------------------------

def load_state():
    try:
        with open(STATE_FILE) as f:
            return json.load(f)
    except (OSError, ValueError):
        return {}


def save_state(state):
    global _nets
    _nets = None
    with open(STATE_FILE + '.new', 'w') as f:
        json.dump(state, f)
    os.rename(STATE_FILE + '.new', STATE_FILE)


def load_settings(defaults):
    """The settings the portal last sent, kept on the robot so that it looks right (a turned chest,
    its brightness, its face) from the moment it is plugged in, before there is any network."""
    try:
        with open(SETTINGS_FILE) as f:
            saved = json.load(f)
    except (OSError, ValueError):
        return defaults
    if not isinstance(saved, dict):
        return defaults
    cfg = dict(defaults)
    for key, value in saved.items():
        # A section this firmware knows keeps any setting a newer server didn't send.
        if isinstance(cfg.get(key), dict):
            if isinstance(value, dict):     # anything else there is damage: the built-in one stays
                merged = dict(cfg[key])
                merged.update(value)
                cfg[key] = merged
        else:
            cfg[key] = value
    return cfg


def save_settings(cfg):
    try:
        with open(SETTINGS_FILE + '.new', 'w') as f:
            json.dump(cfg, f)
        os.rename(SETTINGS_FILE + '.new', SETTINGS_FILE)
    except OSError as e:
        print('could not keep the settings:', e)


def identity():
    """The robot's id (from the chip's serial number) and its secret (made once, kept in flash)."""
    state = load_state()
    changed = False
    if 'id' not in state:
        state['id'] = 'pb-' + binascii.hexlify(machine.unique_id()).decode()
        changed = True
    if 'secret' not in state:
        state['secret'] = binascii.hexlify(os.urandom(24)).decode()
        changed = True
    if changed:
        save_state(state)
    return state


def forget_pairing():
    """A new secret means a new pairing: used when the server no longer knows this robot."""
    state = load_state()
    state.pop('secret', None)
    save_state(state)


# --- Wi-Fi ----------------------------------------------------------------------------------

_nets = None        # the networks in robot.json, as last read (save_state forgets them)


def known_networks(first_ssid, first_password):
    """The network it was built with, then every one it was given since (portal or setup page).
    Asked for with every check-in, so the file is only read again after it was written."""
    global _nets
    if _nets is None:
        _nets = [n for n in load_state().get('networks', []) if n.get('ssid')]
    nets = _nets[:]
    if first_ssid and not any(n['ssid'] == first_ssid for n in nets):
        nets.append({'ssid': first_ssid, 'password': first_password})
    return nets


def _plain(name):
    """A network's name with the curly apostrophes phones put in ("Sam’s iPhone") made straight, so a
    name typed on a keyboard still matches the one in the air."""
    for odd in ('\u2019', '\u2018', '\u02bc', '`'):
        name = name.replace(odd, "'")
    return name.strip()


def radio():
    """The Wi-Fi radio, connected or not."""
    wlan = network.WLAN(network.STA_IF)
    wlan.active(True)
    return wlan


try:
    import _thread
except ImportError:
    _thread = None
if sys.platform == 'rp2':
    _thread = None      # a Pico's second core and its radio don't mix: there a scan holds everything up instead

_early = None       # what join_early() started, until join_known() has looked at how it went
why = None          # why the last join didn't work out: 'password', 'absent' (not in range) or 'silent'


def in_order(rows, nets):
    """The networks it knows out of a scan's rows, best first: [(name, password, access point or None)].
    The one picked in the portal comes first, then the strongest. One where the server turned out to
    be out of reach (`noServer`) is kept for last. An access point is only named when several share
    the name: left to itself the chip takes the first it hears, not the strongest."""
    state = load_state()
    pick = _plain(state.get('pick') or '')
    shy = state.get('noServer') or []
    best = {}
    for row in rows:
        try:
            name = row[0].decode()
        except Exception:
            continue
        if not name:
            continue
        rssi, bssid, count = best.get(name, (-999, None, 0))
        if row[3] > rssi:
            rssi, bssid = row[3], bytes(row[1])
        best[name] = (rssi, bssid, count + 1)
    out = []
    for name, (rssi, bssid, count) in best.items():
        for n in nets:
            # Joined under the name as it is in the air: a phone's hotspot is often "Sam’s iPhone"
            # with a curly apostrophe, which nobody types.
            if n['ssid'] == name or _plain(n['ssid']) == _plain(name):
                out.append(((name in shy, _plain(name) != pick, -rssi), (name, n.get('password', ''), bssid if count > 1 else None)))
                break
    out.sort(key=lambda x: x[0])
    return [x[1] for x in out]


def join_early(first_ssid, first_password, hostname):
    """At power-on, before the little show: looks which networks are in range and asks the radio to
    join the best one it knows, while the show plays, so the robot is on the Wi-Fi a few seconds
    sooner. Nothing is lost when it doesn't work out: join_known() then looks around again."""
    global _early
    try:
        nets = known_networks(first_ssid, first_password)
        if not nets:
            return
        try:
            network.hostname(hostname[:30])
        except Exception:
            pass
        wlan = radio()
        try:
            wlan.config(pm=0xA11140 if sys.platform == 'rp2' else wlan.PM_NONE)
        except Exception:
            pass
        if wlan.isconnected():
            return
        job = {'done': False, 'at': None}

        def go():
            try:
                try:
                    order = in_order(wlan.scan(), nets)
                except Exception as e:
                    print('wifi (early):', e)
                    order = []
                if order:
                    ssid, password, bssid = order[0]
                else:
                    # Nothing seen that it knows, or the network hides its name: the one it was on last.
                    last = load_state().get('lastNet')
                    n = ([n for n in nets if n['ssid'] == last] or nets[-1:])[0]
                    ssid, password, bssid = n['ssid'], n.get('password', ''), None
                _ask(wlan, ssid, password, bssid)
                job['ssid'] = ssid
                job['at'] = time.ticks_ms()
            except Exception as e:
                print('wifi (early):', e)
            finally:
                job['done'] = True
        _early = job
        in_background(go)
    except Exception as e:
        print('wifi (early):', e)


def in_background(job):
    """Runs something that would hold everything up (a scan takes the chip two seconds or more)
    beside the animations, where the board can do that. Otherwise it simply runs now."""
    if _thread:
        try:
            _thread.stack_size(8192)
            _thread.start_new_thread(job, ())
            return
        except Exception as e:
            print('no thread:', e)
        finally:
            _thread.stack_size(0)
    job()


def _await_early(wlan, tick):
    """Gives a join that join_early() started the time it would have had anyway. True once it is on."""
    global _early
    job, _early = _early, None
    if job is None:
        return False
    began = time.ticks_ms()
    while not job['done']:
        if time.ticks_diff(time.ticks_ms(), began) > 15000:
            return False
        if tick:
            tick()
        time.sleep_ms(50)
    began = job['at']
    if began is None:
        return False
    wrong = getattr(network, 'STAT_WRONG_PASSWORD', None)
    absent = getattr(network, 'STAT_NO_AP_FOUND', None)
    while not wlan.isconnected():
        waited = time.ticks_diff(time.ticks_ms(), began)
        try:
            st = wlan.status()
        except Exception:
            st = None
        if waited > 9000 or (st is not None and st in (wrong, absent) and waited > 4000):
            return False
        if tick:
            tick()
        time.sleep_ms(50)
    _joined(job['ssid'])
    return True


def _joined(ssid):
    """Remembers the network it is on, for join_early() at the next power-on. Written only when it changes."""
    try:
        state = load_state()
        if ssid and state.get('lastNet') != ssid:
            state['lastNet'] = ssid
            save_state(state)
    except Exception as e:
        print('wifi:', e)


def join_known(first_ssid, first_password, hostname, tick=None, timeout_s=20, only_seen=False):
    """Joins the best network it knows that is in range: the one picked in the portal, else the
    strongest. None when there is none (or none let it in).
    `only_seen`: when the scan worked and shows none of them, don't try any (a quick, quiet look)."""
    nets = known_networks(first_ssid, first_password)
    wlan = radio()
    if _await_early(wlan, tick) or wlan.isconnected():
        return wlan
    # A chip that lost its network keeps trying to get back by itself, and while it does it refuses
    # both a scan and a new connect() (ESP32). Stop that first.
    leave(wlan)
    try:
        order = in_order(wlan.scan(), nets)
        if only_seen and not order:
            return None
    except Exception:
        order = []
    if not order:
        # The scan failed, or the network hides its name: try them all, briefly.
        order = [(n['ssid'], n.get('password', ''), None) for n in nets]
    tried = []
    for ssid, password, bssid in order:
        if ssid in tried:
            continue
        tried.append(ssid)
        joined = join_one(ssid, password, bssid, hostname, tick, timeout_s)
        if joined:
            return joined
    return None


def join_one(ssid, password, bssid, hostname, tick=None, timeout_s=20):
    """Joins one network by its strongest access point, or by any other of the same name when that
    one doesn't let it in."""
    joined = connect_wifi(ssid, password, hostname, tick, timeout_s, bssid)
    if not joined and bssid and why != 'password':
        leave(radio())
        joined = connect_wifi(ssid, password, hostname, tick, timeout_s // 2)
    if joined:
        _joined(ssid)
    else:
        leave(radio())
    return joined


def find_password(ssid, first_ssid, first_password):
    """The password of a network it knows. None when it doesn't know that network."""
    for n in known_networks(first_ssid, first_password):
        if n['ssid'] == ssid or _plain(n['ssid']) == _plain(ssid):
            return n.get('password', '')
    return None


def nearby(rows, known):
    """What a scan found, for the portal: [[name, dBm, locked, access points, known]], strongest first."""
    names = [_plain(n['ssid']) for n in known]
    best = {}
    for row in rows:
        try:
            name = row[0].decode()
        except Exception:
            continue
        if not name:
            continue
        have = best.get(name)
        if have:
            have[3] += 1
            have[1] = max(have[1], row[3])
        else:
            best[name] = [name, row[3], 1 if row[4] else 0, 1, 1 if _plain(name) in names else 0]
    return sorted(best.values(), key=lambda n: -n[1])[:30]


def settle_on(ssid, password=None):
    """The network picked in the portal let it in and the server answered there: kept, and from now
    on the first one it tries. (`password` only when it was typed for this.)"""
    state = load_state()
    if password is not None:
        nets = [n for n in state.get('networks', []) if _plain(n.get('ssid') or '') != _plain(ssid)]
        nets.append({'ssid': ssid, 'password': password})
        state['networks'] = nets[-8:]
    state['pick'] = ssid
    save_state(state)


def server_here(ssid, yes):
    """Remembers on which networks the server is out of reach, so that they are tried last."""
    state = load_state()
    shy = state.get('noServer') or []
    if ssid and (ssid in shy) == yes:
        state['noServer'] = [n for n in shy if n != ssid] if yes else (shy + [ssid])[-8:]
        save_state(state)


def leave(wlan):
    try:
        wlan.disconnect()
    except Exception:
        pass


def _ask(wlan, ssid, password, bssid):
    if bssid:
        wlan.connect(ssid, password, bssid=bssid)
    else:
        wlan.connect(ssid, password)


def connect_wifi(ssid, password, hostname, tick=None, timeout_s=30, bssid=None):
    """Joins one network. None when it didn't work out (wrong password, out of range, the chip said no: see `why`)."""
    global why
    why = 'silent'
    try:
        network.hostname(hostname[:30])
    except Exception:
        pass
    wlan = network.WLAN(network.STA_IF)
    wlan.active(True)
    try:
        # No power saving, so replies arrive promptly. 0xA11140 is the Pico W's own value; other
        # boards (ESP32) only take their PM_NONE.
        wlan.config(pm=0xA11140 if sys.platform == 'rp2' else wlan.PM_NONE)
    except Exception:
        pass
    if wlan.isconnected():
        return wlan
    try:
        _ask(wlan, ssid, password, bssid)
    except OSError:
        # Still busy with an earlier try (an ESP32 says "Wifi Internal Error"): stop that, try once more.
        leave(wlan)
        time.sleep_ms(200)
        try:
            _ask(wlan, ssid, password, bssid)
        except OSError as e:
            print('wifi:', e)
            return None
    wrong = getattr(network, 'STAT_WRONG_PASSWORD', None)
    absent = getattr(network, 'STAT_NO_AP_FOUND', None)
    start = time.ticks_ms()
    while not wlan.isconnected():
        waited = time.ticks_diff(time.ticks_ms(), start)
        try:
            st = wlan.status()
        except Exception:
            st = None
        if st is not None:
            why = 'password' if st == wrong else 'absent' if st == absent else 'silent'
        if waited > timeout_s * 1000:
            return None
        # No need to wait the whole time when the router already said no, or isn't there.
        if st is not None and ((st == wrong and waited > 4000) or (st == absent and waited > 8000)):
            return None
        if tick:
            tick()
        time.sleep_ms(50)
    return wlan


def signal(wlan):
    """The Wi-Fi signal in dBm, or None: an ESP32 raises when asked while it has no network."""
    try:
        return wlan.status('rssi') if wlan and wlan.isconnected() else None
    except Exception:
        return None


def address(wlan):
    try:
        return wlan.ifconfig()[0] if wlan else None
    except Exception:
        return None


def restart():
    """A restart on purpose (an update, new pins, the portal's Restart): it doesn't count as a crash."""
    try:
        with open('boot_fails', 'w') as f:
            f.write('0')
    except OSError:
        pass
    machine.reset()


# --- HTTP -----------------------------------------------------------------------------------

DOOR_NAME = 'pico-bot'      # the name on the certificate of the server's own encrypted door


class HttpError(Exception):
    def __init__(self, status, body=''):
        super().__init__('HTTP %d %s' % (status, body[:80]))
        self.status = status


def parse_url(url):
    """(encrypted?, host, port, path in front of everything)."""
    scheme, _, rest = url.rpartition('://')
    tls = scheme == 'https'
    host_port, _, base = rest.partition('/')
    host, _, port = host_port.partition(':')
    return tls, host, int(port or (443 if tls else 80)), ('/' + base).rstrip('/')


def split_url(url):
    return parse_url(url)[1:]


def clock_set():
    return time.localtime()[0] >= 2024


def set_clock():
    """A certificate is good between two dates, so checking one takes knowing today's. At home the
    server sets the clock; away, the robot has to ask the internet before it can check who it is
    talking to. Does nothing once the clock is set."""
    if clock_set():
        return True
    try:
        import ntptime
        ntptime.timeout = 2
        ntptime.settime()
    except Exception as e:
        print('no time from the internet (NTP):', e)
    if not clock_set():
        _clock_from_web()
    return clock_set()


def _clock_from_web():
    # Some networks let nothing through but web pages. Any web server says what time it is.
    s = None
    try:
        host = 'connectivitycheck.gstatic.com'
        s = socket.socket()
        s.settimeout(4)
        s.connect(socket.getaddrinfo(host, 80)[0][-1])
        s.write(('HEAD /generate_204 HTTP/1.0\r\nHost: %s\r\n\r\n' % host).encode())
        headers = {}
        read_head_blocking(s, headers)
        d = headers.get('date', '').split()     # Thu, 24 Dec 2026 00:03:10 GMT
        month = 'JanFebMarAprMayJunJulAugSepOctNovDec'.find(d[2]) // 3 + 1
        h, m, sec = [int(x) for x in d[4].split(':')]
        if month > 0:
            machine.RTC().datetime((int(d[3]), month, int(d[1]), 0, h, m, sec, 0))
    except Exception as e:
        print('no time from the internet (web):', e)
    finally:
        if s:
            s.close()


def _hmac(key, text):
    import hashlib
    key = key + bytes(64 - len(key))
    inner = hashlib.sha256(bytes([b ^ 0x36 for b in key]))
    inner.update(text)
    outer = hashlib.sha256(bytes([b ^ 0x5C for b in key]))
    outer.update(inner.digest())
    return binascii.hexlify(outer.digest()).decode()


class Secure:
    """An encrypted connection that can be used wherever a socket is (write, readinto, readline,
    close). Timeouts are the socket's underneath; `io` is what asyncio can wait on."""

    def __init__(self, sock, io):
        self.sock = sock
        self.io = io
        self.write = io.write
        self.readinto = io.readinto
        self.readline = io.readline
        self.read = io.read

    def settimeout(self, seconds):
        self.sock.settimeout(seconds)

    def setblocking(self, on):
        self.sock.setblocking(on)

    def close(self):
        try:
            self.io.close()
        except Exception:
            pass
        self.sock.close()


class Server:
    """The way to the server. At home that is the address from config.py (or the one the network
    gave), over plain HTTP as it always was. Since 0.12 there can be two more ways, which the server
    tells the robot about (`link`, kept in robot.json):

      'door'   the server's encrypted door at home (when "encrypt at home too" is on). The robot
               accepts exactly one certificate there: the one its own server handed it.
      'away'   an https address on the internet that leads to that same door, for when home is out
               of reach. Its certificate is checked like a browser checks one.

    `route` says which one is in use. With no link there is only 'home', and nothing is different."""

    def __init__(self, url, robot_id, secret, link=None):
        self.id = robot_id
        self.secret = secret
        self.link = {}
        self.route = 'home'
        self.moved = None           # the home server turned up at this new address (set by reach)
        self.forced = None          # ticks until which the portal's "try the away address" holds
        self.tls_ms = None          # how long the last encrypted connection took to set up
        self.fails = 0              # requests in a row that failed on this route
        self._door_off = None       # ticks until which the door at home is left alone (it kept failing)
        self.where = None           # tells which Wi-Fi it is on now (the robot sets this)
        self.silent = False         # nothing at the home address has shown it is the server, and this isn't home
        self._on = None             # the Wi-Fi on which the home address was last taken as the server's
        self._conn = None           # the kept connection (encrypted routes check in over one)
        self._lock = asyncio.Lock()
        self._ctx = None
        self.home = url.rstrip('/')
        self.set_link(link)
        self._aim()

    # --- which way ---

    def set_url(self, url):
        """The address at home."""
        self.home = url.rstrip('/')
        self._aim()

    def set_link(self, link):
        """What the server said about the other ways in. True if it changed."""
        link = link if isinstance(link, dict) else {}
        if link.get('away') and not str(link['away']).startswith('https://'):
            # An away address is on the internet: encrypted, or not used at all.
            link = dict(link)
            link['away'] = ''
        if link == self.link:
            return False
        self.link = link
        if (self.route == 'away' and not link.get('away')) or (self.route == 'door' and not self._has_door()):
            self.route = 'home'
        self._aim()
        return True

    def guarded(self):
        """There is an away address or encryption at home: the robot then checks who it is talking
        to before it says anything, and looks for the best way by itself."""
        return bool(self.link.get('away') or self._has_door())

    def secure(self):
        """Through the server's door (at home or away), where the wake word connection is an upgrade."""
        return self.route != 'home'

    def _has_door(self):
        return bool(self.link.get('tls') and self.link.get('cert'))

    def may_talk(self):
        """Whether anything may be said on the way in use. The plain way home carries the robot's
        secret for anyone at that address to read, so a robot that looks for its server by itself
        (guarded) only uses it on the Wi-Fi where that address was taken as the server's. On another
        Wi-Fi, or on none it can name, it keeps quiet until reach() has asked again."""
        if self.route != 'home' or not self.guarded():
            return True
        if not self.silent and self.where and self._on is not None and self.where() != self._on:
            self.silent = True
        return not self.silent

    def _check(self):
        if not self.may_talk():
            raise OSError('this is not the home network, and nothing at the home address has shown it is the server')

    def go(self, route):
        if route != self.route:
            self.route = route
            self.fails = 0
            self._aim()

    def _aim(self):
        if self.route == 'away':
            self.tls, self.host, self.port, self.base = parse_url(self.link['away'])
            self.sni = self.host
        elif self.route == 'door':
            self.host = parse_url(self.home)[1]
            self.port = int(self.link.get('door') or 8098)
            self.tls, self.base, self.sni = True, '', DOOR_NAME
        else:
            self.tls, self.host, self.port, self.base = parse_url(self.home)
            self.sni = self.host
        self.url = self.home
        self.hang_up()
        self._ctx = None

    def _context(self):
        if self._ctx is None:
            try:
                import tls
            except ImportError:
                import ssl as tls
            ctx = tls.SSLContext(tls.PROTOCOL_TLS_CLIENT)
            ctx.verify_mode = tls.CERT_REQUIRED
            if self.route == 'door':
                _trust(ctx, binascii.a2b_base64(self.link['cert']))
            else:
                import roots
                for der in roots.ROOTS:
                    _trust(ctx, der)
                sys.modules.pop('roots', None)
                if self.link.get('ca'):
                    _trust(ctx, binascii.a2b_base64(self.link['ca']))
            self._ctx = ctx
        return self._ctx

    async def knock(self, url=None, timeout=3):
        """Asks an address at home "are you my server?" without giving the secret away (the server
        proves it knows this robot). True: it is. False: nothing answered. 'old': something
        answered that doesn't know the question (a server from before 0.12, or anything else).
        'other': a Pico-Bot server answered, but not as this robot's own (or it has forgotten it)."""
        tls, host, port, base = parse_url(url or self.home)
        if tls:
            return 'old'        # an https address proves itself with its certificate instead
        import hashlib
        nonce = binascii.hexlify(os.urandom(16)).decode()
        data = json.dumps({'id': self.id, 'nonce': nonce}).encode()
        head = 'POST %s/api/device/hello HTTP/1.0\r\nHost: %s:%d\r\nConnection: close\r\nContent-Type: application/json\r\nContent-Length: %d\r\n\r\n' % (base, host, port, len(data))
        try:
            status, text = await asyncio.wait_for(_once(host, port, head.encode() + data), timeout)
        except Exception:
            return False
        if status == 200:
            try:
                key = binascii.hexlify(hashlib.sha256(self.secret.encode()).digest())
                return True if json.loads(text).get('proof') == _hmac(key, nonce.encode()) else 'other'
            except Exception:
                return 'other'
        return 'old'

    async def reach(self, ssid=None, discover=None):
        """Looks for a way to the server: home first, then the away address. Returns the route it
        settled on, or None when there is nothing but the home address to keep trying.

        The home address is only ever replaced by one that proved to be this robot's server, and
        on a network the robot doesn't know as home it says nothing to an address that didn't."""
        self.moved = None
        now = time.ticks_ms()
        if self.forced is not None:
            if time.ticks_diff(self.forced, now) > 0 and self.link.get('away'):
                self.go('away')
                return 'away'
            self.forced = None
        state = load_state()
        nets = state.get('homeNets') or []
        homely = (ssid in nets) if nets else True

        def mine(k):
            return k is True or (bool(k) and homely)

        def settle(k):
            if k is True and ssid and ssid not in nets:
                remember_home(ssid)
            if self.route == 'door' and self.fails >= 3:
                # Its certificate isn't accepted (the server's data was replaced?) or the port is
                # shut: use the plain way for a while, where the server can hand out the new one.
                self._door_off = time.ticks_add(now, 600000)
            off = self._door_off is not None and time.ticks_diff(self._door_off, now) > 0
            if not off:
                # (Forgotten once it is over: a time kept for days comes round again on the chip's clock.)
                self._door_off = None
            self.silent = False
            self._on = ssid
            self.go('door' if k is True and self._has_door() and not off else 'home')
            return self.route

        k = await self.knock()
        if mine(k):
            return settle(k)
        if k is False and discover:
            # Nothing at the address it has. Ask the network, on any Wi-Fi: the server may have a
            # new address (a new router, say). Away from home only one that proves itself counts.
            found = await discover()
            if found and found.rstrip('/') != self.home:
                k = await self.knock(found)
                if mine(k):
                    self.moved = found.rstrip('/')
                    self.set_url(found)
                    return settle(k)
        if self.link.get('away'):
            self.silent = False
            self.go('away')
            return 'away'
        self.go('home')
        # Home's own Wi-Fi with the server out for the moment: keep trying, as it always did.
        # Anywhere else, whatever has that address is not told who this robot is.
        self.silent = not homely
        self._on = ssid
        return None

    # --- talking ---

    def _headers(self, extra='', conn='close'):
        host = self.host if self.port in (80, 443) else '%s:%d' % (self.host, self.port)
        return ('Host: %s\r\nX-Robot-Id: %s\r\nAuthorization: Bearer %s\r\nConnection: %s\r\n%s'
                % (host, self.id, self.secret, conn, extra))

    def head(self, method, path, length, extra='', keep=False):
        """The request line and headers. Everything is asked the simple way (HTTP/1.0), which also
        tells whatever is in between never to send an answer in pieces."""
        if length is None:
            # A body whose length is not known yet (a recording that ends when the speaker does)
            # goes in pieces, and that takes HTTP/1.1.
            return ('%s %s%s HTTP/1.1\r\n%sTransfer-Encoding: chunked\r\n%s\r\n' % (
                method, self.base, path, self._headers('', 'keep-alive' if keep else 'close'), extra)).encode()
        return ('%s %s%s HTTP/1.0\r\n%sContent-Length: %d\r\n%s\r\n' % (
            method, self.base, path, self._headers('', 'keep-alive' if keep else 'close'), length, extra)).encode()

    async def request(self, method, path, body=None, timeout=10):
        """JSON in, JSON out, without stopping the animations while waiting."""
        self._check()
        if self.tls and not self._conn:
            timeout += 10       # an encrypted connection has to be set up first
        try:
            answer = await asyncio.wait_for(self._request(method, path, body), timeout)
        except BaseException as e:
            # An answer that says no (401, 404) still shows the way there works.
            self.fails = 0 if isinstance(e, HttpError) and e.status else self.fails + 1
            raise
        self.fails = 0
        return answer

    async def _request(self, method, path, body):
        data = json.dumps(body).encode() if body is not None else b''
        if self.tls:
            status, text = await self._kept(self.head(method, path, len(data), 'Content-Type: application/json\r\n', True) + data)
        else:
            head = '%s %s%s HTTP/1.0\r\n%sContent-Type: application/json\r\nContent-Length: %d\r\n\r\n' % (
                method, self.base, path, self._headers(), len(data))
            status, text = await _once(self.host, self.port, head.encode() + data)
        if status >= 400:
            raise HttpError(status, text)
        return json.loads(text) if text else {}

    async def _kept(self, message):
        """One request over the kept encrypted connection. Setting one up costs a second or two
        of the chip's full attention, so check-ins share one for as long as it lasts."""
        async with self._lock:
            for attempt in (0, 1):
                fresh = self._conn is None
                done = False
                try:
                    if fresh:
                        self._conn = await self._open()
                    conn = self._conn
                    conn.write(message)
                    await conn.drain()
                    headers = {}
                    status, length = await read_head(conn, headers)
                    if fresh:
                        self.tls_ms = time.ticks_diff(time.ticks_ms(), self._opened)
                    if 'content-length' in headers:
                        raw = await conn.readexactly(length) if length else b''
                        if headers.get('connection', '').lower() != 'keep-alive':
                            self.hang_up()
                    else:
                        raw = await read_all(conn)      # no length given: it ends when the connection does
                        self.hang_up()
                    done = True
                    return status, (raw.decode() if raw else '')
                except Exception:
                    # A kept connection the other side closed meanwhile: once more on a new one.
                    if fresh or attempt:
                        raise
                finally:
                    if not done:        # (also when the wait ran out halfway through an answer)
                        self.hang_up()

    async def _open(self):
        set_clock()
        self._opened = time.ticks_ms()
        reader, _ = await asyncio.open_connection(self.host, self.port, ssl=self._context(), server_hostname=self.sni)
        return reader

    def hang_up(self):
        conn, self._conn = getattr(self, '_conn', None), None
        if conn:
            try:
                conn.close()
            except Exception:
                pass

    def open_stream(self, method, path, length, extra_headers='', keep=False):
        """A blocking socket with the request line and headers sent; the caller writes the body."""
        self._check()
        addr = socket.getaddrinfo(self.host, self.port)[0][-1]
        s = socket.socket()
        try:
            # Everything stands still while this connects, so it gets a few seconds, not thirty:
            # a server that is there answers at once.
            s.settimeout(5)
            s.connect(addr)
            s.settimeout(30)
            if self.tls:
                set_clock()
                began = time.ticks_ms()
                s = Secure(s, self._context().wrap_socket(s, server_hostname=self.sni))
                self.tls_ms = time.ticks_diff(time.ticks_ms(), began)
            s.write(self.head(method, path, length, extra_headers, keep and self.tls))
        except Exception:
            s.close()
            raise
        return s

    async def open_wake(self):
        """The wake word connection through the server's door: asked for as an upgrade of an
        ordinary request (so it fits through the same tunnel), and from then on the very same
        conversation as on port 8097."""
        set_clock()
        reader, writer = await asyncio.open_connection(self.host, self.port, ssl=self._context(), server_hostname=self.sni)
        try:
            writer.write(('GET %s/api/device/wake HTTP/1.1\r\n%sUpgrade: picobot-wake\r\n\r\n' % (self.base, self._headers('', 'Upgrade'))).encode())
            await writer.drain()
            status, _ = await asyncio.wait_for(read_head(reader), 20)
            if status != 101:
                raise HttpError(status, 'the wake word connection was not passed on')
        except BaseException:
            writer.close()
            raise
        return reader, writer


def _trust(ctx, der):
    try:
        ctx.load_verify_locations(cadata=der)
    except TypeError:
        ctx.load_verify_locations(der)


def remember_home(ssid):
    """The Wi-Fi networks on which the home server has answered as itself. Anywhere else the robot
    is more careful about who it talks to."""
    state = load_state()
    nets = state.get('homeNets') or []
    if ssid and ssid not in nets:
        state['homeNets'] = (nets + [ssid])[-8:]
        save_state(state)


async def _once(host, port, message):
    """One plain request on its own connection: (status, text)."""
    reader, writer = await asyncio.open_connection(host, port)
    try:
        writer.write(message)
        await writer.drain()
        status, length = await read_head(reader)
        raw = await read_body(reader, length)
        return status, (raw.decode() if raw else '')
    finally:
        writer.close()
        try:
            await writer.wait_closed()
        except Exception:
            pass


class Patient:
    """A blocking download that doesn't hold the whole robot still while the other end is slow.
    Before every read it waits for something to have arrived, calling tick() meanwhile (the face
    keeps moving, a press on the talk button is noticed), and after `seconds` of nothing it calls
    the download over instead of waiting out the connection's own half minute."""

    def __init__(self, s, tick, seconds=8, stop=None):
        import select
        self.s = s
        self.tick = tick
        self.ms = int(seconds * 1000)
        self.close = s.close
        self.stalled = False        # it gave up waiting
        self.stop = stop            # asked while it waits: true when a person wants it to be quiet
        self.cut = False            # ... and that is why it ended
        self._flow = False
        self.got = 0                # bytes handed over since flow()
        self._poll = select.poll()
        self._poll.register(getattr(s, 'io', s), select.POLLIN)

    def wait(self):
        """True once there is something to read (or the other end hung up)."""
        return self._wait(None)

    def _wait(self, began):
        poll = self._poll
        while True:
            for _ in poll.ipoll(0 if began is None else 30):
                return True
            now = time.ticks_ms()
            if began is None:
                began = now
            elif time.ticks_diff(now, began) > self.ms:
                self.stalled = True
                return False
            self.tick()
            if self.stop and self.stop():
                self.cut = True
                return False

    def flow(self):
        """From here on (the answer's first lines are in) reads take what has arrived and no more.
        A blocking read waits until its whole buffer is full, so one that begins with the last
        bytes that ever arrive would sit there for the connection's full half minute."""
        self.s.setblocking(False)
        self._flow = True

    def readinto(self, buf):
        if not self._flow:
            return self.s.readinto(buf) if self.wait() else 0
        while True:
            n = self.s.readinto(buf)
            if n is not None:
                self.got += n
                return n
            if not self._wait(time.ticks_ms()):
                return 0

    def readline(self):
        if not self.wait():
            raise OSError('nothing came')
        return self.s.readline()


class Answering:
    """Asks "has the other end begun to answer?" of a connection that is still being written to.
    Over an encrypted connection the other end also sends things that are no answer at all
    (session tickets), which look just the same from outside: there the only way to know is to try
    to read. What that read brings is kept in `got`, for whoever reads the answer (Ahead)."""

    def __init__(self, s):
        import select
        self.s = s
        self.got = b''
        self.secure = hasattr(s, 'io')
        self.poller = select.poll()
        self.poller.register(getattr(s, 'sock', s), select.POLLIN)

    def __call__(self):
        if self.got:
            return True
        try:
            if not self.poller.poll(0):
                return False
            if not self.secure:
                return True
            self.s.setblocking(False)
            try:
                first = self.s.read(1)
            finally:
                self.s.settimeout(30)
            if first is None:       # a ticket, or the first part of something
                return False
            self.got = first
            return True             # (nothing at all, b'': it hung up, and that ends a recording too)
        except Exception:
            return False


def answering(s):
    """An Answering for this connection, or None where that can't be asked (and then nothing stops early)."""
    try:
        return Answering(s)
    except Exception:
        return None


class Ahead:
    """A reader whose first bytes were already taken off the connection (by Answering)."""

    def __init__(self, reader, got):
        self.reader = reader
        self.got = got
        self.readexactly = reader.readexactly
        self.read = reader.read

    async def readline(self):
        got, self.got = self.got, b''
        return got + await self.reader.readline()


async def read_head(reader, headers=None, interim=None):
    """Status and content length of an answer. Give it a dict to also get the other headers
    (names in lower case). `interim` is called when the server says it is working on it."""
    while True:
        line = await reader.readline()
        try:
            status = int(line.split(b' ')[1])
        except (IndexError, ValueError):
            raise HttpError(0, 'no answer')
        length = 0
        while True:
            line = await reader.readline()
            if not line or line == b'\r\n':
                break
            k, _, v = line.decode().partition(':')
            k = k.strip().lower()
            if k == 'content-length':
                length = int(v.strip())
            if headers is not None:
                headers[k] = v.strip()
        # A "102" is the server saying it is working on it (it has heard the end of a recording):
        # the real answer follows.
        if status not in (100, 102, 103):
            return status, length
        if status == 102 and interim:
            interim()


async def read_body(reader, length):
    """The whole body. Over Wi-Fi a long answer arrives in pieces, and read(n) hands back only the
    first piece, so it has to be asked for exactly."""
    if not length:
        return await read_all(reader)
    try:
        return await reader.readexactly(length)
    except EOFError:
        raise HttpError(0, 'the answer was cut short')


async def read_all(reader):
    chunks = []
    while True:
        c = await reader.read(512)
        if not c:
            break
        chunks.append(c)
    return b''.join(chunks)


def read_head_blocking(s, headers=None):
    """Status and content length of an HTTP answer on a blocking socket. Give it a dict to also
    get the headers (names in lower case)."""
    line = s.readline()
    try:
        status = int(line.split(b' ')[1])
    except (IndexError, ValueError, AttributeError):
        raise HttpError(0, 'no answer')
    length = 0
    while True:
        line = s.readline()
        if not line or line == b'\r\n':
            break
        k, _, v = line.decode().partition(':')
        k = k.strip().lower()
        if k == 'content-length':
            length = int(v.strip())
        if headers is not None:
            headers[k] = v.strip()
    return status, length


# --- finding the server on the network ------------------------------------------------------

async def discover(robot_id, name, board, port=None, wait_ms=2500):
    """Broadcasts a hello; a pico-bot server on this network answers with its address. The face
    keeps moving while it waits."""
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        try:
            s.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
        except Exception:
            pass
        s.setblocking(False)
        hello = json.dumps({'type': 'picobot.hello', 'id': robot_id, 'name': name, 'board': board}).encode()
        s.sendto(hello, socket.getaddrinfo(BROADCAST, port or DISCOVERY_PORT)[0][-1])
        for _ in range(wait_ms // 50):
            await asyncio.sleep_ms(50)
            try:
                data, _ = s.recvfrom(512)
            except OSError:
                continue
            try:
                answer = json.loads(data)
            except ValueError:
                continue
            if isinstance(answer, dict) and answer.get('type') == 'picobot.server':
                return answer.get('url')
    except Exception:
        pass
    finally:
        s.close()
    return None
