# Wi-Fi setup without a keyboard: when the robot can't join any network it knows, it opens its own
# open hotspot ("Pico-Bot-Setup"). Join it with a phone and a page comes up (or open 192.168.4.1):
# pick your Wi-Fi from the list, type its password, done. The robot remembers every network it is
# given, so it can move between home and work.
import json
import socket
import time

import network

AP_NAME = 'Pico-Bot-Setup'
AP_IP = '192.168.4.1'
DNS_PORT = 53
WEB_PORT = 80

PAGE = """<!doctype html><html><head><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1">
<title>Pico-Bot Wi-Fi</title><style>
body{font:16px system-ui,sans-serif;margin:0;background:#0f1420;color:#eef2f8}main{max-width:26rem;margin:auto;padding:1.2rem}
h1{font-size:1.5rem;margin:.4rem 0}p{color:#aab3c5;line-height:1.4}label{display:block;margin:1rem 0 .3rem;font-weight:600}
input,select,button{width:100%%;box-sizing:border-box;font:inherit;padding:.75rem;border-radius:.8rem;border:1px solid #33405a;background:#182033;color:inherit}
button{background:#38bdf8;color:#04212f;border:0;font-weight:700;margin-top:1.2rem}.card{background:#151c2c;border-radius:1rem;padding:1rem;margin-top:1rem}
small{color:#8793aa}a{color:#7dd3fc}.row{display:flex;justify-content:space-between;align-items:center;padding:.35rem 0}
.row button{width:auto;margin:0;padding:.3rem .7rem;background:#2a3550;color:#eef2f8}</style></head><body><main>
<h1>&#129302; %(name)s</h1><p>%(note)s</p>
<form method=post action=/save class=card>
<label for=s>Wi-Fi network</label><select id=s name=ssid>%(options)s<option value="">Another network&hellip;</option></select>
<input name=other placeholder="Network name (if not in the list)" style="margin-top:.5rem">
<label for=p>Password</label><input id=p name=password type=password autocomplete=off>
<label for=u>Server address <small>(leave as it is unless the server moved)</small></label><input id=u name=server value="%(server)s" inputmode=url>
<button>Save and connect</button></form>
<div class=card><b>Networks it remembers</b>%(known)s</div>
<p><small><a href="/">Look for networks again</a></small></p></main></body></html>"""

DONE = """<!doctype html><html><head><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1">
<title>Pico-Bot Wi-Fi</title></head><body style="font:16px system-ui,sans-serif;background:#0f1420;color:#eef2f8;padding:2rem;text-align:center">
<h1>&#128077; Saved</h1><p>%s</p></body></html>"""


def _esc(s):
    return str(s).replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;').replace('"', '&quot;')


def _unquote(s):
    s = s.replace('+', ' ')
    out = bytearray()
    raw = s.encode()
    i = 0
    while i < len(raw):
        c = raw[i]
        if c == 37 and i + 2 < len(raw):
            try:
                out.append(int(raw[i + 1:i + 3], 16))
                i += 3
                continue
            except ValueError:
                pass
        out.append(c)
        i += 1
    return out.decode()


def parse_form(body):
    """'a=1&b=x+y' -> {'a': '1', 'b': 'x y'}"""
    out = {}
    for pair in body.split('&'):
        k, _, v = pair.partition('=')
        if k:
            out[_unquote(k)] = _unquote(v)
    return out


def scan(wlan):
    """Names of the networks in range, strongest first."""
    try:
        found = wlan.scan()
    except Exception:
        return []
    best = {}
    for row in found:
        try:
            name = row[0].decode()
        except Exception:
            continue
        if name and (name not in best or row[3] > best[name]):
            best[name] = row[3]
    return sorted(best, key=lambda n: -best[n])


def _start_ap():
    ap = network.WLAN(network.AP_IF)
    ap.active(True)
    for kwargs in ({'ssid': AP_NAME, 'security': 0}, {'essid': AP_NAME, 'authmode': 0}, {'essid': AP_NAME}):
        try:
            ap.config(**kwargs)
            break
        except Exception:
            pass
    try:
        ap.ifconfig((AP_IP, '255.255.255.0', AP_IP, AP_IP))
    except Exception:
        pass
    return ap


def _dns_answer(query):
    # Every name is this robot: that is what makes a phone pop the setup page up by itself.
    if len(query) < 12:
        return None
    return (query[:2] + b'\x81\x80' + query[4:6] + query[4:6] + b'\x00\x00\x00\x00' + query[12:]
            + b'\xc0\x0c\x00\x01\x00\x01\x00\x00\x00\x3c\x00\x04' + bytes(int(x) for x in AP_IP.split('.')))


def _read_request(conn):
    conn.settimeout(3)
    data = b''
    while b'\r\n\r\n' not in data and len(data) < 4096:
        part = conn.recv(512)
        if not part:
            break
        data += part
    head, _, body = data.partition(b'\r\n\r\n')
    lines = head.decode().split('\r\n')
    first = lines[0].split(' ') if lines and lines[0] else ['GET', '/']
    length = 0
    for line in lines[1:]:
        k, _, v = line.partition(':')
        if k.strip().lower() == 'content-length':
            length = int(v.strip() or 0)
    while len(body) < length and len(body) < 2048:
        part = conn.recv(512)
        if not part:
            break
        body += part
    return first[0], (first[1] if len(first) > 1 else '/'), body.decode()


def _send(conn, body, status='200 OK', extra=''):
    data = body.encode()
    conn.send(('HTTP/1.0 %s\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: %d\r\nCache-Control: no-store\r\n%sConnection: close\r\n\r\n'
               % (status, len(data), extra)).encode())
    conn.send(data)


def run(robot_name, state, default_server, save, tick=None, try_again=None, retry_s=90):
    """Runs the hotspot until a network is saved (returns True), or until try_again() manages to join
    a network it already knew (it is asked every `retry_s` seconds while nobody is using the page:
    after a power cut the router may just have been slower to start than the robot)."""
    sta = network.WLAN(network.STA_IF)
    sta.active(True)
    names = scan(sta)
    ap = _start_ap()
    dns = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    web = socket.socket()
    try:
        dns.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        web.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    except Exception:
        pass
    dns.bind(socket.getaddrinfo('0.0.0.0', DNS_PORT)[0][-1])
    dns.setblocking(False)
    web.bind(socket.getaddrinfo('0.0.0.0', WEB_PORT)[0][-1])
    web.listen(2)
    web.setblocking(False)
    last_used = time.ticks_ms()
    saved = False
    note = 'I could not join a Wi-Fi network I know. Pick yours and I will remember it.'
    try:
        while not saved:
            if tick:
                tick()
            time.sleep_ms(20)
            try:
                query, addr = dns.recvfrom(256)
                answer = _dns_answer(query)
                if answer:
                    dns.sendto(answer, addr)
            except OSError:
                pass
            conn = None
            try:
                conn, _ = web.accept()
            except OSError:
                pass
            if conn:
                last_used = time.ticks_ms()
                try:
                    method, path, body = _read_request(conn)
                    if method == 'POST' and path.startswith('/forget'):
                        gone = parse_form(body).get('ssid', '')
                        state['networks'] = [n for n in state.get('networks', []) if n.get('ssid') != gone]
                        save(state)
                        _send(conn, '', '303 See Other', 'Location: /\r\n')
                    elif method == 'POST':
                        form = parse_form(body)
                        ssid = (form.get('other') or form.get('ssid') or '').strip()
                        server = (form.get('server') or '').strip()
                        if server and '://' not in server:
                            server = 'http://' + server
                        if server and server != (state.get('server') or default_server):
                            state['server'] = server
                        if ssid:
                            nets = [n for n in state.get('networks', []) if n.get('ssid') != ssid]
                            nets.insert(0, {'ssid': ssid, 'password': form.get('password', '')})
                            state['networks'] = nets[:8]
                        save(state)
                        if ssid:
                            _send(conn, DONE % ('I am joining <b>%s</b> now. This hotspot goes away; if it comes back, the password was wrong.' % _esc(ssid)))
                            saved = True
                        else:
                            _send(conn, '', '303 See Other', 'Location: /\r\n')
                    elif path == '/' or path.startswith('/?'):
                        if path.startswith('/?'):
                            names = scan(sta) or names
                        known = ''.join('<form class=row method=post action=/forget><span>%s</span><input type=hidden name=ssid value="%s"><button>Forget</button></form>'
                                        % (_esc(n.get('ssid')), _esc(n.get('ssid'))) for n in state.get('networks', []))
                        _send(conn, PAGE % {
                            'name': _esc(robot_name), 'note': note,
                            'options': ''.join('<option>%s</option>' % _esc(n) for n in names),
                            'server': _esc(state.get('server') or default_server),
                            'known': known or '<p><small>None yet, besides the one it was built with.</small></p>',
                        })
                    else:
                        # Phones ask for odd addresses to see whether they are online: send them to the page.
                        _send(conn, '', '302 Found', 'Location: http://%s/\r\n' % AP_IP)
                except Exception as e:
                    print('setup page:', e)
                finally:
                    conn.close()
            if try_again and time.ticks_diff(time.ticks_ms(), last_used) > retry_s * 1000:
                last_used = time.ticks_ms()
                if try_again():
                    return False
    finally:
        web.close()
        dns.close()
        time.sleep_ms(600)   # let the last page go out
        ap.active(False)
    return True
