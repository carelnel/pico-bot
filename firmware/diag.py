# Diagnostics: how the board is doing (storage, temperature, why it last restarted), its files for
# the portal's Diagnostics page, and the crash log that main.py writes, sent to the server once.
import os
import sys

import net

TEXT = ('.py', '.json', '.log', '.txt')
LIMIT = 6000


def storage():
    """Bytes free and bytes in total on the board's file system."""
    try:
        s = os.statvfs('/')
        return s[0] * s[3], s[0] * s[2]
    except Exception:
        return None, None


def temperature():
    """The chip's own temperature in °C (a few degrees above the room), where the board can tell."""
    try:
        if sys.platform == 'rp2':
            import machine
            v = machine.ADC(4).read_u16() * 3.3 / 65535
            return round(27 - (v - 0.706) / 0.001721, 1)
        import esp32
        return esp32.mcu_temperature()
    except Exception:
        return None


def reset_cause():
    """Why the board last started, in the server's words: 'power' (plugged in or the reset button),
    'soft' (it restarted itself: an update, new pins, or after a crash), 'watchdog', 'deepsleep'."""
    try:
        import machine
        c = machine.reset_cause()
        if c == machine.PWRON_RESET:
            return 'power'
        if c == getattr(machine, 'DEEPSLEEP_RESET', None):
            return 'deepsleep'
        if hasattr(machine, 'HARD_RESET'):
            # ESP32: HARD_RESET is machine.reset() or a crash of the chip, not a button.
            if c in (machine.HARD_RESET, getattr(machine, 'SOFT_RESET', None)):
                return 'soft'
            if c == machine.WDT_RESET:
                return 'watchdog'
        elif c == machine.WDT_RESET:
            return 'soft'       # a Pico restarts itself through its watchdog
    except Exception:
        pass
    return None


def log_error(e, where=''):
    """Adds an error to error.log, as main.py does for a crash (the server gets it at the next start)."""
    try:
        import time
        with open('error.log', 'a') as f:
            f.write('--- %d s after start%s\n' % (time.ticks_ms() // 1000, (', in ' + where) if where else ''))
            sys.print_exception(e, f)
    except Exception:
        pass


def files():
    out = []
    for name in os.listdir():
        try:
            st = os.stat(name)
            if not st[0] & 0x4000:          # folders are left out
                out.append([name, st[6]])
        except OSError:
            pass
    return out


def _hide(name, text):
    # Wi-Fi passwords and the pairing secret stay on the robot.
    if name.endswith('.json'):
        try:
            import json
            data = json.loads(text)
            for key in ('secret',):
                if key in data:
                    data[key] = '(hidden)'
            for n in data.get('networks') or []:
                if 'password' in n:
                    n['password'] = '(hidden)'
            return json.dumps(data)
        except Exception:
            return text
    if name == 'config.py':
        lines = text.split('\n')
        for i, line in enumerate(lines):
            if 'PASSWORD' in line.split('=')[0] and '=' in line:
                lines[i] = line.split('=')[0] + "= '(hidden)'"
        return '\n'.join(lines)
    return text


def read(name):
    """The end of a text file (the newest lines of a log), as {name, size, text, cut}."""
    if '/' in name or not name.endswith(TEXT):
        raise OSError('only text files can be read')
    size = os.stat(name)[6]
    with open(name) as f:
        if size > LIMIT and not name.endswith('.json'):
            f.seek(size - LIMIT)
            f.readline()                    # start at a whole line
        text = f.read(LIMIT if not name.endswith('.json') else 20000)
    return {'kind': 'file', 'name': name, 'size': size, 'text': _hide(name, text)[:8500], 'cut': size > LIMIT}


def new_crash():
    """What main.py wrote to error.log since the last time it was sent, or None."""
    try:
        size = os.stat('error.log')[6]
    except OSError:
        return None
    state = net.load_state()
    if state.get('logSent') == size:
        return None
    sent = state.get('logSent') or 0
    with open('error.log') as f:
        if size > sent:
            f.seek(max(sent, size - 3500))
        text = f.read(3500)
    state['logSent'] = size
    net.save_state(state)
    return text or None
