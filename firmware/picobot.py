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
import diag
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
        # What the portal last sent is kept on the robot: it looks right before there is any network.
        self.cfg = net.load_settings(config.DEFAULTS)
        # A config.py from an older version knows fewer sections: the newer ones start empty.
        for section in ('face', 'chest', 'voice', 'motion', 'wake'):
            if section not in self.cfg:
                self.cfg[section] = {}
        # miso=None: the screen never answers, and an unset MISO takes the bus's default pin. On an
        # ESP32-S3, SPI(2)'s default MISO is GPIO37, one of the octal PSRAM's pins: taking it resets
        # the board at once.
        spi = machine.SPI(config.LCD_SPI_ID, baudrate=config.LCD_BAUD, polarity=0, phase=0,
                          sck=machine.Pin(P['lcd_sck']), mosi=machine.Pin(P['lcd_mosi']), miso=None)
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
        # A presence sensor and a volume knob: fitted when the robot was built (config.py), or added
        # later from the portal (kept in robot.json, so config.py doesn't need editing).
        parts = dict(net.load_state().get('parts') or {})
        if 'presence_pin' not in parts and getattr(config, 'PRESENCE', False):
            parts['presence_pin'] = P.get('presence_pin', -1)
        if 'enc_clk' not in parts and getattr(config, 'KNOB', False):
            parts.update({'enc_clk': P.get('enc_clk', -1), 'enc_dt': P.get('enc_dt', -1), 'enc_sw': P.get('enc_sw', -1)})
        self.presence = None
        self.knob = None
        try:
            if parts.get('presence_pin', -1) >= 0:
                from inputs import Presence
                self.presence = Presence(parts['presence_pin'])
            if parts.get('enc_clk', -1) >= 0 and parts.get('enc_dt', -1) >= 0:
                from inputs import Knob
                self.knob = Knob(parts['enc_clk'], parts['enc_dt'], parts.get('enc_sw', -1), parts.get('enc_steps', 4), bool(parts.get('enc_reverse')))
        except Exception as e:
            print('sensor or knob not started:', e)
        self.volume = self.cfg['voice'].get('level', self.cfg['voice'].get('volume', 70))
        self.muted = bool(self.cfg['voice'].get('muted'))
        self.knob_news = None       # the volume and mute the server hasn't heard about yet
        self.knob_at = None         # when the knob was last used: for a moment its volume wins over the server's
        self.away_sleep = False     # asleep because nobody is there (and not for another reason)
        self.lag = 0                # the longest the input loop was held up since the last heartbeat (ms)
        self.reset_cause = diag.reset_cause()
        self.mode = 'idle'
        self.done = []
        self.events = []
        self.config_version = None
        self.last_active = time.ticks_ms()
        self.revert_at = None
        self.hold_until = None              # after something that doesn't wake it: when to rest again
        self._other_face = None             # the clock settings with another face, while that one is shown
        self.clock_until = None             # "what time is it?": the clock, for a few seconds
        self.synced_at = None               # when the server last set the clock
        self.busy = False
        self.server = None
        self.wlan = None
        self.offline = False                # the server can't be reached: carry on alone
        self.music = None                   # the task playing music, while there is some
        self.music_stop = False
        try:
            # The version travels with the program files; config.py only knows what it was built with.
            from version import VERSION
            self.version = VERSION
        except ImportError:
            self.version = net.load_state().get('firmware') or config.FIRMWARE_VERSION
        self.wake = None
        if self.audio:
            from wake import WakeStream
            self.wake = WakeStream(self)

    # --- small helpers ------------------------------------------------------------------

    def note(self, what, detail=''):
        """Something worth knowing later (the Diagnostics page lists it): sent with the next heartbeat."""
        print('note:', what, detail)
        if len(self.events) < 20:
            self.events.append({'type': 'log', 'detail': ('%s|%s' % (what, detail))[:190]})

    async def send_report(self, body):
        try:
            await self.server.request('POST', '/api/device/report', body)
        except Exception as e:
            print('report failed:', e)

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

    def poke(self, source=None):
        """Something happened: a touch, talking to it ('voice') or the portal ('command').
        Returns False when the robot is resting and the clock settings say this shouldn't wake it."""
        now = time.ticks_ms()
        resting = self.mode in ('clock', 'sleeping')
        wake_on = self._clock_cfg().get('wakeOn') or {}
        if resting and source and not wake_on.get(source, True):
            if source == 'touch':
                return False
            # It still answers or shows what was asked, then goes back to resting a few seconds later.
            self.mode = 'idle'
            self.display.brightness(self.cfg['face'].get('brightness', 80))
            self.hold_until = time.ticks_add(now, 8000)
            return False
        self.last_active = now
        self.hold_until = None
        self.clock_until = None
        if resting:
            self.face.configure(self.cfg['face'])
            self.idle()
        return True

    def _clock_cfg(self):
        return self.cfg.get('clock') or {}

    def clock_ready(self):
        """Clock faces need the time, which the server sends with every heartbeat."""
        return self.synced_at is not None and time.localtime()[0] >= 2024

    def show_clock(self, seconds=None, face=None):
        """The resting face. `face` shows another one for a moment (the weather, after telling it)."""
        if not self.clock_ready():
            return False
        c = self._clock_cfg()
        if face and face != c.get('face'):
            if not self._other_face or self._other_face.get('face') != face or self._other_face.get('colors') is not c.get('colors'):
                self._other_face = dict(c)
                self._other_face['face'] = face
            c = self._other_face
        self.mode = 'clock'
        self.face.show_clock(c)
        self.clock_until = time.ticks_add(time.ticks_ms(), int(seconds * 1000)) if seconds else None
        return True

    def set_time(self, t):
        """[year, month, day, hour, minute, second, weekday]: the server's wall clock. Set now and then."""
        now = time.ticks_ms()
        if self.synced_at is not None and time.ticks_diff(now, self.synced_at) < 600000:
            return
        try:
            machine.RTC().datetime((t[0], t[1], t[2], t[6], t[3], t[4], t[5], 0))
            self.synced_at = now
        except Exception as e:
            print('setting the clock failed:', e)

    def sync_clock_alone(self):
        """Without the server: the time from the internet, shifted by the time zone it last heard of."""
        try:
            import ntptime
            ntptime.settime()
            t = time.localtime(time.time() + net.load_state().get('utcOffset', 0) * 60)
            machine.RTC().datetime((t[0], t[1], t[2], t[6], t[3], t[4], t[5], 0))
            self.synced_at = time.ticks_ms()
        except Exception as e:
            print('no time from the internet:', e)

    def go_to_sleep(self):
        self.away_sleep = False     # told to sleep, until the caller says it was for lack of company
        self.face.neural(False)
        c = self._clock_cfg()
        if c.get('enabled') and c.get('whileAsleep', 'clock') == 'clock' and self.show_clock():
            self.chest.play('sleeping')
        else:
            self.face.set('sleepy')
            self.chest.play('sleeping')
        self.mode = 'sleeping'
        self.clock_until = None
        self.display.brightness(max(5, self.cfg['face'].get('brightness', 80) // 4))

    def listen(self, keep_going=None):
        """Talk button, long touch or the portal: through the wake word stream when it's running."""
        if self.wake and self.wake.connected:
            self.wake.request_listen()
        else:
            asyncio.create_task(self.converse(keep_going))

    def apply_config(self, cfg):
        if cfg.get('version') != self.cfg.get('version'):
            net.save_settings(cfg)
        self.cfg = cfg
        self.config_version = cfg.get('version')
        self.face.configure(cfg['face'])
        self.chest.configure(cfg['chest'])
        # Just after the knob was turned, the server may still be sending the volume from before.
        if not (self.knob_at and time.ticks_diff(time.ticks_ms(), self.knob_at) < 8000):
            self.volume = cfg['voice'].get('level', cfg['voice'].get('volume', 70))
            self.muted = bool(cfg['voice'].get('muted'))
            if self.audio:
                self.audio.volume = cfg['voice'].get('volume', 70)
        if self.motion:
            self.motion.configure(cfg['motion'])
        self._keep_startup(cfg.get('startup'))
        if self.mode == 'idle':
            self.idle()
        elif self.face.mode == 'clock':
            if self._clock_cfg().get('enabled'):
                self.face.show_clock(self._clock_cfg())
            elif self.mode == 'clock':
                self.idle()
            else:
                self.face.set('sleepy')
        if self.mode == 'sleeping':
            self.display.brightness(max(5, cfg['face'].get('brightness', 80) // 4))

    def _keep_startup(self, startup):
        """The power-on show plays before there's any network, so its settings are kept on the robot."""
        if not startup:
            return
        state = net.load_state()
        if state.get('startup') != startup:
            state['startup'] = startup
            net.save_state(state)

    # --- start up -----------------------------------------------------------------------

    def connect(self, quiet=False):
        # Awake eyes after the power-on show; the chest shows it's looking for Wi-Fi.
        self.face.set('sleepy' if quiet else self.cfg['face'].get('idleExpression', 'neutral'))
        self.chest.play('wifi')
        rounds = 0
        if not net.known_networks(config.WIFI_SSID, config.WIFI_PASSWORD):
            # Built without a network: straight to the hotspot, where a phone tells it one.
            self.wifi_setup()
        while True:
            self.wlan = net.join_known(config.WIFI_SSID, config.WIFI_PASSWORD, config.ROBOT_NAME, self.tick)
            if self.wlan:
                return
            rounds += 1
            # Couldn't join: show it, wait a little, try again. After two rounds it opens its own
            # hotspot, so a phone can tell it about the Wi-Fi here.
            self.face.show_text('WI-FI', '?')
            self.chest.play('warning')
            for _ in range(100):
                self.chest.tick()
                time.sleep_ms(50)
            if rounds >= 2:
                self.wifi_setup()
                rounds = 0
            self.face.set('sleepy' if quiet else self.cfg['face'].get('idleExpression', 'neutral'))
            self.chest.play('wifi')

    def wifi_setup(self):
        """Its own hotspot and a setup page (setup.py), until it is given a network or finds one it knows."""
        import setup
        try:
            import setup_data
            self.face.show_qr(setup_data.QR_SIZE, setup_data.QR_ROWS, 'JOIN MY WI-FI')
        except Exception:
            self.face.show_text('JOIN WI-FI', 'PICO-BOT', '-SETUP')
        self.chest.play('wifi')

        def again():
            self.wlan = net.join_known(config.WIFI_SSID, config.WIFI_PASSWORD, config.ROBOT_NAME, self.chest.tick)
            return bool(self.wlan)
        try:
            setup.run(config.ROBOT_NAME, net.load_state(), config.SERVER_URL, net.save_state, self.chest.tick, again)
        except Exception as e:
            print('wifi setup failed:', e)
        sys.modules.pop('setup', None)
        sys.modules.pop('setup_data', None)
        gc.collect()

    async def pair(self):
        """Says hello until a person types the code shown on the face into the portal."""
        me = net.identity()
        state = net.load_state()
        url = state.get('server') or config.SERVER_URL
        self.server = net.Server(url, me['id'], me['secret'])
        hello = {
            'id': me['id'], 'secret': me['secret'], 'name': config.ROBOT_NAME, 'board': config.BOARD,
            'firmware': self.version, 'ip': self.wlan.ifconfig()[0],
            'capabilities': {'matrix': config.MATRIX, 'audio': config.AUDIO, 'servos': config.SERVOS, 'touch': config.TOUCH,
                             'presence': bool(self.presence), 'knob': bool(self.knob)},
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
                    if not state.get('paired'):
                        state = net.load_state()
                        state['paired'] = True
                        net.save_state(state)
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
                    if state.get('paired'):
                        # It has a home, it just can't reach it from here (another building, or the
                        # server is off): carry on alone, and keep looking in the background.
                        self.offline = True
                        self.sync_clock_alone()
                        return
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
        last = time.ticks_ms()
        while True:
            await asyncio.sleep_ms(60)
            now = time.ticks_ms()
            late = time.ticks_diff(now, last) - 60
            if late > self.lag and not self.busy:
                self.lag = late
            last = now
            if self.revert_at and time.ticks_diff(now, self.revert_at) > 0:
                self.revert_at = None
                if self.mode == 'idle':
                    self.face.set(self.cfg['face'].get('idleExpression', 'neutral'))
            if self.clock_until and time.ticks_diff(now, self.clock_until) > 0:
                # The clock was only shown for a moment ("what time is it?").
                self.clock_until = None
                if self.mode == 'clock':
                    self.idle()
            if self.hold_until and time.ticks_diff(now, self.hold_until) > 0:
                self.hold_until = None
            if self.mode in ('idle', 'clock') and not self.hold_until:
                quiet = time.ticks_diff(now, self.last_active)
                sleep_after = self.cfg['face'].get('sleepAfterMinutes', 30)
                c = self._clock_cfg()
                pres = self.cfg.get('presence') or {}
                watching = self.presence and pres.get('enabled', True)
                away = self.presence.away_ms() if watching else 0
                if watching and pres.get('awayMinutes') and away > pres['awayMinutes'] * 60000 and self.mode != 'sleeping':
                    # Nobody has been there for a while: it nods off, and wakes when someone comes back.
                    self.go_to_sleep()
                    self.away_sleep = True
                elif sleep_after and quiet > sleep_after * 60000 and not (watching and self.presence.present):
                    self.go_to_sleep()
                    self.away_sleep = bool(watching)
                elif self.mode == 'idle' and c.get('enabled') and quiet > c.get('afterMinutes', 5) * 60000:
                    self.show_clock()
            if self.presence:
                seen = self.presence.poll()
                if seen:
                    self.events.append({'type': 'presence', 'detail': '1' if seen == 'arrived' else '0'})
                    pres = self.cfg.get('presence') or {}
                    if seen == 'arrived' and pres.get('enabled', True) and pres.get('wake', True) and self.mode == 'sleeping' and self.away_sleep and not self.busy:
                        # Someone walked in: eyes open, a moment of surprise.
                        self.away_sleep = False
                        self.poke()
                        self.express('surprised', 2)
                        self.chest.play('happy', 3)
            if self.knob:
                self.use_knob()
            if self.touch:
                t = self.touch.poll()
                if t == 'tap':
                    self.events.append({'type': 'touch'})
                    if self.music:
                        self.music_stop = True      # a tap on the head stops the music
                    if self.poke('touch'):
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
        crash = diag.new_crash()
        if crash:
            # It crashed before this start: main.py wrote down why, and the server gets to see it.
            await self.send_report({'kind': 'crash', 'text': crash})
        while True:
            free, total = diag.storage()
            body = {
                'state': {'expression': self.face.expression if self.face.mode == 'eyes' else self.face.mode,
                          'chest': self.chest.key, 'mode': self.mode, 'uptime': time.ticks_ms() // 1000,
                          'freeMemory': gc.mem_free(), 'rssi': self.wlan.status('rssi') if self.wlan else None,
                          'ip': self.wlan.ifconfig()[0] if self.wlan else None, 'firmware': self.version,
                          'ssid': self._ssid(), 'networks': [n['ssid'] for n in net.known_networks(config.WIFI_SSID, config.WIFI_PASSWORD)][:8],
                          'music': bool(self.music), 'present': self.presence.present if self.presence else None,
                          'storageFree': free, 'storageTotal': total, 'memoryTotal': gc.mem_free() + gc.mem_alloc(),
                          'temp': diag.temperature(), 'resetCause': self.reset_cause, 'lag': self.lag},
                'configVersion': self.config_version,
                'done': self.done[:],
                'events': self.events[:],
            }
            news = self.knob_news
            if news:
                body['events'].append({'type': 'volume', 'detail': news})
            poll = 2000
            try:
                answer = await self.server.request('POST', '/api/device/heartbeat', body)
                self.done = self.done[len(body['done']):]
                self.events = self.events[len(body['events']) - (1 if news else 0):]
                if news and self.knob_news == news:
                    self.knob_news = None
                self.lag = 0
                if failures >= 5:
                    self.note('Back in touch with the server', 'after %d missed check-ins' % failures)
                failures = 0
                self.offline = False
                poll = answer.get('pollMs', 2000)
                if 'utcOffset' in answer:
                    self._keep('utcOffset', answer['utcOffset'])
                if answer.get('config'):
                    self.apply_config(answer['config'])
                if answer.get('time'):
                    self.set_time(answer['time'])
                if 'weather' in answer:
                    self.chest.set_weather(answer['weather'])
                    self.face.weather = answer['weather']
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
                if not self.offline:
                    self.chest.play('wifi', 4)
                if failures >= 15:
                    self.offline = True
                if not self.wlan.isconnected():
                    self.connect(quiet=True)
                    self.idle()
                    self.note('Wi-Fi dropped and was joined again')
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
            # Alone (another building, or the server is off): look for it less often.
            await asyncio.sleep_ms(10000 if self.offline and failures else poll)

    async def run(self, cmd):
        kind = cmd.get('type')
        ok, error = True, None
        # "Ambient" commands are the robot's own little fidgets (the Quirks page). They don't count as
        # company: a resting robot keeps resting, and a sleeping one isn't bothered at all.
        ambient = cmd.get('ambient')
        if ambient and (self.mode == 'sleeping' or self.busy or self.mode not in ('idle', 'clock')):
            self.done.append({'id': cmd['id'], 'ok': True})
            return
        if not ambient and kind not in ('thinking', 'sleep', 'clock'):
            self.poke('command')
        try:
            if kind == 'expression':
                if ambient and self.mode == 'clock':
                    # Peekaboo: its eyes come out from behind the clock for a moment, then it rests again.
                    seconds = cmd.get('seconds') or 3
                    self.mode = 'idle'
                    self.hold_until = time.ticks_add(time.ticks_ms(), int(seconds * 1000) + 300)
                    self.express(cmd['name'], seconds)
                else:
                    self.face.neural(False)
                    self.express(cmd['name'], cmd.get('seconds'))
            elif kind == 'chest':
                self.chest.play(cmd['name'], cmd.get('seconds'))
            elif kind == 'matrix':
                # Frames drawn by the server: words scrolling past, a countdown, a doodle.
                self.chest.play_frames(cmd.get('frames', ''), cmd.get('ms', 100), cmd.get('loops', 1), cmd.get('seconds'))
            elif kind == 'gesture':
                if self.motion:
                    self.motion.gesture(cmd['name'])
                else:
                    ok, error = False, 'no servos fitted'
            elif kind == 'servo':
                if self.motion:
                    self.motion.set(cmd.get('left'), cmd.get('right'))
                else:
                    ok, error = False, 'no servos fitted'
            elif kind == 'say':
                await self.say(cmd.get('text', ''), cmd.get('audio'), cmd.get('expression'), cmd.get('chest'), cmd.get('gesture'))
            elif kind == 'sleep':
                self.go_to_sleep()
            elif kind == 'clock':
                if not cmd.get('on', True):
                    if self.mode == 'clock':
                        self.poke()
                elif self.mode == 'sleeping':
                    ok, error = False, 'asleep'
                elif not self.show_clock(cmd.get('seconds'), cmd.get('face')):
                    ok, error = False, 'no time from the server yet'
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
            elif kind == 'wifi':
                self.wifi(cmd)
            elif kind == 'parts':
                # New pins only count from the next start, so it restarts (as it does for an update).
                self.parts(cmd)
                self.done.append({'id': cmd['id'], 'ok': True})
                try:
                    await self.server.request('POST', '/api/device/heartbeat', {'done': self.done})
                except Exception:
                    pass
                machine.reset()
            elif kind == 'selftest':
                self.busy = True
                try:
                    self.selftest()
                finally:
                    self.busy = False
            elif kind == 'music':
                if not self.audio:
                    ok, error = False, 'no speaker fitted'
                else:
                    await self.stop_music()
                    self.chest.play('music')
                    self.music = asyncio.create_task(self.play_music(cmd.get('path', '')))
            elif kind == 'music_stop':
                await self.stop_music()
            elif kind == 'files':
                free, total = diag.storage()
                await self.send_report({'kind': 'files', 'free': free, 'total': total, 'files': diag.files()})
            elif kind == 'read':
                await self.send_report(diag.read(cmd.get('name', '')))
            elif kind == 'remove':
                name = cmd.get('name', '')
                if name not in ('error.log', 'error.old.log'):
                    raise OSError('only its logs can be deleted')
                import os
                os.remove(name)
                self._keep('logSent', 0)
            elif kind == 'update':
                await self.update(cmd)
                self.done.append({'id': cmd['id'], 'ok': True})
                try:
                    await self.server.request('POST', '/api/device/heartbeat', {'done': self.done})
                except Exception:
                    pass
                machine.reset()
            elif kind == 'reboot':
                self.done.append({'id': cmd['id'], 'ok': True})
                await self.server.request('POST', '/api/device/heartbeat', {'done': self.done})
                machine.reset()
            else:
                ok, error = False, 'unknown command ' + str(kind)
        except Exception as e:
            ok, error = False, str(e)[:180]
        self.done.append({'id': cmd['id'], 'ok': ok, 'error': error} if error else {'id': cmd['id'], 'ok': ok})

    def _ssid(self):
        try:
            return self.wlan.config('ssid') if self.wlan and self.wlan.isconnected() else None
        except Exception:
            try:
                return self.wlan.config('essid')
            except Exception:
                return None

    def _keep(self, key, value):
        state = net.load_state()
        if state.get(key) != value:
            state[key] = value
            net.save_state(state)

    def wifi(self, cmd):
        """The portal adds or forgets a network: for the next place this robot is plugged in."""
        state = net.load_state()
        nets = state.get('networks', [])
        if cmd.get('forget'):
            nets = [n for n in nets if n.get('ssid') != cmd['forget']]
        if cmd.get('ssid'):
            nets = [n for n in nets if n.get('ssid') != cmd['ssid']]
            nets.append({'ssid': cmd['ssid'], 'password': cmd.get('password', '')})
        state['networks'] = nets[-8:]
        net.save_state(state)

    def use_knob(self):
        """The knob: turning changes the volume, a push mutes (or unmutes), holding it starts listening.
        The face shows the ring at once; the server hears about it with the next heartbeat."""
        clicks = self.knob.take()
        pushed = self.knob.button()
        if not clicks and not pushed:
            return
        if pushed == 'hold':
            if self.audio and not self.busy:
                self.events.append({'type': 'button'})
                self.listen()
            return
        if clicks:
            # Faster turning takes bigger steps. Turning it up while muted brings the sound back.
            step = 2 if abs(clicks) == 1 else 5
            self.volume = max(0, min(100, self.volume + clicks * step))
            if self.muted and clicks > 0:
                self.muted = False
        if pushed == 'press':
            self.muted = not self.muted
        self.knob_at = time.ticks_ms()
        if self.audio:
            self.audio.volume = 0 if self.muted else self.volume
        if not self.busy:
            self.face.show_volume(self.volume, self.muted)
        # Told to the server with the next heartbeat: only the newest setting, however far it was turned.
        self.knob_news = '%d,%d' % (self.volume, 1 if self.muted else 0)
        if self.mode in ('clock', 'sleeping') and pushed:
            self.poke('touch')
        else:
            self.last_active = time.ticks_ms()

    def parts(self, cmd):
        """The portal says which pins a presence sensor and a knob are on (-1: not fitted)."""
        state = net.load_state()
        parts = dict(state.get('parts') or {})
        for key in ('presence_pin', 'enc_clk', 'enc_dt', 'enc_sw', 'enc_steps', 'enc_reverse'):
            if key in cmd:
                parts[key] = cmd[key]
        state['parts'] = parts
        net.save_state(state)

    def selftest(self):
        """A quick look at every part: each face, a full chest, a beep, both arms."""
        for name in ('happy', 'surprised', 'wink', 'love', 'sleepy'):
            self.face.set(name)
            for _ in range(12):
                self.tick()
                time.sleep_ms(40)
        self.chest.play_frames('ffffffffffffffff' + '0000000000000000' + 'aa55aa55aa55aa55' + '55aa55aa55aa55aa' + 'ff818181818181ff', 400, 2)
        if self.audio:
            for f in (523, 659, 784, 1047):
                self.audio.beep(f, 140)
        if self.motion:
            for g in ('wave', 'flap', 'center'):
                self.motion.gesture(g)
                for _ in range(30):
                    self.tick()
                    time.sleep_ms(40)
        self.idle()

    async def update(self, cmd):
        """Fetches the program files from the server and restarts with them: no cable, no Thonny.
        config.py (pins, Wi-Fi) stays as it is. Every file is fetched whole before any is replaced."""
        import os
        names = cmd.get('files') or []
        self.face.show_text('UPDATE', '0%')
        self.chest.play('scan')
        self.busy = True
        try:
            for i, name in enumerate(names):
                s = self.server.open_stream('GET', '/api/device/firmware/' + name, 0)
                try:
                    status, length = net.read_head_blocking(s)
                    if status != 200 or not length:
                        raise OSError('%s: HTTP %d' % (name, status))
                    got = 0
                    buf = bytearray(1024)
                    with open(name + '.new', 'wb') as f:
                        while got < length:
                            n = s.readinto(buf)
                            if not n:
                                break
                            f.write(memoryview(buf)[:n])
                            got += n
                    if got != length:
                        raise OSError('%s: got %d of %d bytes' % (name, got, length))
                finally:
                    s.close()
                self.face.show_text('UPDATE', '%d%%' % ((i + 1) * 100 // len(names)))
                if i % 3 == 2:
                    await self.send_report({'kind': 'progress', 'step': i + 1, 'total': len(names)})
                self.chest.tick()
                gc.collect()
            for name in names:
                os.rename(name + '.new', name)
            self._keep('firmware', cmd.get('version') or self.version)
        except Exception:
            for name in names:
                try:
                    os.remove(name + '.new')
                except OSError:
                    pass
            self.busy = False
            self.idle()
            raise
        self.busy = False
        self.face.show_text('UPDATE', 'DONE')

    async def stop_music(self):
        if self.music:
            self.music_stop = True
            for _ in range(40):
                if not self.music:
                    break
                await asyncio.sleep_ms(50)

    async def play_music(self, path):
        """Plays a stream of 16-bit sound from the server (a radio station, a song) until it ends or is
        stopped, a slice at a time so that the face, the chest and the check-ins carry on."""
        s = None
        amp = None
        try:
            s = self.server.open_stream('GET', path, 0)
            status, _ = net.read_head_blocking(s)
            if status != 200:
                raise OSError('HTTP %d' % status)
            s.settimeout(8)
            amp = self.audio.amp(32)
            buf = bytearray(2048)
            mv = memoryview(buf)
            from audio import scale
            while not self.music_stop:
                got = 0
                while got < len(buf):
                    n = s.readinto(mv[got:])
                    if not n:
                        break
                    got += n
                got -= got % 2
                if not got:
                    break
                scale(buf, got // 2, int(self.audio.volume * 256 // 100))
                amp.write(mv[:got])
                await asyncio.sleep_ms(0)
        except Exception as e:
            print('music stopped:', e)
        finally:
            if amp:
                amp.deinit()
            if s:
                s.close()
            self.music = None
            self.music_stop = False
            self.events.append({'type': 'music_end'})
            if self.mode == 'idle':
                self.idle()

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
        await self.stop_music()     # one thing at a time on the speaker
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
        await self.stop_music()
        self.poke('voice')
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
            self.note('A conversation failed', str(e))
            self.busy = False
            self.idle()
            self.express('sad', 3)
            self.chest.play('warning', 3)
            return
        finally:
            if s:
                s.close()
        await self.say(answer.get('say', ''), answer.get('audio'), answer.get('expression'), answer.get('chest'), answer.get('gesture'))
        self.after(answer.get('after'))

    def after(self, what):
        """Something to do once a reply is said: go to sleep, or show the clock for a bit."""
        if what == 'sleep':
            self.go_to_sleep()
        elif what == 'clock':
            self.show_clock(10)
        elif what == 'weather':
            self.show_clock(12, 'weather')

    async def main(self):
        import startup
        played = startup.play(self, self.cfg.get('startup'))
        for m in ('startup', 'startup_data'):   # only needed once: give their memory back
            sys.modules.pop(m, None)
        gc.collect()
        self.connect(quiet=not played)
        await self.pair()
        self.idle()
        if self.motion:
            self.motion.gesture('center')
        asyncio.create_task(self.animate())
        asyncio.create_task(_settled())
        asyncio.create_task(self.watch_inputs())
        if self.wake:
            asyncio.create_task(self.wake.run())
        await self.heartbeat()


def run():
    """Starts the robot. Errors go up to main.py, which logs them and decides whether to restart."""
    robot = Robot()
    try:
        asyncio.run(robot.main())
    except Exception:
        try:
            robot.face.show_text('OOPS')
        except Exception:
            pass
        raise


async def _settled():
    # Up and running for a while: whatever happens next isn't a crash at start, so main.py's
    # count of crashes in a row starts over.
    await asyncio.sleep(60)
    try:
        import os
        os.remove('boot_fails')
    except OSError:
        pass
