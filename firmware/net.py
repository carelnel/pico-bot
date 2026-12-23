# Wi-Fi, the robot's identity, and talking to the server over plain HTTP.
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

def known_networks(first_ssid, first_password):
    """The network it was built with, then every one it was given since (portal or setup page)."""
    nets = [n for n in load_state().get('networks', []) if n.get('ssid')]
    if first_ssid and not any(n['ssid'] == first_ssid for n in nets):
        nets.append({'ssid': first_ssid, 'password': first_password})
    return nets


def join_known(first_ssid, first_password, hostname, tick=None):
    """Joins the strongest network it knows that is in range. None when there is none (or none let it in)."""
    nets = known_networks(first_ssid, first_password)
    wlan = network.WLAN(network.STA_IF)
    wlan.active(True)
    if wlan.isconnected():
        return wlan
    # A chip that lost its network keeps trying to get back by itself, and while it does it refuses
    # both a scan and a new connect() (ESP32). Stop that first.
    _stop_trying(wlan)
    try:
        seen = [row[0].decode() for row in sorted(wlan.scan(), key=lambda r: -r[3])]
    except Exception:
        seen = None
    order = [n for name in (seen or []) for n in nets if n['ssid'] == name]
    if seen is None or not order:
        # The scan failed, or the network hides its name: try them all, briefly.
        order = nets
    tried = []
    for n in order:
        if n['ssid'] in tried:
            continue
        tried.append(n['ssid'])
        joined = connect_wifi(n['ssid'], n.get('password', ''), hostname, tick, 20)
        if joined:
            return joined
        _stop_trying(wlan)
    return None


def _stop_trying(wlan):
    try:
        wlan.disconnect()
    except Exception:
        pass


def connect_wifi(ssid, password, hostname, tick=None, timeout_s=30):
    """Joins one network. None when it didn't work out (wrong password, out of range, the chip said no)."""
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
        wlan.connect(ssid, password)
    except OSError:
        # Still busy with an earlier try (an ESP32 says "Wifi Internal Error"): stop that, try once more.
        _stop_trying(wlan)
        time.sleep_ms(200)
        try:
            wlan.connect(ssid, password)
        except OSError as e:
            print('wifi:', e)
            return None
    wrong = getattr(network, 'STAT_WRONG_PASSWORD', None)
    absent = getattr(network, 'STAT_NO_AP_FOUND', None)
    start = time.ticks_ms()
    while not wlan.isconnected():
        waited = time.ticks_diff(time.ticks_ms(), start)
        if waited > timeout_s * 1000:
            return None
        try:
            st = wlan.status()
        except Exception:
            st = None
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

class HttpError(Exception):
    def __init__(self, status, body=''):
        super().__init__('HTTP %d %s' % (status, body[:80]))
        self.status = status


def split_url(url):
    rest = url.split('://', 1)[-1]
    host_port, _, base = rest.partition('/')
    host, _, port = host_port.partition(':')
    return host, int(port or 80), ('/' + base).rstrip('/')


class Server:
    def __init__(self, url, robot_id, secret):
        self.set_url(url)
        self.id = robot_id
        self.secret = secret

    def set_url(self, url):
        self.url = url.rstrip('/')
        self.host, self.port, self.base = split_url(self.url)

    def _headers(self, extra=''):
        return ('Host: %s:%d\r\nX-Robot-Id: %s\r\nAuthorization: Bearer %s\r\nConnection: close\r\n%s'
                % (self.host, self.port, self.id, self.secret, extra))

    async def request(self, method, path, body=None, timeout=10):
        """JSON in, JSON out, without stopping the animations while waiting."""
        return await asyncio.wait_for(self._request(method, path, body), timeout)

    async def _request(self, method, path, body):
        data = json.dumps(body).encode() if body is not None else b''
        reader, writer = await asyncio.open_connection(self.host, self.port)
        try:
            head = '%s %s%s HTTP/1.0\r\n%sContent-Type: application/json\r\nContent-Length: %d\r\n\r\n' % (
                method, self.base, path, self._headers(), len(data))
            writer.write(head.encode() + data)
            await writer.drain()
            status, length = await read_head(reader)
            raw = await read_body(reader, length)
            text = raw.decode() if raw else ''
            if status >= 400:
                raise HttpError(status, text)
            return json.loads(text) if text else {}
        finally:
            writer.close()
            try:
                await writer.wait_closed()
            except Exception:
                pass

    def open_stream(self, method, path, length, extra_headers=''):
        """A blocking socket with the request line and headers sent; the caller writes the body."""
        addr = socket.getaddrinfo(self.host, self.port)[0][-1]
        s = socket.socket()
        try:
            # Everything stands still while this connects, so it gets a few seconds, not thirty:
            # a server that is there answers at once.
            s.settimeout(5)
            s.connect(addr)
            s.settimeout(30)
            head = '%s %s%s HTTP/1.0\r\n%sContent-Length: %d\r\n%s\r\n' % (
                method, self.base, path, self._headers(), length, extra_headers)
            s.write(head.encode())
        except Exception:
            s.close()
            raise
        return s


async def read_head(reader):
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
        if k.strip().lower() == 'content-length':
            length = int(v.strip())
    return status, length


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
        elif headers is not None:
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
