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
        if isinstance(value, dict) and isinstance(cfg.get(key), dict):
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
        try:
            wlan.disconnect()
        except Exception:
            pass
    return None


def connect_wifi(ssid, password, hostname, tick=None, timeout_s=30):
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
    if not wlan.isconnected():
        wlan.connect(ssid, password)
        start = time.ticks_ms()
        while not wlan.isconnected():
            if time.ticks_diff(time.ticks_ms(), start) > timeout_s * 1000:
                return None
            if tick:
                tick()
            time.sleep_ms(50)
    return wlan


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
            raw = await reader.read(length) if length else await read_all(reader)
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
        s.settimeout(30)
        s.connect(addr)
        head = '%s %s%s HTTP/1.0\r\n%sContent-Length: %d\r\n%s\r\n' % (
            method, self.base, path, self._headers(), length, extra_headers)
        s.write(head.encode())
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


async def read_all(reader):
    chunks = []
    while True:
        c = await reader.read(512)
        if not c:
            break
        chunks.append(c)
    return b''.join(chunks)


def read_head_blocking(s):
    """Status and content length of an HTTP answer on a blocking socket."""
    line = s.readline()
    try:
        status = int(line.split(b' ')[1])
    except (IndexError, ValueError):
        raise HttpError(0, 'no answer')
    length = 0
    while True:
        line = s.readline()
        if not line or line == b'\r\n':
            break
        k, _, v = line.decode().partition(':')
        if k.strip().lower() == 'content-length':
            length = int(v.strip())
    return status, length


# --- finding the server on the network ------------------------------------------------------

def discover(robot_id, name, board, port=41234, wait_ms=2500):
    """Broadcasts a hello; a pico-bot server on this network answers with its address."""
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
    except Exception:
        pass
    s.settimeout(wait_ms / 1000)
    hello = json.dumps({'type': 'picobot.hello', 'id': robot_id, 'name': name, 'board': board}).encode()
    try:
        s.sendto(hello, ('255.255.255.255', port))
        data, _ = s.recvfrom(512)
        answer = json.loads(data)
        if answer.get('type') == 'picobot.server':
            return answer.get('url')
    except Exception:
        return None
    finally:
        s.close()
