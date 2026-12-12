# The pico-bot itself: connects to Wi-Fi, says hello to the server, shows its pairing code, then
# checks in every couple of seconds for things to do, while the face and chest keep animating.
import gc
import sys
import time

import machine

try:
    import asyncio
except ImportError:
    import uasyncio as asyncio

import config
import net
from chest import Chest, Max7219, NeoMatrix
from face import Face
from gc9a01 import GC9A01

P = config.PINS


def _talk_button():
    pin = P.get('talk_button', -1)
    if pin is None or pin < 0:
        try:
            import rp2
            return lambda: rp2.bootsel_button() == 1
        except ImportError:
            return lambda: False
    b = machine.Pin(pin, machine.Pin.IN, machine.Pin.PULL_UP)
    return lambda: b.value() == 0


class Robot:
    def __init__(self):
        self.cfg = config.DEFAULTS
        spi = machine.SPI(config.LCD_SPI_ID, baudrate=config.LCD_BAUD, polarity=0, phase=0,
                          sck=machine.Pin(P['lcd_sck']), mosi=machine.Pin(P['lcd_mosi']))
        self.display = GC9A01(spi, P['lcd_cs'], P['lcd_dc'], P['lcd_rst'], P.get('lcd_bl', -1), config.LCD_MADCTL)
        self.face = Face(self.display, self.cfg['face'], config.NEURAL_SIZE)
        drv = None
        if config.MATRIX == 'max7219':
            drv = Max7219(P['mx_clk'], P['mx_din'], P['mx_cs'])
        elif config.MATRIX == 'ws2812':
            drv = NeoMatrix(P['np_pin'], self.cfg['chest'].get('serpentine', False))
        self.chest = Chest(drv, self.cfg['chest'])
        self.audio = None
        if config.AUDIO:
            from audio import Audio
            self.audio = Audio(P, config.MIC_SHIFT)
            self.audio.volume = self.cfg['voice'].get('volume', 70)
        self.motion = None
        if config.SERVOS:
            from motion import Motion
            self.motion = Motion(P, self.cfg['motion'])
        self.touch = None
        if config.TOUCH != 'none':
            from touch import Touch
            self.touch = Touch(config.TOUCH, P)
        self.talk = _talk_button()
        self.mode = 'idle'
        self.done = []
        self.events = []
        self.config_version = None
        self.last_active = time.ticks_ms()
        self.revert_at = None
        self.busy = False
        self.server = None
        self.wlan = None
        self.wake = None
        if self.audio:
            from wake import WakeStream
            self.wake = WakeStream(self)

    # --- small helpers ------------------------------------------------------------------

    def tick(self):
        """Advances every animation by one step. Also called from inside long blocking jobs."""
        self.face.tick()
        self.chest.tick()

    def idle(self):
        self.mode = 'idle'
        self.face.neural(False)
        self.face.set(self.cfg['face'].get('idleExpression', 'neutral'))
        self.chest.play(self.cfg['chest'].get('idleAnimation', 'heartbeat'))

    def express(self, expression, seconds=None):
        self.face.set(expression)
        self.revert_at = time.ticks_add(time.ticks_ms(), int(seconds * 1000)) if seconds else None

    def poke(self):
        self.last_active = time.ticks_ms()
        if self.mode == 'sleeping':
            self.face.configure(self.cfg['face'])
            self.idle()

    def go_to_sleep(self):
        self.mode = 'sleeping'
        self.face.neural(False)
        self.face.set('sleepy')
        self.chest.play('sleeping')
        self.display.brightness(max(5, self.cfg['face'].get('brightness', 80) // 4))

    def listen(self, keep_going=None):
        """Talk button, long touch or the portal: through the wake word stream when it's running."""
        if self.wake and self.wake.connected:
            self.wake.request_listen()
        else:
            asyncio.create_task(self.converse(keep_going))

    def apply_config(self, cfg):
        self.cfg = cfg
        self.config_version = cfg.get('version')
        self.face.configure(cfg['face'])
        self.chest.configure(cfg['chest'])
        if self.audio:
            self.audio.volume = cfg['voice'].get('volume', 70)
        if self.motion:
            self.motion.configure(cfg['motion'])
        if self.mode == 'idle':
            self.idle()

    # --- start up -----------------------------------------------------------------------

    def connect(self):
        self.face.set('sleepy')
        self.chest.play('wifi')
        while True:
            self.wlan = net.connect_wifi(config.WIFI_SSID, config.WIFI_PASSWORD, config.ROBOT_NAME, self.tick)
            if self.wlan:
                return
            # Couldn't join: show it, wait a little, try again.
            self.face.show_text('WI-FI', '?')
            self.chest.play('warning')
            for _ in range(200):
                self.chest.tick()
                time.sleep_ms(50)
            self.face.set('sleepy')
            self.chest.play('wifi')

    async def pair(self):
        """Says hello until a person types the code shown on the face into the portal."""
        me = net.identity()
        state = net.load_state()
        url = state.get('server') or config.SERVER_URL
        self.server = net.Server(url, me['id'], me['secret'])
        hello = {
            'id': me['id'], 'secret': me['secret'], 'name': config.ROBOT_NAME, 'board': config.BOARD,
            'firmware': config.FIRMWARE_VERSION, 'ip': self.wlan.ifconfig()[0],
            'capabilities': {'matrix': config.MATRIX, 'audio': config.AUDIO, 'servos': config.SERVOS, 'touch': config.TOUCH},
        }
        shown = None
        failures = 0
        while True:
            try:
                answer = await self.server.request('POST', '/api/device/announce', hello)
                failures = 0
                if answer.get('status') == 'paired':
                    if shown:
                        self.face.set('happy')
                    return
                code = answer.get('code')
                if code and code != shown:
                    self.face.show_text('PAIR', code)
                    self.chest.play('notification')
                    shown = code
            except Exception as e:
                failures += 1
                print('hello failed:', e)
                if failures >= 3:
                    # Maybe the server moved: ask the network.
                    found = net.discover(me['id'], config.ROBOT_NAME, config.BOARD)
                    if found and found != self.server.url:
                        print('server found at', found)
                        self.server.set_url(found)
                        state = net.load_state()
                        state['server'] = found
                        net.save_state(state)
                    failures = 0
                    if not shown:
                        self.face.show_text('NO', 'SRV')
                        self.chest.play('warning')
            await asyncio.sleep_ms(3000)

    # --- the running robot ---------------------------------------------------------------

    async def animate(self):
        while True:
            if not self.busy:
                self.tick()
            await asyncio.sleep_ms(40)

    async def watch_inputs(self):
        held = False
        while True:
            await asyncio.sleep_ms(60)
            now = time.ticks_ms()
            if self.revert_at and time.ticks_diff(now, self.revert_at) > 0:
                self.revert_at = None
                if self.mode == 'idle':
                    self.face.set(self.cfg['face'].get('idleExpression', 'neutral'))
            sleep_after = self.cfg['face'].get('sleepAfterMinutes', 30)
            if sleep_after and self.mode == 'idle' and time.ticks_diff(now, self.last_active) > sleep_after * 60000:
                self.mode = 'sleeping'
                self.face.set('sleepy')
                self.chest.play('sleeping')
                self.display.brightness(max(5, self.cfg['face'].get('brightness', 80) // 4))
            if self.touch:
                t = self.touch.poll()
                if t == 'tap':
                    self.poke()
                    self.events.append({'type': 'touch'})
                    self.express('happy', 3)
                    self.chest.play('happy', 3)
                    if self.motion:
                        self.motion.gesture('flap')
                elif t == 'hold' and self.audio and not self.busy:
                    self.events.append({'type': 'hold'})
                    self.listen()
            pressed = self.talk()
            if pressed and not held and self.audio and not self.busy:
                self.events.append({'type': 'button'})
                self.listen(self.talk)
            held = pressed

    async def heartbeat(self):
        failures = 0
        while True:
            body = {
                'state': {'expression': self.face.expression if self.face.mode == 'eyes' else self.face.mode,
                          'chest': self.chest.key, 'mode': self.mode, 'uptime': time.ticks_ms() // 1000,
                          'freeMemory': gc.mem_free(), 'rssi': self.wlan.status('rssi') if self.wlan else None,
                          'ip': self.wlan.ifconfig()[0] if self.wlan else None, 'firmware': config.FIRMWARE_VERSION},
                'configVersion': self.config_version,
                'done': self.done[:],
                'events': self.events[:],
            }
            poll = 2000
            try:
                answer = await self.server.request('POST', '/api/device/heartbeat', body)
                self.done = self.done[len(body['done']):]
                self.events = self.events[len(body['events']):]
                failures = 0
                poll = answer.get('pollMs', 2000)
                if answer.get('config'):
                    self.apply_config(answer['config'])
                for cmd in answer.get('commands', []):
                    await self.run(cmd)
            except net.HttpError as e:
                if e.status == 401:
                    # The server forgot this robot (it was removed): start over with a new pairing.
                    net.forget_pairing()
                    machine.reset()
                failures += 1
            except Exception as e:
                print('heartbeat failed:', e)
                failures += 1
            if failures and failures % 5 == 0:
                # Lost touch: rejoin the Wi-Fi if it dropped, and if the Wi-Fi is fine, the server may
                # have moved (a new address after a restart): ask the network where it is now.
                self.chest.play('wifi', 4)
                if not self.wlan.isconnected():
                    self.connect()
                    self.idle()
                elif failures % 10 == 0:
                    me = net.identity()
                    found = net.discover(me['id'], config.ROBOT_NAME, config.BOARD)
                    if found and found != self.server.url:
                        print('server found at', found)
                        self.server.set_url(found)
                        state = net.load_state()
                        state['server'] = found
                        net.save_state(state)
            gc.collect()
            await asyncio.sleep_ms(poll)

    async def run(self, cmd):
        kind = cmd.get('type')
        ok, error = True, None
        if kind not in ('thinking', 'sleep'):
            self.poke()
        try:
            if kind == 'expression':
                self.face.neural(False)
                self.express(cmd['name'], cmd.get('seconds'))
            elif kind == 'chest':
                self.chest.play(cmd['name'], cmd.get('seconds'))
            elif kind == 'gesture':
                if self.motion:
                    self.motion.gesture(cmd['name'])
                else:
                    ok, error = False, 'no servos fitted'
            elif kind == 'servo':
                if self.motion:
                    self.motion.set(cmd.get('neck'), cmd.get('left'), cmd.get('right'))
                else:
                    ok, error = False, 'no servos fitted'
            elif kind == 'say':
                await self.say(cmd.get('text', ''), cmd.get('audio'), cmd.get('expression'), cmd.get('chest'), cmd.get('gesture'))
            elif kind == 'sleep':
                self.go_to_sleep()
            elif kind == 'listen':
                if self.audio and not self.busy:
                    self.listen()
                else:
                    ok, error = False, 'no microphone fitted' if not self.audio else 'busy'
            elif kind == 'thinking':
                self.thinking(cmd.get('on', True))
            elif kind == 'text':
                self.face.show_text(cmd.get('text', '')[:12])
                self.revert_at = time.ticks_add(time.ticks_ms(), int(cmd.get('seconds', 5) * 1000))
            elif kind == 'identify':
                self.express('happy', 4)
                self.chest.play('heartbeat', 4)
                if self.motion:
                    self.motion.gesture('wave')
                if self.audio:
                    self.audio.beep(880, 120)
                    self.audio.beep(1320, 160)
            elif kind == 'reboot':
                self.done.append({'id': cmd['id'], 'ok': True})
                await self.server.request('POST', '/api/device/heartbeat', {'done': self.done})
                machine.reset()
            else:
                ok, error = False, 'unknown command ' + str(kind)
        except Exception as e:
            ok, error = False, str(e)[:180]
        self.done.append({'id': cmd['id'], 'ok': ok, 'error': error} if error else {'id': cmd['id'], 'ok': ok})

    def thinking(self, on):
        if on:
            self.mode = 'thinking'
            if self.cfg['face'].get('thinkingStyle', 'neural') == 'neural':
                self.face.neural(True)
            else:
                self.face.set('thinking')
            self.chest.play('thinking')
        else:
            self.idle()

    # --- talking ------------------------------------------------------------------------

    def _play(self, audio):
        """Downloads and plays a reply's voice (raw 16-bit samples), animating as it goes."""
        if not (self.audio and audio):
            return False
        s = self.server.open_stream('GET', '/api/device/audio/' + audio['id'], 0)
        try:
            status, length = net.read_head_blocking(s)
            if status != 200:
                return False
            self.busy = True
            self.audio.play_from(s, length, self.tick)
            return True
        finally:
            self.busy = False
            s.close()

    async def say(self, text, audio=None, expression=None, chest_after=None, gesture=None):
        self.mode = 'speaking'
        self.face.neural(False)
        self.face.set(expression or 'happy')
        self.chest.play('speaking')
        if gesture and gesture != 'none' and self.motion and self.cfg['motion'].get('gestureWithMood', True):
            self.motion.gesture(gesture)
        played = False
        try:
            played = self._play(audio)
        except Exception as e:
            print('playback failed:', e)
        if not played:
            # No speaker (or no voice): show it for about as long as it takes to say.
            await asyncio.sleep_ms(min(8000, 400 + 60 * len(text)))
        self.idle()
        if chest_after and chest_after not in ('speaking', 'off'):
            self.chest.play(chest_after, 6)
        if expression and expression != self.cfg['face'].get('idleExpression', 'neutral'):
            self.express(expression, 4)

    async def converse(self, keep_going=None):
        """Listens, sends the recording to the server, and says the answer."""
        if self.busy:
            return
        self.poke()
        self.mode = 'listening'
        self.face.neural(False)
        self.face.set('listening')
        self.chest.play('listening')
        seconds = self.cfg['voice'].get('recordSeconds', 5)
        total = int(seconds * 16000) * 2
        s = None
        try:
            s = self.server.open_stream('POST', '/api/device/converse', total,
                                        'Content-Type: application/octet-stream\r\nX-Sample-Rate: 16000\r\nX-Play-Rate: 16000\r\n')
            self.busy = True
            self.audio.record_to(s, seconds, keep_going, self.tick)
            self.busy = False
            self.thinking(True)
            # Waiting for Whisper + the AI + Piper takes a few seconds: keep animating meanwhile.
            s.setblocking(False)
            reader = asyncio.StreamReader(s)
            status, length = await asyncio.wait_for(net.read_head(reader), 90)
            raw = await reader.read(length) if length else await net.read_all(reader)
            if status != 200:
                raise net.HttpError(status, raw.decode())
            import json
            answer = json.loads(raw)
        except Exception as e:
            print('conversation failed:', e)
            self.busy = False
            self.idle()
            self.express('sad', 3)
            self.chest.play('warning', 3)
            return
        finally:
            if s:
                s.close()
        await self.say(answer.get('say', ''), answer.get('audio'), answer.get('expression'), answer.get('chest'), answer.get('gesture'))
        if answer.get('after') == 'sleep':
            self.go_to_sleep()

    async def main(self):
        self.connect()
        await self.pair()
        self.idle()
        if self.motion:
            self.motion.gesture('center')
        asyncio.create_task(self.animate())
        asyncio.create_task(self.watch_inputs())
        if self.wake:
            asyncio.create_task(self.wake.run())
        await self.heartbeat()


def run():
    robot = Robot()
    try:
        asyncio.run(robot.main())
    except KeyboardInterrupt:
        print('Stopped (Ctrl+C). Type "import main" or press reset to start again.')
    except Exception as e:
        sys.print_exception(e)
        robot.face.show_text('OOPS')
        time.sleep(10)
        machine.reset()
