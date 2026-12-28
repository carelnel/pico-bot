# Pico-Bot board test 2: Wi-Fi and the way to the server.
# Lists the networks the board can hear, joins yours, and asks the Pico-Bot server for an answer.
# Says which of those three steps fails, and why.
#
# Run it from Thonny. Nothing is saved on the board:
#   1. Press the red Stop button, so the robot's own program pauses.
#   2. File > New, paste this whole file, and press the green Run button (F5).
#   3. Answer in the Shell at the bottom: y and Enter for yes, Enter alone for no.

import sys
import time

import network

# --- board (the portal's Help page fills this in for your board) ---
BOARD_NAME = 'FireBeetle 2 ESP32-S3'
PREFIX = 'IO'
SILK = {0: 'D9', 1: 'SDA', 2: 'SCL', 3: 'D2', 4: 'A0', 5: 'A1', 6: 'A2', 7: 'D5', 8: 'A3', 9: 'D7', 10: 'A4', 11: 'A5', 12: 'D12', 13: 'D11', 14: 'D10', 15: 'MOSI', 16: 'MISO', 17: 'SCK', 18: 'D6', 21: 'D13', 38: 'D3', 43: 'TX', 44: 'RX', 47: 'D14'}
HEADER = (17, 15, 16, 2, 1, 0, 9, 18, 7, 38, 3, 43, 44, 47, 11, 10, 8, 6, 5, 4, 21, 12, 13, 14)
PINS = {'lcd_sck': 17, 'lcd_mosi': 15, 'lcd_cs': 18, 'lcd_dc': 3, 'lcd_rst': 38, 'lcd_bl': 21, 'mx_clk': 12, 'mx_din': 11, 'mx_cs': 10, 'np_pin': 11, 'mic_sck': 13, 'mic_ws': 14, 'mic_sd': 16, 'amp_bclk': 9, 'amp_lrc': 4, 'amp_din': 5, 'servo_left': 7, 'servo_right': 8, 'touch_pin': 1, 'touch_sda': 1, 'touch_scl': 2, 'talk_button': 0, 'presence_pin': 1, 'enc_clk': 6, 'enc_dt': 47, 'enc_sw': 2, 'btn_left': 43, 'btn_center': 44, 'btn_right': 0}
LCD_SPI_ID = 2
FILES = ('main.py', 'picobot.py', 'net.py', 'gc9a01.py', 'face.py', 'life.py', 'decor.py', 'chest.py', 'audio.py', 'motion.py', 'touch.py', 'wake.py', 'clock.py', 'startup.py', 'setup.py', 'inputs.py', 'diag.py', 'ota.py', 'rescue.py', 'show.py', 'checkup.py', 'probe.py', 'speed.py', 'picture.py', 'playing.py', 'ticker.py', 'sketch.py', 'chest_frames.py', 'face_data.py', 'moves_data.py', 'season_data.py', 'clock_data.py', 'startup_data.py', 'setup_data.py', 'roots.py', 'version.py', 'config.py')
# --- end board ---

try:
    import config    # the robot's own settings, when its files are on the board already
    PINS.update(config.PINS)
    FROM = 'config.py on the board'
except ImportError:
    config = None
    FROM = 'the standard wiring for the ' + BOARD_NAME


def pin(key):
    """How a wire's pin is printed on the board: 'IO17 (SCK)' or 'GP10'."""
    n = PINS.get(key, -1) if isinstance(key, str) else key
    if n is None or n < 0:
        return 'no pin'
    return '%s%d (%s)' % (PREFIX, n, SILK[n]) if n in SILK else '%s%d' % (PREFIX, n)


def ask(question):
    """True for yes. Enter alone means no."""
    return input(question + ' [y/N] ').strip().lower().startswith('y')


def say(*lines):
    for line in lines:
        print(line)


say('', 'Pico-Bot board test 2: Wi-Fi and the way to the server.', '')

ssid = getattr(config, 'WIFI_SSID', '') if config else ''
password = getattr(config, 'WIFI_PASSWORD', '') if config else ''
server = getattr(config, 'SERVER_URL', '') if config else ''
try:
    import json
    state = json.load(open('robot.json'))
    server = state.get('server') or server
    known = state.get('networks') or []
except Exception:
    known = []

wlan = network.WLAN(network.STA_IF)
wlan.active(True)
try:
    wlan.disconnect()
except Exception:
    pass
time.sleep_ms(500)

# --- what is in the air
say('Looking for networks (5 seconds)...')
try:
    found = wlan.scan()
except Exception as e:
    found = []
    say('The scan failed: %s' % e)
names = {}
for net in found:
    name = net[0].decode('utf-8', 'ignore') if isinstance(net[0], (bytes, bytearray)) else str(net[0])
    if name and (name not in names or net[3] > names[name][0]):
        names[name] = (net[3], net[2])
if not names:
    say('No network was found at all.',
        '  - These boards only hear 2.4 GHz Wi-Fi. A router set to 5 GHz only is invisible to them.',
        '  - Move the board closer to the router and run this again.',
        '  - A FireBeetle or ESP32-S3 with a bent or covered antenna end (the zig-zag trace) hears poorly:',
        '    keep metal, the speaker and your hand away from that end of the board.')
else:
    say('%d networks in range, strongest first:' % len(names))
    for name, (rssi, channel) in sorted(names.items(), key=lambda kv: -kv[1][0]):
        bars = 4 if rssi > -55 else 3 if rssi > -67 else 2 if rssi > -78 else 1
        say('  %s%s  %-32s  %d dBm, channel %d' % ('#' * bars, '.' * (4 - bars), name, rssi, channel))

if not ssid:
    say('', 'No Wi-Fi name is in config.py (or the robot\'s files are not on the board).')
    ssid = input('Type the name of your Wi-Fi exactly, or press Enter to stop here: ').strip()
    if ssid:
        password = input('Its password: ')
if not ssid:
    say('', 'RESULT: stopped before connecting. The list above shows what the board can hear.')
    raise SystemExit

say('', 'The robot is set up for the network "%s".' % ssid)
if names and ssid not in names:
    close = [n for n in names if n.lower() == ssid.lower() or n.strip() == ssid.strip()]
    say('  That name is NOT in the list above.')
    if close:
        say('  But "%s" is: capital letters and spaces count. Build the files again with the name spelled exactly so.' % close[0])
    else:
        say('  - Is it a 5 GHz-only network? The board needs 2.4 GHz (many routers have both under one name; some',
            '    have a separate name ending in -5G: use the other one).',
            '  - Is the name spelled exactly as in the list on your phone?',
            '  - A hidden network does not show in a scan; connecting may still work.')
elif names:
    rssi = names[ssid][0]
    if rssi < -78:
        say('  It is in range but weak (%d dBm). Expect dropouts: move the robot or the router closer.' % rssi)
    else:
        say('  It is in range (%d dBm).' % rssi)

# --- joining it
say('', 'Connecting...')
wlan.connect(ssid, password)
status = None
for _ in range(200):
    if wlan.isconnected():
        break
    status = wlan.status()
    time.sleep_ms(100)
if not wlan.isconnected():
    status = wlan.status()
    reasons = {}
    for name, why in (('STAT_WRONG_PASSWORD', 'the password is wrong'), ('STAT_NO_AP_FOUND', 'the network was not found'),
                      ('STAT_CONNECT_FAIL', 'the router refused the connection'), ('STAT_ASSOC_FAIL', 'the router refused the connection'),
                      ('STAT_HANDSHAKE_TIMEOUT', 'the password is most likely wrong'), ('STAT_BEACON_TIMEOUT', 'the signal is too weak')):
        if hasattr(network, name):
            reasons[getattr(network, name)] = why
    say('RESULT: could not join "%s": %s (status %s).' % (ssid, reasons.get(status, 'no answer in 20 seconds'), status),
        '  - Check the password: capital letters count, and so does a space at the end.',
        '  - WPA3-only networks do not work with these boards: set the router to WPA2 or WPA2/WPA3.',
        '  - Some routers block new devices (a "MAC filter" or "access control"): allow this one.',
        '  To change the Wi-Fi without rebuilding: leave it switched on for a minute. Its face shows a QR code;',
        '  join the network "Pico-Bot-Setup" with your phone and pick the Wi-Fi there.')
    raise SystemExit
ip = wlan.ifconfig()
say('Connected. The board\'s address is %s (router %s).' % (ip[0], ip[2]))

# --- the server
if not server:
    say('', 'RESULT: Wi-Fi works. No server address is known yet (it is in config.py once the robot\'s files are on the board).')
    raise SystemExit
say('', 'Asking the Pico-Bot server at %s ...' % server)
try:
    import socket
    rest = server.split('://', 1)[-1].rstrip('/')
    host, _, port = rest.partition(':')
    port = int(port or 80)
    if server.startswith('https'):
        say('  The address starts with https. Robots talk plain http to the server: use http://%s:8095' % host)
    addr = socket.getaddrinfo(host, port)[0][-1]
    s = socket.socket()
    s.settimeout(6)
    s.connect(addr)
    s.send(b'GET /api/health HTTP/1.0\r\nHost: %s\r\n\r\n' % host.encode())
    answer = b''
    while len(answer) < 2000:
        part = s.recv(500)
        if not part:
            break
        answer += part
    s.close()
    text = answer.decode('utf-8', 'ignore')
    if '"version"' in text:
        version = text.split('"version":"', 1)[1].split('"', 1)[0]
        say('RESULT: everything works. Wi-Fi is connected and the server answers (Pico-Bot %s).' % version,
            '  If the robot still shows NO SRV, its own files are the problem: run test 1.')
    elif text.startswith('HTTP/'):
        say('RESULT: something answers at %s, but it is not a Pico-Bot server (%s).' % (server, text.split('\r\n', 1)[0]),
            '  Check the port: the portal usually lives on 8095. The address on the portal\'s Build & flash page is the right one.')
    else:
        say('RESULT: the connection opened but nothing sensible came back. Is that the right port?')
except OSError as e:
    code = e.args[0] if e.args else 0
    say('RESULT: Wi-Fi works, but the server at %s did not answer (%s).' % (server, e))
    if code in (111, 104):   # refused / reset
        say('  The machine is there but nothing listens on that port. On the server run: pico-bot doctor')
    else:
        say('  - Is the address right? On the server, "pico-bot status" prints it. It changes when the router hands',
            '    out a new one: give the server a fixed (reserved) address in your router.',
            '  - Is the server on the same network? A guest Wi-Fi, or "AP isolation" / "client isolation" in the',
            '    router, keeps wireless devices from reaching others: switch that off, or use the main network.',
            '  - On the server, run: pico-bot doctor (it checks the firewall and the ports).',
            '  A robot whose server moved finds it again by itself when both are on the same network.')
