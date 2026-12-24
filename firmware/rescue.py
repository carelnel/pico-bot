# Rescue mode: what main.py starts when the robot crashed three times in a row. No face, no chest,
# no sound: only what is needed to be fixed from the portal without a cable. It joins the Wi-Fi,
# checks in with the server (which shows it as being in rescue mode and gets the crash report),
# and waits for one of two things: an update, or the Restart button. Nothing here restarts the
# board by itself, so Thonny can connect and Ctrl+C stops it.
import gc
import time

try:
    import asyncio
except ImportError:
    import uasyncio as asyncio

import config
import net


def _show(*lines):
    """A few words on the screen, if the screen still works. Its own drawing, so that a broken
    face.py can't get in the way."""
    try:
        import framebuf
        import machine

        from gc9a01 import GC9A01
        p = config.PINS
        spi = machine.SPI(config.LCD_SPI_ID, baudrate=config.LCD_BAUD, polarity=0, phase=0,
                          sck=machine.Pin(p['lcd_sck']), mosi=machine.Pin(p['lcd_mosi']), miso=None)
        d = GC9A01(spi, p['lcd_cs'], p['lcd_dc'], p['lcd_rst'], p.get('lcd_bl', -1), config.LCD_MADCTL)
        d.fill(0)
        d.brightness(40)
        y = 120 - len(lines) * 14
        for line in lines:
            line = str(line)[:13]
            if not line:
                y += 12
                continue
            w = len(line) * 8
            small = framebuf.FrameBuffer(bytearray(w * 8 // 8), w, 8, framebuf.MONO_HLSB)
            small.text(line, 0, 0, 1)
            big = bytearray(w * 2 * 16 * 2)
            fb = framebuf.FrameBuffer(big, w * 2, 16, framebuf.RGB565)
            for py in range(8):
                for px in range(w):
                    if small.pixel(px, py):
                        fb.fill_rect(px * 2, py * 2, 2, 2, 0xFFFF)
            d.blit(big, (240 - w * 2) // 2, y, w * 2, 16)
            y += 28
    except Exception as e:
        print('rescue: no screen:', e)


async def _main(fails):
    _show('RESCUE', 'MODE', '', 'UPDATE ME', 'IN THE PORTAL')
    gc.collect()
    wlan = None
    while not wlan:
        try:
            wlan = net.join_known(config.WIFI_SSID, config.WIFI_PASSWORD, config.ROBOT_NAME)
        except Exception as e:
            print('rescue: wifi:', e)
        if not wlan:
            await asyncio.sleep(15)
    me = net.identity()
    state = net.load_state()
    server = net.Server(state.get('server') or config.SERVER_URL, me['id'], me['secret'], state.get('link'))

    async def discover():
        return await net.discover(me['id'], config.ROBOT_NAME, config.BOARD)

    def ssid():
        try:
            return wlan.config('ssid')
        except Exception:
            return None
    server.where = ssid
    if server.guarded():
        # It knows an away address: home first, then that one, so it can be rescued from anywhere.
        try:
            await server.reach(ssid(), discover)
        except Exception as e:
            print('rescue:', e)
    try:
        from version import VERSION as version
    except Exception:
        version = state.get('firmware') or config.FIRMWARE_VERSION
    print('rescue: on the Wi-Fi at', net.address(wlan), '- waiting for the portal')
    events = [{'type': 'log', 'detail': 'It is in rescue mode|It crashed %d times in a row and stopped trying. Update it or press Restart; the crash report says what went wrong.' % fails}]
    try:
        import ota
        events += [{'type': 'log', 'detail': n} for n in ota.take_notes()]
    except Exception:
        pass
    try:
        import diag
        crash = diag.new_crash()
        if crash:
            await server.request('POST', '/api/device/report', {'kind': 'crash', 'text': crash})
    except Exception as e:
        print('rescue: crash report not sent:', e)
    done = []
    version_seen = None
    failures = 0
    while True:
        body = {'state': {'mode': 'rescue', 'expression': 'rescue', 'uptime': time.ticks_ms() // 1000,
                          'freeMemory': gc.mem_free(), 'firmware': version, 'ip': net.address(wlan),
                          'rssi': net.signal(wlan), 'link': server.route},
                'configVersion': version_seen, 'done': done[:], 'events': events[:]}
        try:
            answer = await server.request('POST', '/api/device/heartbeat', body)
            failures = 0
            done = done[len(body['done']):]
            events = events[len(body['events']):]
            if answer.get('config'):
                version_seen = answer['config'].get('version')
            for cmd in answer.get('commands', []):
                kind = cmd.get('type')
                if kind == 'update':
                    import ota
                    try:
                        names = cmd.get('files')
                        ota.fetch(server, names)
                        ota.swap(names, cmd.get('version'), version)
                    except Exception as e:
                        done.append({'id': cmd['id'], 'ok': False, 'error': str(e)[:180]})
                        continue
                    done.append({'id': cmd['id'], 'ok': True})
                elif kind == 'reboot':
                    done.append({'id': cmd['id'], 'ok': True})
                else:
                    done.append({'id': cmd['id'], 'ok': False, 'error': 'It is in rescue mode: update it or restart it first.'})
                    continue
                try:
                    await server.request('POST', '/api/device/heartbeat', {'done': done})
                except Exception:
                    pass
                net.restart()
        except Exception as e:
            print('rescue: check-in failed:', e)
            failures += 1
            if failures % 6 == 0 or (failures == 2 and server.guarded()):
                try:
                    if not wlan.isconnected():
                        wlan = net.join_known(config.WIFI_SSID, config.WIFI_PASSWORD, config.ROBOT_NAME) or wlan
                    elif server.guarded():
                        await server.reach(ssid(), discover)
                    else:
                        found = await discover()
                        if found:
                            server.set_url(found)
                except Exception as e2:
                    print('rescue:', e2)
        gc.collect()
        await asyncio.sleep(5)


def run(fails=0):
    # A fresh loop: after a crash the old one still holds the robot's stopped jobs.
    asyncio.new_event_loop()
    asyncio.run(_main(fails))
