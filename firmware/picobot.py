# The pico-bot itself: connects to Wi-Fi, says hello to the server, shows its pairing code, then
# checks in every couple of seconds for things to do, while the face and chest keep animating.
import gc
import random
import sys
import time

import machine

try:
    import asyncio
except ImportError:
    import uasyncio as asyncio

import config
import diag
import moves_data as M
import net
import ota
from chest import Chest, Max7219, NeoMatrix
from face import Face
from gc9a01 import GC9A01, read_id

P = config.PINS
SETTLE_S = 60
DEMO_PATIENCE_MS = 600000   # in a demo, how long it keeps a brave face without any Wi-Fi before asking for help
# What it does by itself in a demo while the server is out of reach: (face, chest, gesture).
ALONE = (('happy', 'happy', 'flap'), ('wink', 'sparkle', None), ('surprised', 'star', None), ('love', 'love', None),
         ('excited', 'firework', 'cheer'), ('shy', 'heartbeat', None), ('thinking', 'thinking', None), ('happy', 'music', 'dance'))
GENTLE = False      # main.py sets it when the board keeps losing power just after starting


# What the touch buttons do until the server has said (shared/buttons.ts: 'ask' is anything it does).
BUTTONS = {'left': {}, 'center': {}, 'right': {'tap': 'talk', 'double': 'converse', 'hold': 'mute'}}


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
        # Parts that were switched on from the portal after the robot was built.
        import inputs
        inputs.switch(config, net.load_state().get('parts') or {})
        # miso=None: the screen never answers, and an unset MISO takes the bus's default pin. On an
        # ESP32-S3, SPI(2)'s default MISO is GPIO37, one of the octal PSRAM's pins: taking it resets
        # the board at once.
        self.screen_id = False
        try:
            self.screen_id = read_id(P['lcd_sck'], P['lcd_mosi'], P['lcd_cs'], P['lcd_dc'], P['lcd_rst'])
        except Exception as e:
            print('screen id:', e)
        spi = machine.SPI(config.LCD_SPI_ID, baudrate=config.LCD_BAUD, polarity=0, phase=0,
                          sck=machine.Pin(P['lcd_sck']), mosi=machine.Pin(P['lcd_mosi']), miso=None)
        self.display = GC9A01(spi, P['lcd_cs'], P['lcd_dc'], P['lcd_rst'], P.get('lcd_bl', -1), config.LCD_MADCTL)
        self.face = Face(self.display, self.cfg['face'], config.NEURAL_SIZE)
        # Everything but the screen is optional: a part that won't start (a wrong pin, a loose
        # wire) is left out and reported, and the rest of the robot carries on.
        self.trouble = []
        self.events = []
        drv = None
        try:
            if config.MATRIX == 'max7219':
                drv = Max7219(P['mx_clk'], P['mx_din'], P['mx_cs'])
            elif config.MATRIX == 'ws2812':
                drv = NeoMatrix(P['np_pin'], self.cfg['chest'].get('serpentine', False))
        except Exception as e:
            self._left_out('chest lights', e)
        self.chest = Chest(drv, self.cfg['chest'])
        self.audio = None
        if config.AUDIO:
            try:
                from audio import Audio
                self.audio = Audio(P, self.cfg['voice'].get('micShift') or config.MIC_SHIFT)
                self.audio.volume = self.cfg['voice'].get('volume', 70)
                self.audio.lip_ms = self.cfg['face'].get('lipSyncMs', 250)
            except Exception as e:
                self._left_out('microphone and speaker', e)
        self.motion = None
        if config.SERVOS:
            try:
                from motion import Motion
                self.motion = Motion(P, self.cfg['motion'])
            except Exception as e:
                self._left_out('arms', e)
        self.touch = None
        if config.TOUCH != 'none':
            try:
                from touch import Touch
                self.touch = Touch(config.TOUCH, P)
            except Exception as e:
                self._left_out('touch sensor', e)
        self.talk = _talk_button()
        # A presence sensor, a volume knob and touch buttons: fitted when the robot was built (config.py), or added
        # later from the portal (kept in robot.json, so config.py doesn't need editing).
        parts = dict(net.load_state().get('parts') or {})
        if 'presence_pin' not in parts and getattr(config, 'PRESENCE', False):
            parts['presence_pin'] = P.get('presence_pin', -1)
        if 'enc_clk' not in parts and getattr(config, 'KNOB', False):
            parts.update({'enc_clk': P.get('enc_clk', -1), 'enc_dt': P.get('enc_dt', -1), 'enc_sw': P.get('enc_sw', -1)})
        if getattr(config, 'BUTTONS', False):
            for key in ('btn_left', 'btn_center', 'btn_right'):
                if key not in parts:
                    parts[key] = P.get(key, -1)
        self.fitted = parts         # (probe.py asks each of them whether it is there)
        self.presence = None
        self.knob = None
        self.buttons = []
        self.pins = {}              # what is on which pin, for the portal to offer only free ones
        self.hurry = False          # something was just asked with a button: check in now, not in two seconds
        self.asking = False         # a question is being recorded or answered
        self.talking = False        # in a conversation: after each answer it listens again
        self.cuts = 0               # times somebody cut in while it spoke
        self.talk_cut = None        # when that last happened in a conversation
        self.tapped_at = 0          # when a button that talks was last tapped
        try:
            import inputs
            # Pins that came from the portal are checked first: one the board needs for itself
            # (its memory, its USB port, the screen) would stop the board dead at every start.
            taken = inputs.pins_in_use(config)
            self.pins = {str(n): what for n, what in taken.items()}
            if parts.get('presence_pin', -1) >= 0:
                why = inputs.pin_trouble(parts['presence_pin'], taken, config.BOARD)
                if why:
                    self._left_out('presence sensor', why)
                else:
                    self.presence = inputs.Presence(parts['presence_pin'])
                    taken[parts['presence_pin']] = 'the presence sensor'
            if parts.get('enc_clk', -1) >= 0 and parts.get('enc_dt', -1) >= 0:
                why = None
                for key in ('enc_clk', 'enc_dt', 'enc_sw'):
                    n = parts.get(key, -1)
                    if n is not None and n >= 0:
                        why = why or inputs.pin_trouble(n, taken, config.BOARD)
                        taken[n] = 'the knob'
                if why:
                    self._left_out('volume knob', why)
                else:
                    self.knob = inputs.Knob(parts['enc_clk'], parts['enc_dt'], parts.get('enc_sw', -1), parts.get('enc_steps', 4), bool(parts.get('enc_reverse')))
        except Exception as e:
            self._left_out('presence sensor or knob', e)
        high = parts.get('btn_high', getattr(config, 'BUTTONS_HIGH', ())) or ()
        for name in ('left', 'center', 'right'):
            n = parts.get('btn_' + name, -1)
            if n is None or n < 0:
                continue
            try:
                why = inputs.button_trouble(n, name in high, taken, config.BOARD)
                if why:
                    self._left_out(name + ' touch button', why)
                    continue
                if taken.get(n) == 'the talk button':
                    self.talk = lambda: False       # this button stands in for it, with its own settings
                self.buttons.append(inputs.Button(name, n, name in high))
                taken[n] = 'the %s touch button' % name
            except Exception as e:
                self._left_out(name + ' touch button', e)
        self.volume = self.cfg['voice'].get('level', self.cfg['voice'].get('volume', 70))
        self.muted = bool(self.cfg['voice'].get('muted'))
        self.knob_news = None       # the volume and mute the server hasn't heard about yet
        self.knob_at = None         # when the knob was last used: for a moment its volume wins over the server's
        self.away_sleep = False     # asleep because nobody is there (and not for another reason)
        self.lag = 0                # the longest the input loop was held up since the last heartbeat (ms)
        # How long it has been running. Counted up here: the chip's own millisecond clock starts
        # again from nothing every 12 days, and a robot left on for a month would seem to have restarted.
        self._up_ms = time.ticks_ms()
        self._up_at = self._up_ms
        self._storage = (None, None)        # free and total flash, looked up once a minute
        self._storage_at = None
        self._utc = None                    # the time zone the server last told it
        self.reset_cause = diag.reset_cause()
        self.mode = 'idle'
        self.done = []
        self.interrupted = False            # someone cut in while it spoke: the rest of what it had to say is dropped
        self.fatal = None                   # an error a background job couldn't get past: restart
        self.trial = ota.journal() is not None      # just updated: the old files are still there
        self.config_version = None
        self.last_active = time.ticks_ms()
        self.revert_at = None
        self.scene = None                   # a reaction being played: its steps (moves_data.REACTIONS)
        self.scene_i = 0
        self.scene_at = 0
        self.scene_ms = 0
        self.beat_at = time.ticks_ms()      # when an arm last moved to a word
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
        self.show = None                    # the task playing the show (show.py), while it plays
        self.show_stop = False
        self.show_act = None
        self.looking = None                 # the task looking at the Wi-Fi networks around, for the portal
        self.look_until = None
        self.scanning = False
        self.move_to = None                 # a Wi-Fi network to change to, asked for in the portal
        self.proved = None                  # the Wi-Fi on which the server last answered
        self._picked = None                 # the network picked in the portal, as last read from robot.json
        self.hello = {}
        self.missed = 0                     # check-ins missed in a row
        self.net_seen = time.ticks_ms()     # when it last had word from the server (or started)
        self.alone_start = False            # started in a demo with no Wi-Fi in reach: carrying on alone
        self.fidget_at = None               # in a demo without the server: when it next does something by itself
        self.speed = None                   # the task showing the speed test's dial, while one runs
        self.picture = None                 # a picture on its face (picture.py), while there is one
        self.playing = None                 # what is playing, on its face (playing.py)
        self.ticker = None                  # the stopwatch, a timer or the like, on its face (ticker.py)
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
        if sum(1 for e in self.events if e['type'] == 'log') < 20:
            self.events.append({'type': 'log', 'detail': ('%s|%s' % (what, detail))[:190]})

    def event(self, kind, detail=None):
        """Something that happened (a tap, someone walking in), for the next heartbeat. While the
        server is away they pile up, so only the newest are kept."""
        if len(self.events) >= 40:
            del self.events[0]
        self.events.append({'type': kind, 'detail': detail} if detail is not None else {'type': kind})

    def in_demo(self):
        """Being shown to people (the portal's Demo page, or away from home): it keeps a brave face
        whatever the connection does, and can play its show without the server."""
        return bool((self.cfg.get('demo') or {}).get('on'))

    def alone(self):
        """The server is out of reach (a few check-ins missed, or none made yet)."""
        return self.offline or self.missed >= 2

    def start_show(self, score=None, act=None):
        """Plays the show: the one given, or the one that came with its settings. False when there is none."""
        if self.show or self.busy:
            return False
        if score is None:
            score = (self.cfg.get('demo') or {}).get('score')
        import show
        if not show.acts_of(score, act):
            sys.modules.pop('show', None)
            return False
        self.show_stop = False
        self.show = asyncio.create_task(self._show(score, act))
        return True

    def stop_show(self):
        if self.show:
            self.show_stop = True

    async def _show(self, score, act):
        import show
        try:
            await self.stop_music()
            self.poke()
            self.scene = None           # a reaction still playing would put its own faces over the show's
            self.revert_at = None
            self.mode = 'show'
            self.event('show', act or 'all')
            await show.play(self, score, act, GENTLE)
        except Exception as e:
            sys.print_exception(e)
            self.note('The show stopped early', repr(e))
        finally:
            sys.modules.pop('show', None)
            if not self.picture:
                sys.modules.pop('picture', None)
            self.show = None
            self.show_act = None
            self.show_stop = False
            self.event('show_end')
            if self.mode == 'show':
                # (Not when something else took over meanwhile: it was spoken to, or told to sleep.)
                self.idle()
                if self.motion and not GENTLE:
                    self.motion.gesture('center')
            self.last_active = time.ticks_ms()
            gc.collect()

    # --- a picture, a timer, or what is playing, instead of its eyes -------------------------

    def drop_panels(self, *which):
        """Takes the picture, the ticker or the song off its face for good (all of them, or the ones named)."""
        for name in which or ('picture', 'ticker', 'playing'):
            p = getattr(self, name)
            if not p:
                continue
            setattr(self, name, None)
            if self.face.mode == p.name and self.mode == 'idle':
                self.face.set(self.cfg['face'].get('idleExpression', 'neutral'))
            self.face.drop_panel(p)
            if not self.show:
                sys.modules.pop(p.name, None)

    def use_panels(self, now):
        """They have the face whenever it has nothing better to do: an answer, a pat or a reaction comes
        first, and then they are back. A picture for a moment goes first, then what is running (a timer),
        then a picture that stays, then the song."""
        for p in (self.picture, self.ticker, self.playing):
            if p and (p.over(now) or (p is self.playing and p.own and not self.music) or (p is self.ticker and p.passing and self.mode == 'listening')):
                if p.broken:
                    self.note('Its face could not show the %s' % {'picture': 'picture', 'playing': 'song'}.get(p.name, 'timer'), p.broken)
                under = p.under if p is self.ticker and not p.broken else None
                if under and not under.over(now):
                    # The counting is done: the timer it covered is back.
                    self.show_ticker(under)
                else:
                    self.drop_panels(p.name)
        p = self.picture
        if self.ticker and not (p and p.seconds):
            p = self.ticker
        p = p or self.playing
        if p and self.mode == 'idle' and self.face.mode != p.name and self.face.mode in ('eyes', 'picture', 'playing', 'ticker') and not (self.busy or self.show or self.speed or self.scene or self.revert_at):
            self.face.show_panel(p)

    def show_ticker(self, ticker):
        """Something starts running, or the one that runs changes: without its eyes popping up in between."""
        self.ticker = ticker
        if self.face.mode == 'ticker':
            self.face.show_panel(ticker)

    def alone_fidget(self, now):
        """In a demo with the server out of reach, nothing arrives to liven it up: it does a little
        something by itself now and then, so nobody sees a robot that has gone quiet."""
        if self.fidget_at is None:
            self.fidget_at = time.ticks_add(now, 6000)
            return
        if time.ticks_diff(now, self.fidget_at) < 0:
            return
        self.fidget_at = time.ticks_add(now, random.randint(12000, 26000))
        face, chest, gesture = random.choice(ALONE)
        self.express(face, 3)
        self.chest.play(chest, 3)
        if gesture and self.motion and not GENTLE:
            self.motion.gesture(gesture)

    def rejoin(self):
        """In a demo: one quiet look for a network it knows, with its face carrying on as it was
        (no "WI-FI ?", no setup hotspot). True when it is back on."""
        try:
            got = net.join_known(config.WIFI_SSID, config.WIFI_PASSWORD, config.ROBOT_NAME, self.tick, 8, True)
        except Exception as e:
            print('wifi:', e)
            got = None
        if got:
            self.wlan = got
        return bool(got)

    def _left_out(self, part, why):
        print('%s not started: %s' % (part, why))
        self.trouble.append((part, str(why)))

    async def send_report(self, body):
        try:
            await self.server.request('POST', '/api/device/report', body)
        except Exception as e:
            print('report failed:', e)

    def tick(self):
        """Advances every animation by one step. Also called from inside long blocking jobs."""
        if self.scene:
            self._play_scene(time.ticks_ms())
        self.face.tick()
        self.chest.tick()
        if self.motion:
            self.motion.tick()
        if self.face.dress_trouble:
            self.note('The seasonal look could not be drawn', self.face.dress_trouble)
            self.face.dress_trouble = None
        if self.face.trouble:
            # A clock face that couldn't be drawn: the eyes are back, and the reason is passed on.
            self.note('The clock face could not be drawn', self.face.trouble)
            self.face.trouble = None
            if self.mode == 'clock':
                self.idle()

    def idle(self, face=True):
        """Back to rest. `face` False leaves what is on the screen (a card stays up a little longer)."""
        self.mode = 'idle'
        self.face.speak(-1)
        self.chest.voice(None)
        self.chest.hear(None)
        if face:
            self.face.neural(False)
            self.face.set(self.cfg['face'].get('idleExpression', 'neutral'))
        self.chest.play(self.cfg['chest'].get('idleAnimation', 'heartbeat'))

    def reading(self):
        """There is a card on the face that hasn't had its seconds yet."""
        return bool(self.face.mode == 'text' and self.face.card and self.revert_at and time.ticks_diff(self.revert_at, time.ticks_ms()) > 0)

    def look_listening(self, on=False):
        """Listening, for all to see. When it listens on after an answer (`on`), a card that came with
        that answer stays up for its time: an address is there to be typed over."""
        self.mode = 'listening'
        if not (on and self.reading()):
            self.face.set('listening')
        self.chest.play('listening')

    def tone(self, moment):
        """One of the little sounds around listening: 'start' (go ahead), 'heard' (got it) or 'nothing'
        (nobody spoke, it stopped). The notes come with the settings: none when it is switched off."""
        if not self.has_tone(moment):
            return
        try:
            self.audio.notes(self.cfg['tones'][moment], self.tick)
        except Exception as e:
            print('tone:', e)       # (what it is about to hear or say matters more)

    def has_tone(self, moment):
        return bool(self.audio and self.audio.volume > 0 and (self.cfg.get('tones') or {}).get(moment))

    def express(self, expression, seconds=None):
        self.scene = None
        self.face.set(expression)
        self.revert_at = time.ticks_add(time.ticks_ms(), int(seconds * 1000)) if seconds else None

    def react(self, name):
        """A reaction: the face, the chest and the arms doing one thing together, each step at its
        moment (moves_data.REACTIONS), and then back to how it was. False for one it doesn't know."""
        r = M.REACTIONS.get(name)
        if not r:
            return False
        now = time.ticks_ms()
        self.scene_ms, self.scene = r
        self.scene_i = 0
        self.scene_at = now
        self.revert_at = time.ticks_add(now, self.scene_ms)
        self._play_scene(now)
        return True

    def _play_scene(self, now):
        steps = self.scene
        at = time.ticks_diff(now, self.scene_at)
        while self.scene_i < len(steps) and steps[self.scene_i][0] <= at:
            when, face, slow, chest, gesture, eyes = steps[self.scene_i]
            self.scene_i += 1
            if face:
                self.face.set(face, slow)
            if chest:
                self.chest.play(chest, max(1, (self.scene_ms - when) / 1000))
            if gesture and self.motion and not GENTLE:
                self.motion.gesture(gesture)
            if eyes:
                self.face.move(eyes)
        if self.scene_i >= len(steps):
            self.scene = None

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
        self.scene = None
        self.face.neural(False)
        c = self._clock_cfg()
        if c.get('enabled') and c.get('whileAsleep', 'clock') == 'clock' and self.show_clock():
            self.chest.play('sleeping')
        else:
            # Nodding off: the eyes take their time to close.
            self.face.set('sleepy', 1024)
            self.chest.play('sleeping')
        self.mode = 'sleeping'
        self.clock_until = None
        self.display.brightness(max(5, self.cfg['face'].get('brightness', 80) // 4))

    def listen(self, keep_going=None, talk=False):
        """Talk button, long touch or the portal: through the wake word stream when it's running.
        `talk`: not for one question but for a conversation."""
        self.stop_show()
        # "Wait, I meant...": cutting in on an answer in a conversation goes on with that conversation.
        cut, self.talk_cut = self.talk_cut, None
        if cut is not None and 0 <= time.ticks_diff(time.ticks_ms(), cut) < 3000:
            talk = True
        if self.wake and self.wake.connected:
            self.wake.request_listen(talk)
        else:
            asyncio.create_task(self.converse(keep_going, talk))

    def apply_config(self, cfg):
        """New settings from the server. They are only kept (and saved for the next start) once
        they have been put to use without an error: settings this version can't handle must not
        be what it wakes up with tomorrow."""
        old = self.cfg
        try:
            self._use_config(cfg)
        except Exception as e:
            self.note('New settings could not be used', repr(e))
            try:
                self._use_config(old)
            except Exception:
                pass
            # Not asked for again (the server would send the same ones every two seconds). Set last:
            # putting the old settings back also puts their version back.
            self.config_version = cfg.get('version')
            return
        if cfg.get('version') != old.get('version'):
            net.save_settings(cfg)

    def _use_config(self, cfg):
        for section in ('face', 'chest', 'voice', 'motion'):
            if not isinstance(cfg.get(section), dict):
                raise ValueError('no %s settings' % section)
        self.face.configure(cfg['face'])
        self.chest.configure(cfg['chest'])
        if self.audio:
            self.audio.lip_ms = cfg['face'].get('lipSyncMs', 250)
            # How loud the microphone is taken: set on the portal's Mic & speaker page, else as config.py says.
            self.audio.mic_shift = cfg['voice'].get('micShift') or config.MIC_SHIFT
        self.cfg = cfg
        self.config_version = cfg.get('version')
        # Just after the knob was turned, the server may still be sending the volume from before.
        if self.knob_at is not None and not 0 <= time.ticks_diff(time.ticks_ms(), self.knob_at) < 8000:
            self.knob_at = None     # (not kept: days later the chip's clock comes round to it again)
        if self.knob_at is None:
            self.volume = cfg['voice'].get('level', cfg['voice'].get('volume', 70))
            self.muted = bool(cfg['voice'].get('muted'))
            if self.audio:
                self.audio.volume = cfg['voice'].get('volume', 70)
        if self.motion:
            self.motion.configure(cfg['motion'])
        self._keep_startup(cfg.get('startup'))
        if self.mode == 'idle' and self.speed and self.face.mode == 'speed':
            pass    # a speed test is on its face and chest: they stay, and the new look comes when it ends
        elif self.mode == 'idle' and self.face.mode in ('picture', 'playing', 'ticker'):
            self.chest.play(self.cfg['chest'].get('idleAnimation', 'heartbeat'))
        elif self.mode == 'idle':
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
        # (The lines printed from here to "paired" are what the portal's Cable page follows: shared/cable.ts.)
        if not net.known_networks(config.WIFI_SSID, config.WIFI_PASSWORD):
            # Built without a network: straight to the hotspot, where a phone tells it one.
            self.wifi_setup()
        while True:
            known = [n['ssid'] for n in net.known_networks(config.WIFI_SSID, config.WIFI_PASSWORD)]
            if known:
                print('Wi-Fi: looking for', ' or '.join(known))
            try:
                self.wlan = net.join_known(config.WIFI_SSID, config.WIFI_PASSWORD, config.ROBOT_NAME, self.tick)
            except Exception as e:
                print('wifi:', e)
                self.wlan = None
            if self.wlan:
                print('Wi-Fi: joined %s, address %s' % (self._ssid(), net.address(self.wlan)))
                return
            if known:
                print('Wi-Fi: could not join %s (%s)' % (' or '.join(known), net.why))
            rounds += 1
            if self.in_demo() and net.load_state().get('paired'):
                # Switched on at a demo before the hotspot is up: no "WI-FI ?" and no setup page on
                # its face in front of people. It starts anyway, alone, and keeps looking.
                self.wlan = net.radio()
                self.alone_start = True
                return
            # Couldn't join: show it, wait a little, try again. After two rounds it opens its own
            # hotspot, so a phone can tell it about the Wi-Fi here.
            self.face.show_text('WI-FI', '?')
            self.chest.play('warning')
            for _ in range(100):
                self.chest.tick()
                time.sleep_ms(50)
            if rounds >= 2:
                # A network that was just typed in gets one try: if the password was wrong, the
                # hotspot is back within half a minute instead of a whole one.
                rounds = 1 if self.wifi_setup() else 0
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
            try:
                self.wlan = net.join_known(config.WIFI_SSID, config.WIFI_PASSWORD, config.ROBOT_NAME, self.chest.tick)
            except Exception as e:
                print('wifi:', e)
                self.wlan = None
            return bool(self.wlan)
        saved = False
        print('Wi-Fi: my own hotspot is open: Pico-Bot-Setup')
        try:
            saved = setup.run(config.ROBOT_NAME, net.load_state(), config.SERVER_URL, net.save_state, self.chest.tick, again)
        except Exception as e:
            print('wifi setup failed:', e)
            time.sleep(2)       # whatever it was, don't spin
        sys.modules.pop('setup', None)
        sys.modules.pop('setup_data', None)
        gc.collect()
        return saved

    async def pair(self):
        """Says hello until a person types the code shown on the face into the portal."""
        me = net.identity()
        state = net.load_state()
        url = state.get('server') or config.SERVER_URL
        self.server = net.Server(url, me['id'], me['secret'], state.get('link'))
        self.server.where = self._ssid
        if self.alone_start:
            self.offline = True
            return
        if self.server.guarded():
            # It knows an away address (or an encrypted door at home): home first, then away.
            await self.find_server()
        hello = self.hello = {
            'id': me['id'], 'secret': me['secret'], 'name': config.ROBOT_NAME, 'board': config.BOARD,
            'firmware': self.version, 'ip': net.address(self.wlan),
            'capabilities': {'matrix': config.MATRIX, 'audio': config.AUDIO, 'servos': config.SERVOS, 'touch': config.TOUCH,
                             'presence': bool(self.presence), 'knob': bool(self.knob),
                             # Which pin each touch button is on, and which of them rest high.
                             'pins': self.pins,
                             'buttons': {b.name: b.pin_no for b in self.buttons} or False, 'buttonsHigh': [b.name for b in self.buttons if b.rest],
                             # What this version can do that older ones can't: reactions, eye moves, seasonal looks; a show; the speed dial; pictures and songs on its face; a microphone check.
                             'life': 1, 'show': True, 'speedtest': True, 'panels': 1, 'micCheck': True,
                             # The stopwatch, timers and the like on its face.
                             'ticker': 1,
                             # Drawings with an answer: a die, a coin, the moon.
                             'sketches': 1,
                             # Conversations: it listens again by itself after an answer.
                             'talk': 1,
                             # Looking which parts are really connected (probe.py).
                             'findParts': 1},
        }
        shown = None
        failures = 0
        print('Server: asking', self.server.url)
        while True:
            try:
                answer = await self.server.request('POST', '/api/device/announce', hello)
                failures = 0
                if answer.get('status') == 'paired':
                    print('Server: paired, all is well')
                    if shown:
                        self.face.set('happy')
                    if not state.get('paired'):
                        state = net.load_state()
                        state['paired'] = True
                        net.save_state(state)
                    return
                code = answer.get('code')
                if code and code != shown:
                    print('Pairing code: %s for %s' % (code, me['id']))
                    self.face.show_text('PAIR', code)
                    self.chest.play('notification')
                    shown = code
            except Exception as e:
                failures += 1
                print('hello failed:', e)
                if failures >= 3 or self.server.guarded():
                    # Maybe the server moved: ask the network. (Or this isn't home: try the away address.)
                    await self.find_server()
                if failures >= 3:
                    failures = 0
                    if await self.other_network():
                        continue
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

    async def _discover(self):
        return await net.discover(net.identity()['id'], config.ROBOT_NAME, config.BOARD)

    async def find_server(self):
        """Asks the network where the server is now (it may have a new address). True if it moved.
        A robot that knows an away address looks further: home first, then away (net.Server.reach)."""
        server = self.server
        if server.guarded():
            was = server.route
            way = await server.reach(self._ssid(), self._discover)
            if server.moved:
                print('server found at', server.moved)
                self._keep('server', server.moved)
            if way and way != was:
                self.route_changed(was, way)
            return bool(server.moved) or (bool(way) and way != was)
        found = await self._discover()
        if not found or found == server.url:
            return False
        print('server found at', found)
        server.set_url(found)
        self._keep('server', found)
        return True

    def route_changed(self, was, way):
        print('server: now by way of', way)
        if way == 'away' and self.server.forced is not None:
            self.note('It is trying the away address', 'Asked for from the portal. It goes back to the home connection by itself after a few minutes.')
        elif way == 'away':
            self.note('It is away from home', 'It could not reach home on this Wi-Fi, so it is using the away address.')
        elif was == 'away':
            self.note('It is back home', 'It found its server on this Wi-Fi again and stopped using the away address.')
        elif way == 'home' and was == 'door':
            self.note('It is talking to the server unencrypted', 'The encrypted door at home did not answer or its certificate was not the expected one, so it went back to the plain connection.')
        # The wake word connection belongs to the way it was made on: it starts again on the new one.
        if self.wake and self.wake.connected:
            self.wake.inbox.append({'event': '_closed'})

    async def use_link(self, link):
        """The server's word on the other ways in (an away address, its encrypted door). Kept for the
        next start, and acted on at once."""
        if link is None or not self.server.set_link(link):
            return
        state = net.load_state()
        state['link'] = link
        net.save_state(state)
        if self.server.route == 'home' and self._ssid():
            # The network on which its own server tells it this is a home network.
            net.remember_home(self._ssid())
        if self.server.guarded() or self.server.route != 'home':
            await self.find_server()

    # --- the running robot ---------------------------------------------------------------

    async def keep_running(self, name, job):
        """Runs a background job (the animation, the inputs) and starts it again if an error stops
        it: otherwise the eyes would freeze for good while the rest carried on. The error goes to
        error.log and the Diagnostics page. A job that fails five times in a minute can't be
        saved this way: the robot restarts (main.py), which also undoes a bad update or setting."""
        fails = 0
        while True:
            began = time.ticks_ms()
            try:
                await job()
                return
            except asyncio.CancelledError:
                raise
            except Exception as e:
                sys.print_exception(e)
                diag.log_error(e, name)
                if time.ticks_diff(time.ticks_ms(), began) > 60000:
                    fails = 0
                fails += 1
                if fails == 1:
                    self.note('Its %s stopped and was started again' % name, repr(e))
                if fails >= 5:
                    self.fatal = e
                    return
                self.busy = False
                self.face._fresh()
                await asyncio.sleep_ms(300 * fails)

    async def animate(self):
        while True:
            if not self.busy:
                self.tick()
            await asyncio.sleep_ms(40)

    async def move_arms(self):
        # The arms get a turn more often than the face while they move: a servo takes a new position
        # fifty times a second, and a gesture looks smoother for it.
        while True:
            if self.motion.busy() and not self.busy:
                self.motion.tick()
                await asyncio.sleep_ms(20)
            else:
                await asyncio.sleep_ms(60)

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
                elif self.mode == 'listening' and self.face.mode == 'text':
                    self.face.set('listening')      # the card has been up long enough
            if self.clock_until and time.ticks_diff(now, self.clock_until) > 0:
                # The clock was only shown for a moment ("what time is it?").
                self.clock_until = None
                if self.mode == 'clock':
                    self.idle()
            if self.hold_until and time.ticks_diff(now, self.hold_until) > 0:
                self.hold_until = None
            if self.mode in ('idle', 'clock') and not self.hold_until:
                quiet = time.ticks_diff(now, self.last_active)
                if quiet < 0:
                    # Left alone for most of a week: the chip's clock has come round. Still "a long time".
                    quiet = 1 << 28
                    self.last_active = time.ticks_add(now, -quiet)
                sleep_after = self.cfg['face'].get('sleepAfterMinutes', 30)
                c = self._clock_cfg()
                pres = self.cfg.get('presence') or {}
                watching = self.presence and pres.get('enabled', True)
                away = self.presence.away_ms() if watching else 0
                # (A picture, a timer or a song on its face stays up: it neither dozes off nor turns into a clock.)
                shows = self.picture or self.playing or (self.ticker and self.ticker.awake(now))
                if watching and pres.get('awayMinutes') and away > pres['awayMinutes'] * 60000 and self.mode != 'sleeping':
                    # Nobody has been there for a while: it nods off, and wakes when someone comes back.
                    self.go_to_sleep()
                    self.away_sleep = True
                elif sleep_after and quiet > sleep_after * 60000 and not shows and not (watching and self.presence.present):
                    self.go_to_sleep()
                    self.away_sleep = bool(watching)
                elif self.mode == 'idle' and c.get('enabled') and not shows and quiet > c.get('afterMinutes', 5) * 60000:
                    self.show_clock()
            if self.picture or self.playing or self.ticker:
                self.use_panels(now)
            if self.presence:
                seen = self.presence.poll()
                if seen:
                    self.event('presence', '1' if seen == 'arrived' else '0')
                    pres = self.cfg.get('presence') or {}
                    if seen == 'arrived' and pres.get('enabled', True) and pres.get('wake', True) and self.mode == 'sleeping' and self.away_sleep and not self.busy:
                        # Someone walked in: eyes open, a stretch, a smile.
                        self.away_sleep = False
                        self.poke()
                        self.react('wake')
            demo = self.in_demo()
            if demo and self.alone() and self.mode == 'idle' and not self.show and not self.busy and not self.picture and not self.ticker:
                self.alone_fidget(now)
            else:
                self.fidget_at = None
            if self.knob:
                self.use_knob()
            if self.buttons:
                self.use_buttons()
            if self.touch:
                t = self.touch.poll()
                if self.touch.slow:
                    self.touch.slow = None      # (said once)
                    self.note('Its touch sensor is not answering', 'Nothing answers on the touch wires, so it only looks there every two seconds. Fine if the touch screen is not fitted yet; otherwise check the SDA and SCL wires.')
                if t == 'tap':
                    self.event('touch')
                    self.drop_panels()              # a picture, a timer or a song goes away
                    if self.music:
                        self.music_stop = True      # a tap on the head stops the music
                    if self.show:
                        self.stop_show()            # and the show
                    elif self.poke('touch'):
                        self.react('pat')
                elif t == 'hold' and not self.busy and not self.show:
                    # In a demo, with nothing to listen with (no microphone, or no server in reach),
                    # holding its head starts the show instead.
                    if self.audio and not (demo and self.alone()):
                        self.event('hold')
                        self.listen()
                    elif demo:
                        self.start_show()
            pressed = self.talk()
            if pressed and not held and not self.busy:
                if self.show:
                    self.stop_show()
                elif self.audio and not (demo and self.alone()):
                    self.event('button')
                    self.listen(self.talk)
                elif demo:
                    self.start_show()       # the same for the talk button
            held = pressed

    async def heartbeat(self):
        failures = 0
        dropped = False
        last_error = ''
        self.looked_home = time.ticks_ms()
        crash = diag.new_crash()
        if crash:
            # It crashed before this start: main.py wrote down why, and the server gets to see it.
            await self.send_report({'kind': 'crash', 'text': crash})
        while True:
            if self.fatal:
                raise self.fatal
            self.hurry = False
            now = time.ticks_ms()
            self._up_ms += time.ticks_diff(now, self._up_at)
            self._up_at = now
            if self._storage_at is None or not 0 <= time.ticks_diff(now, self._storage_at) < 60000:
                # Asking the flash how full it is means walking through it: once a minute is plenty.
                self._storage = diag.storage()
                self._storage_at = now
            free, total = self._storage
            body = {
                'state': {'expression': self.face.expression if self.face.mode in ('eyes', 'speed') else self.face.mode,
                          'picture': self.picture.id if self.picture else '',
                          'chest': self.chest.key, 'mode': self.mode, 'uptime': self._up_ms // 1000,
                          'freeMemory': gc.mem_free(), 'rssi': net.signal(self.wlan),
                          'ip': net.address(self.wlan), 'firmware': self.version,
                          'ssid': self._ssid(), 'networks': [n['ssid'] for n in net.known_networks(config.WIFI_SSID, config.WIFI_PASSWORD)][:8],
                          'pick': self._pick(),
                          'music': bool(self.music), 'present': self.presence.present if self.presence else None,
                          'storageFree': free, 'storageTotal': total, 'memoryTotal': gc.mem_free() + gc.mem_alloc(),
                          'temp': diag.temperature(), 'resetCause': self.reset_cause, 'lag': self.lag,
                          'link': self.server.route, 'tlsMs': self.server.tls_ms},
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
                # Only what was sent goes; the oldest may have been dropped meanwhile to make room.
                sent = body['events'][:-1] if news else body['events']
                self.events = [e for e in self.events if not any(e is x for x in sent)]
                if news and self.knob_news == news:
                    self.knob_news = None
                self.lag = 0
                if self.trial:
                    # The new version runs and reaches the server: the update has proved itself.
                    self.trial = False
                    ota.commit()
                if dropped and failures >= 2:
                    self.note('Wi-Fi dropped and was joined again', 'It missed %d check-ins.' % failures)
                elif failures >= 5:
                    self.note('Back in touch with the server', 'after %d missed check-ins' % failures)
                failures = 0
                dropped = False
                self.offline = False
                self.alone_start = False
                here = self._ssid()
                if here != self.proved:
                    self.proved = here
                    net.server_here(here, True)
                self.net_seen = time.ticks_ms()
                poll = answer.get('pollMs', 2000)
                if 'utcOffset' in answer and answer['utcOffset'] != self._utc:
                    # (Compared with what it was told last time, not with the file, at every check-in.)
                    self._keep('utcOffset', answer['utcOffset'])
                    self._utc = answer['utcOffset']
                if answer.get('config'):
                    self.apply_config(answer['config'])
                    await self.use_link(answer['config'].get('link'))
                    await self.keep_pictures()
                if answer.get('time'):
                    self.set_time(answer['time'])
                if 'weather' in answer:
                    self.chest.set_weather(answer['weather'])
                    self.face.weather = answer['weather']
                self.interrupted = False
                for cmd in answer.get('commands', []):
                    await self.run(cmd)
                if self.move_to:
                    await self.change_wifi()
            except net.HttpError as e:
                if e.status == 401 and self.server.route != 'away':
                    # The server forgot this robot (it was removed): start over with a new pairing.
                    # (Not on the word of an away address: pairing happens at home.)
                    net.forget_pairing()
                    net.restart()
                print('heartbeat failed:', e)
                last_error = repr(e)
                failures += 1
            except Exception as e:
                print('heartbeat failed:', e)
                last_error = repr(e)
                failures += 1
            if failures and net.signal(self.wlan) is None:
                dropped = True      # (the chip usually gets back on by itself; this is for the record)
            self.missed = failures
            if failures >= 2 and any(e['type'] == 'press' for e in self.events):
                # Asked with a button and never delivered: said now, not carried out minutes later.
                self.events = [e for e in self.events if e['type'] != 'press']
                self.cannot_ask()
            demo = self.in_demo()
            guarded = self.server.guarded()
            if guarded and not failures and self.server.route == 'away' and time.ticks_diff(time.ticks_ms(), self.looked_home) > 60000:
                # Away, and all is well: now and then, see whether home is back in reach.
                self.looked_home = time.ticks_ms()
                await self.find_server()
            if failures and (failures % (4 if demo else 5) == 0 or (guarded and (failures == 2 or (failures == 1 and self.server.silent)))):
                # Lost touch: rejoin the Wi-Fi if it dropped, and if the Wi-Fi is fine, the server may
                # have moved (a new address after a restart): ask the network where it is now.
                # With an away address it looks sooner, and tries that when home doesn't answer.
                # At once when the Wi-Fi changed under it: the address it had may be anybody's here.
                if not self.offline and not demo:
                    self.chest.play('wifi', 4)
                if failures >= 15:
                    self.offline = True
                if demo and not self.wlan.isconnected() and time.ticks_diff(time.ticks_ms(), self.net_seen) < DEMO_PATIENCE_MS:
                    # In front of people a dropped hotspot is not announced on its face: a quiet
                    # look for the network now and then, and everything else carries on.
                    if self.rejoin() and guarded:
                        await self.find_server()
                elif not self.wlan.isconnected():
                    was = self.mode
                    self.connect(quiet=True)
                    if was == 'sleeping':
                        self.go_to_sleep()
                    elif was != 'clock' or not self.show_clock():
                        self.idle()
                    if guarded:
                        await self.find_server()    # maybe another network now: home, or away
                elif not demo and failures % 60 == 30 and await self.other_network():
                    pass        # the server answers on another Wi-Fi it knows: it is on that one now
                elif guarded or failures % 10 == 0:
                    if self.server.forced is not None and failures >= 5:
                        self.server.forced = None
                        self.note('The away address did not work', 'It was asked to try the away address and could not check in through it, so it went back to the home connection. The last error: %s' % last_error)
                    await self.find_server()
            if len(self.done) > 40:
                del self.done[:len(self.done) - 40]
            gc.collect()
            # Alone (another building, or the server is off): look for it less often. (In a demo a
            # little more often: the hotspot is probably about to come back.)
            await self.nap((5000 if demo else 10000) if self.offline and failures else poll)

    async def nap(self, ms):
        """The pause between two check-ins. A button that asks the server something ends it early."""
        end = time.ticks_add(time.ticks_ms(), int(ms))
        while not self.hurry:
            left = time.ticks_diff(end, time.ticks_ms())
            if left <= 0:
                return
            await asyncio.sleep_ms(min(left, 60))

    async def run(self, cmd):
        kind = cmd.get('type')
        ok, error = True, None
        # "Ambient" commands are the robot's own little fidgets (the Quirks page). They don't count as
        # company: a resting robot keeps resting, and a sleeping one isn't bothered at all.
        ambient = cmd.get('ambient')
        # (A song for its face waits its turn there, so only sleep turns that away. A timer goes on while it
        # sleeps. And while one is on its face its eyes stay off it, but its chest may do as it likes.)
        if ambient and kind != 'ticker' and (self.mode == 'sleeping' or (kind != 'playing' and (
                self.busy or self.speed or self.picture or self.playing or (self.ticker and kind not in ('matrix', 'chest')) or self.mode not in ('idle', 'clock')))):
            self.done.append({'id': cmd['id'], 'ok': True})
            return
        if not ambient and kind not in ('thinking', 'sleep', 'clock', 'wifi_scan'):
            self.poke('command')
        if not ambient and kind in ('expression', 'clock', 'sleep') and (kind != 'clock' or cmd.get('on', True)) and not cmd.get('seconds'):
            # Something else was picked for its face, and not just for a moment. (Asleep or as a clock it
            # keeps its timer in mind: that is back when it wakes.)
            self.drop_panels(*(() if kind == 'expression' else ('picture', 'playing')))
        if self.show and kind in ('picture', 'say', 'listen', 'sleep', 'music', 'selftest', 'find_parts', 'mic_check', 'update', 'reboot', 'parts', 'identify', 'wifi_join'):
            self.stop_show()            # one thing at a time
            for _ in range(20):
                if not self.show:
                    break
                await asyncio.sleep_ms(50)
        try:
            if kind == 'show':
                if self.show:
                    self.stop_show()
                    for _ in range(20):
                        if not self.show:
                            break
                        await asyncio.sleep_ms(50)
                if not self.start_show(cmd.get('score'), cmd.get('act')):
                    ok, error = False, 'busy' if self.busy or self.show else 'no show to play'
            elif kind == 'show_stop':
                self.stop_show()
            elif kind == 'expression':
                if ambient and self.mode == 'clock':
                    # Peekaboo: its eyes come out from behind the clock for a moment, then it rests again.
                    seconds = cmd.get('seconds') or 3
                    self.mode = 'idle'
                    self.hold_until = time.ticks_add(time.ticks_ms(), int(seconds * 1000) + 300)
                    self.express(cmd['name'], seconds)
                else:
                    self.face.neural(False)
                    self.express(cmd['name'], cmd.get('seconds'))
            elif kind == 'react':
                if ambient and self.mode == 'clock':
                    # Out from behind the clock for as long as it takes, then it rests again.
                    self.mode = 'idle'
                    self.hold_until = time.ticks_add(time.ticks_ms(), M.REACTIONS.get(cmd.get('name'), (3000,))[0] + 300)
                self.face.neural(False)
                if not self.react(cmd.get('name')):
                    ok, error = False, 'a reaction this version does not know'
            elif kind == 'eyes':
                self.face.neural(False)
                self.face.move(cmd.get('name'))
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
            elif kind == 'say' and self.interrupted:
                ok, error = False, 'interrupted'
            elif kind == 'say':
                await self.say(cmd.get('text', ''), cmd.get('audio'), cmd.get('expression'), cmd.get('chest'), cmd.get('gesture'), None, cmd.get('eyes'), cmd.get('show'), cmd.get('card'))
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
                if self.audio and not self.busy and not self.asking and not self.talking:
                    self.listen(None, bool(cmd.get('talk')))
                else:
                    ok, error = False, 'no microphone fitted' if not self.audio else 'busy'
            elif kind == 'mic_check':
                if not self.audio:
                    ok, error = False, 'no microphone fitted'
                elif self.busy or self.asking or self.talking:
                    ok, error = False, 'busy'
                else:
                    await self.mic_check(cmd.get('seconds') or 6)
            elif kind == 'thinking':
                self.thinking(cmd.get('on', True))
            elif kind == 'text':
                if cmd.get('card'):
                    self.face.show_card(cmd['card'])
                else:
                    self.face.show_text(cmd.get('text', '')[:12])
                self.revert_at = time.ticks_add(time.ticks_ms(), int(cmd.get('seconds', 5) * 1000))
            elif kind == 'picture':
                if not cmd.get('on', True):
                    self.drop_panels('picture')
                else:
                    import picture
                    await picture.fetch(self, cmd.get('picture'))
                    self.drop_panels('picture')
                    self.picture = picture.Picture(self.face, cmd['picture'], cmd.get('seconds') or 0)
                    self.revert_at = None
                    self.scene = None
                    if self.mode == 'idle':
                        self.idle()
            elif kind == 'playing':
                self.drop_panels('playing')
                if cmd.get('on', True):
                    if self.mode == 'clock':
                        self.mode = 'idle'      # (the clock is back by itself once the song is off its face)
                        self.idle()
                    import playing
                    self.playing = playing.Playing(self.face, cmd, cmd.get('at') or 0, cmd.get('seconds') or 0, bool(cmd.get('own')))
            elif kind == 'ticker':
                if not cmd.get('on', True):
                    # One that was covered for a moment is taken away underneath.
                    if self.ticker and self.ticker.under and not cmd.get('all'):
                        self.ticker.under = None
                    elif self.ticker and (not self.ticker.passing or cmd.get('all')):
                        self.drop_panels('ticker')
                else:
                    import ticker
                    new = ticker.Ticker(self.face, cmd, cmd.get('at') or 0, cmd.get('seconds') or 0, self.ticker and (self.ticker.under if self.ticker.passing else self.ticker))
                    if self.ticker and self.ticker.passing and not new.passing:
                        self.ticker.under = new     # (after the counting)
                    else:
                        if self.mode == 'clock':
                            self.mode = 'idle'
                            self.idle()
                        self.show_ticker(new)
            elif kind == 'speedtest':
                # The server measures the internet line; the dial on the face follows along (speed.py).
                if not self.speed:
                    import speed
                    self.speed = asyncio.create_task(speed.run(self))
            elif kind == 'identify':
                self.express('happy', 4)
                self.chest.play('heartbeat', 4)
                if self.motion:
                    self.motion.gesture('wave')
                if self.audio:
                    self.audio.beeps(((880, 120), (1320, 160)))
            elif kind == 'wifi':
                self.wifi(cmd)
            elif kind == 'wifi_auto':
                self._keep('pick', '')
                self._picked = None
            elif kind == 'wifi_scan':
                self.look_until = time.ticks_add(time.ticks_ms(), int((cmd.get('seconds') or 0) * 1000))
                if not self.looking:
                    self.looking = asyncio.create_task(self.look_around())
            elif kind == 'wifi_join':
                # Done once this check-in's other commands are; how it went is told with the next one.
                if self.move_to:
                    self.done.append({'id': self.move_to['id'], 'ok': False, 'error': 'another network was picked'})
                self.move_to = cmd
                return
            elif kind == 'route':
                # The portal's "try the away address": use it for a few minutes although home is
                # right here, then go back by itself.
                if cmd.get('to') == 'away' and self.server.link.get('away'):
                    self.server.forced = time.ticks_add(time.ticks_ms(), int(cmd.get('minutes') or 5) * 60000)
                elif cmd.get('to') == 'away':
                    raise OSError('it has not been given an away address yet')
                else:
                    self.server.forced = None
                self.done.append({'id': cmd['id'], 'ok': True})
                await self.find_server()
                return
            elif kind == 'parts':
                # New pins only count from the next start, so it restarts (as it does for an update).
                import inputs
                why = inputs.switch_trouble(config, cmd, self.fitted)
                if why:
                    self.done.append({'id': cmd['id'], 'ok': False, 'error': why})
                    return
                self.parts(cmd)
                self.done.append({'id': cmd['id'], 'ok': True})
                try:
                    await self.server.request('POST', '/api/device/heartbeat', {'done': self.done})
                except Exception:
                    pass
                net.restart()
            elif kind == 'selftest':
                self.busy = True
                # The wake word may be listening: it lets go of the microphone when it sees "busy".
                if self.wake:
                    await asyncio.sleep_ms(400)
                try:
                    import checkup
                    found = checkup.quick(self, cmd.get('part'))
                finally:
                    self.busy = False
                    sys.modules.pop('checkup', None)
                    self.idle()
                    if self.motion:
                        self.motion.gesture('center')   # arms back where they rest
                for what, detail in found:
                    self.note(what, detail)
            elif kind == 'find_parts':
                if self.busy or self.asking or self.talking:
                    ok, error = False, 'busy'
                else:
                    await self.stop_music()
                    self.busy = True
                    if self.wake:
                        await asyncio.sleep_ms(400)     # (it lets go of the microphone when it sees "busy")
                    self.face.show_text('PARTS ?')
                    try:
                        import probe
                        found, pins = probe.run(self), probe.wires(self)
                    finally:
                        self.busy = False
                        sys.modules.pop('probe', None)
                        sys.modules.pop('checkup', None)
                        self.idle()
                    await self.send_report({'kind': 'parts', 'parts': found, 'pins': pins})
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
                net.restart()
            elif kind == 'reboot':
                self.done.append({'id': cmd['id'], 'ok': True})
                try:
                    await self.server.request('POST', '/api/device/heartbeat', {'done': self.done})
                except Exception:
                    pass
                net.restart()
            else:
                ok, error = False, 'unknown command ' + str(kind)
        except Exception as e:
            ok, error = False, str(e)[:180]
        self.done.append({'id': cmd['id'], 'ok': ok, 'error': error} if error else {'id': cmd['id'], 'ok': ok})

    async def keep_pictures(self):
        """The show's picture is fetched along with its settings: by the time it plays, on a hotspot that
        may have dropped, it is on the robot."""
        score = (self.cfg.get('demo') or {}).get('score')
        if not score:
            return
        try:
            import picture
            for pid in picture.wanted(score):
                await picture.fetch(self, pid)
        except Exception as e:
            print('no picture for the show:', e)
        if not self.picture and not self.show:
            sys.modules.pop('picture', None)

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
            if state.get('pick') == cmd['forget']:
                state['pick'] = ''
                self._picked = None
        if cmd.get('ssid'):
            nets = [n for n in nets if n.get('ssid') != cmd['ssid']]
            nets.append({'ssid': cmd['ssid'], 'password': cmd.get('password', '')})
        state['networks'] = nets[-8:]
        net.save_state(state)

    def _pick(self):
        if self._picked is None:
            self._picked = net.load_state().get('pick') or ''
        return self._picked

    async def _scan(self):
        """What the radio hears. A scan takes seconds, so it runs beside the animations."""
        while self.scanning:
            await asyncio.sleep_ms(100)
        self.scanning = True
        box = {}

        def go():
            try:
                box['rows'] = net.radio().scan()
            except Exception as e:
                box['error'] = e
        try:
            net.in_background(go)
            for _ in range(300):
                if box:
                    break
                await asyncio.sleep_ms(50)
        finally:
            self.scanning = False
        if 'rows' not in box:
            raise box.get('error') or OSError('the scan did not end')
        return box['rows']

    async def look_around(self):
        """Tells the portal which networks are around and how strong, every few seconds for as long as it asked."""
        try:
            while True:
                # (Listening for networks interrupts everything else on the air for a moment: not while it talks.)
                if not (self.busy or self.music or self.speed or self.move_to):
                    try:
                        rows = await self._scan()
                        await self.send_report({'kind': 'networks', 'nets': net.nearby(rows, net.known_networks(config.WIFI_SSID, config.WIFI_PASSWORD))})
                    except Exception as e:
                        print('scan:', e)
                if time.ticks_diff(self.look_until, time.ticks_ms()) <= 0:
                    return
                await asyncio.sleep_ms(5000)
        finally:
            self.looking = None

    async def _answers(self):
        """Whether the server can be reached on the Wi-Fi it has just joined."""
        for n in range(3):
            if n or self.server.guarded():
                await self.find_server()
            try:
                await self.server.request('POST', '/api/device/announce', self.hello, 6)
                return True
            except net.HttpError as e:
                if e.status:
                    return True
            except Exception as e:
                print('no answer on this Wi-Fi:', e)
            await asyncio.sleep_ms(1000)
        return False

    async def _off_the_air(self):
        """Lets go of the Wi-Fi it is on, before it joins another."""
        while self.scanning:
            await asyncio.sleep_ms(50)
        self.server.hang_up()
        if self.wake and self.wake.connected:
            self.wake.inbox.append({'event': '_closed'})
        net.leave(self.wlan)
        await asyncio.sleep_ms(300)

    async def change_wifi(self):
        """The portal picked a network: joins it, and stays when the server answers there too. If not,
        it goes back to the best of the others, so a wrong choice never loses the robot."""
        cmd = self.move_to
        ssid = cmd.get('ssid') or ''
        typed = cmd.get('password')
        password = typed
        for _ in range(200):                # let it finish its sentence
            if not self.busy:
                break
            await asyncio.sleep_ms(100)
        await self.stop_music()
        error = None
        try:
            if password is None:
                password = net.find_password(ssid, config.WIFI_SSID, config.WIFI_PASSWORD)
            if password is None:
                error = 'It does not know the password of %s.' % ssid
                return
            self.express('thinking')
            self.chest.play('wifi')
            try:
                order = net.in_order(await self._scan(), [{'ssid': ssid, 'password': password}])
            except Exception as e:
                print('scan:', e)
                order = []
            # (Not seen: it may hide its name, so it is tried all the same.)
            name, password, bssid = order[0] if order else (ssid, password, None)
            was = self._ssid()
            await self._off_the_air()
            wlan = net.join_one(name, password, bssid, config.ROBOT_NAME, self.tick, 15)
            if wlan:
                self.wlan = wlan
                if await self._answers():
                    net.settle_on(name, typed)
                    self._picked = None
                    return
                error = 'It joined %s, but could not reach the server from there.' % name
                if was != name:
                    net.server_here(name, False)
            elif net.why == 'password':
                error = '%s did not let it in: the password is probably wrong.' % name
            elif not order:
                error = '%s is not in range.' % name
            else:
                error = '%s did not let it in.' % name
            await self._off_the_air()
            self.wlan = net.join_known(config.WIFI_SSID, config.WIFI_PASSWORD, config.ROBOT_NAME, self.tick) or self.wlan
            if self.server.guarded():
                await self.find_server()
        except Exception as e:
            error = error or str(e)
        finally:
            self.move_to = None
            result = {'id': cmd['id'], 'ok': not error}
            if error:
                result['error'] = error[:180]
            self.done.append(result)
            self.idle()
            self.express('sad' if error else 'happy', 3)

    async def other_network(self):
        """On the Wi-Fi, but the server doesn't answer: maybe it does on another network it knows (a
        guest or office network can keep the two apart). True when it does, and then it stays there."""
        here = self._ssid()
        nets = [n for n in net.known_networks(config.WIFI_SSID, config.WIFI_PASSWORD) if n['ssid'] != here]
        if not here or not nets:
            return False
        try:
            order = net.in_order(await self._scan(), nets)
        except Exception as e:
            print('scan:', e)
            return False
        if not order:
            return False
        for name, password, bssid in order:
            await self._off_the_air()
            wlan = net.join_one(name, password, bssid, config.ROBOT_NAME, self.tick, 12)
            if wlan:
                self.wlan = wlan
                if await self._answers():
                    net.server_here(here, False)
                    self.note('It changed to another Wi-Fi', 'The server did not answer on %s, and it does on %s.' % (here, name))
                    return True
        await self._off_the_air()
        self.wlan = net.join_known(config.WIFI_SSID, config.WIFI_PASSWORD, config.ROBOT_NAME, self.tick) or self.wlan
        if self.server.guarded():
            await self.find_server()
        return False

    def use_knob(self):
        """The knob: turning changes the volume, a push mutes (or unmutes), holding it starts listening.
        The face shows the ring at once; the server hears about it with the next heartbeat."""
        clicks = self.knob.take()
        pushed = self.knob.button()
        if not clicks and not pushed:
            return
        if pushed == 'hold':
            if self.audio and not self.busy:
                self.event('button')
                self.listen()
            return
        # Faster turning takes bigger steps.
        self.set_volume(clicks * (2 if abs(clicks) == 1 else 5), pushed == 'press')

    def set_volume(self, by, mute=False):
        """Louder or quieter by so much, or (mute) the sound off and on again: from the knob or a button."""
        if by:
            self.volume = max(0, min(100, self.volume + by))
            if self.muted and by > 0:
                self.muted = False      # turning it up while muted brings the sound back
        if mute:
            self.muted = not self.muted
        self.knob_at = time.ticks_ms()
        if self.audio:
            self.audio.volume = 0 if self.muted else self.volume
        if not self.busy:
            self.face.show_volume(self.volume, self.muted)
        # Told to the server with the next heartbeat: only the newest setting, however far it was turned.
        self.knob_news = '%d,%d' % (self.volume, 1 if self.muted else 0)
        if self.mode in ('clock', 'sleeping') and mute:
            self.poke('touch')
        else:
            self.last_active = time.ticks_ms()

    # --- the touch buttons on its base ----------------------------------------------------

    def button_plan(self, b):
        """What each press of this button does: {'tap': 'talk', 'hold': 'ask', ...}."""
        return (self.cfg.get('buttons') or BUTTONS).get(b.name) or {}

    def use_buttons(self):
        cfg = self.cfg.get('buttons') or BUTTONS
        for b in self.buttons:
            plan = self.button_plan(b)
            what = b.poll(plan, cfg.get('gap', 350), cfg.get('hold', 700), self.talks_on(plan))
            if b.stuck:
                b.stuck = False     # (said once)
                self.note('Its %s button seems to be pressed all the time' % b.name, 'Either something is touching it, or it rests the other way: change "rests high" for it on the robot\'s page in the portal, under Wi-Fi & update.')
            if what:
                self.press(b, what)

    def talks_on(self, plan):
        """Tap to talk, double tap for a conversation. It doesn't wait to see which it is: it listens
        at the first tap, and a second one makes a conversation of what it is already listening to."""
        return plan.get('tap') == 'talk' and plan.get('double') == 'converse' and 'triple' not in plan

    def press(self, b, what):
        """A button was tapped once, twice or three times, or held. A few things it does itself, at
        once; 'ask' is for the server, which knows what this press means (server/utils/buttons.ts)."""
        act = self.button_plan(b).get(what)
        if self.show:
            self.stop_show()        # any button ends the show, and does nothing else
            self.event('press', '%s,%s,show' % (b.name, what))
            return
        now = time.ticks_ms()
        since = time.ticks_diff(now, self.tapped_at)
        if act in ('talk', 'converse') and not self.busy and not self.asking and self.wake and self.wake.connected:
            # Through the wake word connection the taps after the first arrive here.
            if act == 'talk' and self.talks_on(self.button_plan(b)) and 0 <= since < (self.cfg.get('buttons') or BUTTONS).get('gap', 350) + 300:
                self.tapped_at = time.ticks_add(now, -10000)
                self.event('press', '%s,double,converse' % b.name)
                self.wake.tell('talk')
                return
            if self.mode == 'listening':
                self.wake.tell('enough')
                return
        if self.busy or self.asking or self.mode == 'listening':
            return
        if act in ('ask', 'talk', 'converse') and self.in_demo() and self.alone():
            self.start_show()       # nobody to ask, in front of people: the show, as with its talk button
            return
        if act == 'ask' and self.alone():
            self.cannot_ask()
            return
        if act in ('talk', 'converse') and not self.audio:
            self.express('confused', 3)
            return
        self.event('press', '%s,%s,%s' % (b.name, what, act))
        self.hurry = True
        if act in ('talk', 'converse'):
            self.tapped_at = now
            # Held, it listens for as long as the finger stays; tapped, until you stop talking or tap again.
            self.listen(b.down if what == 'hold' and act == 'talk' else self._until_tapped(b), act == 'converse')
        elif act == 'mute':
            self.set_volume(0, True)
        elif act in ('louder', 'quieter'):
            self.set_volume(10 if act == 'louder' else -10)
        elif act == 'sleep':
            if self.mode == 'sleeping':
                self.poke()
            else:
                self.go_to_sleep()
        elif act == 'stop':
            self.music_stop = bool(self.music)
            self.drop_panels()
            self.poke()
            if self.mode == 'idle':
                self.idle()
        elif act == 'ask':
            # A touch button doesn't click: it shows at once that it felt it, before the answer is there.
            self.poke('touch')
            if self.mode == 'idle' and not self.speed:
                self.express('thinking', 6)
            self.chest.play('thinking', 6)

    def cannot_ask(self):
        """A button asked for something only the server can do, and the server is out of reach."""
        if self.poke('touch'):
            self.express('confused', 3)
        self.chest.play('wifi', 3)

    def _until_tapped(self, b):
        """For a recording that began with a tap: goes on until the button is tapped again. A second tap
        straight after the first makes it a conversation instead."""
        began = time.ticks_ms()
        lifted = [False]
        gap = (self.cfg.get('buttons') or BUTTONS).get('gap', 350)
        more = self.talks_on(self.button_plan(b))

        def going():
            nonlocal began, more
            if more and not self.talking and b.tapped_again(gap):
                more = False
                began = time.ticks_ms()
                b.swallow()
                self.talking = True
                self.event('press', '%s,double,converse' % b.name)
                return True
            if time.ticks_diff(time.ticks_ms(), began) < 700:
                return True         # (somebody who double-taps out of habit isn't finished yet)
            if not b.down():
                lifted[0] = True
            elif lifted[0]:
                b.swallow()         # this tap was "that's all", not another question
                return False
            return True
        return going

    def _until_any(self):
        """For the turns of a conversation after the first, which no button began: any button ends it."""
        pressed = [self.talk] + [b.down for b in self.buttons]
        # (One that is still down from before isn't "that's all".)
        lifted = [not p() for p in pressed]

        def going():
            for i in range(len(pressed)):
                if not pressed[i]():
                    lifted[i] = True
                elif lifted[i]:
                    for b in self.buttons:
                        b.swallow()
                    return False
            return True
        return going

    def parts(self, cmd):
        """The portal says which pins a presence sensor, a knob and the buttons are on (-1: not
        fitted), or switches a part on or off that its config.py says otherwise about."""
        state = net.load_state()
        parts = dict(state.get('parts') or {})
        for key in ('presence_pin', 'enc_clk', 'enc_dt', 'enc_sw', 'enc_steps', 'enc_reverse', 'btn_left', 'btn_center', 'btn_right', 'btn_high'):
            if key in cmd:
                parts[key] = cmd[key]
        for key in ('audio', 'servos', 'matrix', 'touch'):      # (see inputs.switch)
            if key in cmd:
                parts[key] = [cmd[key], config.BUILT[key]]
        state['parts'] = parts
        # On trial until it has run for a minute with them: main.py forgets them if it can't start.
        state['partsNew'] = True
        net.save_state(state)

    async def update(self, cmd):
        """Fetches the program files from the server and restarts with them: no cable, no Thonny.
        config.py (pins, Wi-Fi) stays as it is. Every file is fetched whole and checked before any
        is replaced, and the old ones are kept until the new version has proved itself (ota.py)."""
        names = cmd.get('files')
        ota.check(names)
        self.face.show_text('UPDATE', '0%')
        self.chest.play('scan')
        await self.stop_music()
        self.drop_panels()
        self._no_pictures()
        self.busy = True
        try:
            # One file at a time, with a breath in between for the reports that say how far it is.
            ota.discard(names)
            for i, name in enumerate(names):
                ota.fetch_one(self.server, name, self.chest.tick)
                self.face.show_text('UPDATE', '%d%%' % ((i + 1) * 100 // len(names)))
                if i % 3 == 2:
                    await self.send_report({'kind': 'progress', 'step': i + 1, 'total': len(names)})
                gc.collect()
                await asyncio.sleep_ms(0)
            ota.swap(names, cmd.get('version'), self.version)
            self._keep('firmware', cmd.get('version') or self.version)
        except Exception:
            # Failed while the files were changing places (a full flash): the ones already changed
            # go back, so it is never left running half of each version.
            try:
                ota.rollback()
            except Exception as e:
                print('update: could not undo:', e)
            ota.discard(names)
            self.busy = False
            self.idle()
            raise
        self.busy = False
        self.face.show_text('UPDATE', 'DONE')

    def _no_pictures(self):
        """An update needs the room more: a picture is fetched again when it is asked for."""
        try:
            import picture
            picture.tidy()
            sys.modules.pop('picture', None)
        except Exception:
            pass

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
            # From here on a read takes what has arrived and comes straight back. Waiting for more
            # is done the way everything else waits (asleep, with the face, the check-ins and a tap
            # to stop it carrying on), not with the whole robot standing still until the radio
            # station's next piece turns up.
            s.setblocking(False)
            amp = self.audio.amp(32)
            buf = bytearray(2048)
            mv = memoryview(buf)
            from audio import scale
            got = 0
            quiet = 0
            while not self.music_stop:
                n = s.readinto(mv[got:])
                if n is None:
                    if got < 2:
                        quiet += 20
                        if quiet > 8000:
                            raise OSError('nothing more arrived')
                        await asyncio.sleep_ms(20)
                        continue
                elif not n:
                    break
                else:
                    quiet = 0
                    got += n
                    if got < len(buf):
                        continue        # (more may be waiting; if not, what there is gets played)
                even = got - got % 2
                scale(buf, even // 2, int(self.audio.volume * 256 // 100))
                amp.write(mv[:even])
                # Half a sample at the end waits for its other half.
                if got % 2:
                    buf[0] = buf[got - 1]
                got = got % 2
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
            self.event('music_end')
            if self.playing and self.playing.own:
                self.drop_panels('playing')
            if self.mode == 'idle':
                self.idle()

    def thinking(self, on):
        if on:
            self.scene = None
            self.chest.hear(None)
            self.mode = 'thinking'
            if self.cfg['face'].get('thinkingStyle', 'neural') == 'neural':
                self.face.neural(True)
            else:
                self.face.set('thinking')
            self.chest.play('thinking')
        else:
            self.idle()

    # --- talking ------------------------------------------------------------------------

    def _play(self, audio, link=None):
        """Downloads and plays a reply's voice (raw 16-bit samples), animating as it goes. `link` is
        an encrypted connection that is already open (the one the question went up on): setting up
        another would cost a second or two of silence."""
        if not (self.audio and audio):
            if link:
                link.close()
            return False
        path = '/api/device/audio/' + audio['id']
        server = self.server
        # Over an encrypted route it says that it plays until the connection closes, so the answer
        # can be sent while it is still being made, whatever sits in between.
        extra = 'X-Stream: 1\r\n' if server.tls else ''
        s = None
        headers = {}
        if link:
            try:
                link.setblocking(True)
                link.settimeout(30)
                link.write(server.head('GET', path, 0, extra))
                # (Patient: while the sound is on its way the face keeps moving, and a connection
                # that has gone quiet is given up on in seconds rather than half a minute.)
                link = net.Patient(link, self._wait_tick, 20, self._cut_in)
                status, length = net.read_head_blocking(link, headers)
                s = link
            except Exception:
                link.close()        # it went stale while the answer was being made: a new one, then
                if getattr(link, 'cut', False):
                    return self._hushed()
        if s is None:
            s = net.Patient(server.open_stream('GET', path, 0, extra), self._wait_tick, 20, self._cut_in)
            try:
                headers = {}
                status, length = net.read_head_blocking(s, headers)
            except Exception:
                s.close()
                if s.cut:
                    return self._hushed()
                raise
        try:
            if status != 200:
                return False
            waits = s
            waits.flow()
            # Sound that already exists arrives in one go: a gap of a few seconds means the rest
            # isn't coming. An answer still being made, sentence by sentence, may pause for longer.
            waits.ms = 25000 if 'content-length' not in headers or headers.get('x-streaming') else 6000
            if 'content-length' not in headers:
                # Until it closes. Over an encrypted connection the end can look like an error
                # (a tunnel that hangs up without saying goodbye): what was said still counts.
                length = 64 * 1024 * 1024
                s = _UntilClosed(s)
            self.busy = True
            self.audio.cut_at = 0
            try:
                whole = self.audio.play_from(s, length, self._talk_tick, self._cut_in)
            except Exception as e:
                if not waits.got:
                    raise
                # The connection broke off in the middle. What came out was said: it doesn't go
                # through the motions of saying it all again without a sound.
                print('playback stopped early:', e)
                return True
            if not whole or waits.cut:
                # Cut short by a person. The server hears of it, and whatever else it had
                # lined up to say in this go is dropped.
                self.interrupted = True
                self.cuts += 1
                self.event('interrupt', str(getattr(self.audio, 'cut_at', 0)))
            elif waits.stalled:
                self.note('Its voice was cut short', 'The sound stopped arriving in the middle of a sentence. The Wi-Fi is probably weak where the robot stands.')
            return True
        finally:
            self.busy = False
            s.close()

    def _talk_tick(self):
        """While its voice plays: the mouth opens as far as the voice is loud, the chest's bars stand
        as tall, and now and then an arm lifts on a word it leans on."""
        level = self.audio.level
        self.face.speak(level)
        talk = self.face.life.talk
        self.chest.voice(talk if talk > 0 else 0)
        m = self.motion
        if m and level >= M.TALK_BEAT_LEVEL and not GENTLE and not m.busy() and self.cfg['motion'].get('talkWithArms', True):
            now = time.ticks_ms()
            since = time.ticks_diff(now, self.beat_at)
            if since > M.TALK_BEAT_GAP_MS or since < 0:     # (below nothing: the last one was days ago)
                self.beat_at = now
                m.play(M.TALK_BEATS[self.face.life.rand(len(M.TALK_BEATS))])
        self.tick()

    def _hushed(self):
        """Told to be quiet before the first word was out: as good as said, and the rest is dropped."""
        self.interrupted = True
        self.cuts += 1
        self.event('interrupt', '0')
        return True

    def _wait_tick(self):
        """While the sound of what it is about to say (or the rest of it) is still on its way."""
        self.audio.level = 0
        self.face.speak(0)
        self.chest.voice(0)
        self.tick()

    def _listen_tick(self):
        """While it records: the mouth and the chest show that it hears something."""
        if self.revert_at and time.ticks_diff(time.ticks_ms(), self.revert_at) > 0:
            self.revert_at = None       # (the input loop, which does this otherwise, has no turn now)
            if self.face.mode == 'text':
                self.face.set('listening')
        self.face.hear(self.audio.heard)
        self.chest.hear(self.face.life.heard)
        self.tick()

    async def mic_check(self, seconds):
        """Sends what the microphone hears to the portal's Mic & speaker page, while it hears it: for
        setting how loud it is taken. Nobody works out what was said."""
        await self.stop_music()
        self.busy = True
        s = None
        try:
            if self.wake:
                await asyncio.sleep_ms(400)     # the wake word lets go of the microphone when it sees "busy"
            self.face.neural(False)
            seconds = max(2, min(30, int(seconds)))
            s = self.server.open_stream('POST', '/api/device/mic', seconds * 32000, 'Content-Type: application/octet-stream\r\nX-Mic-Shift: %d\r\n' % self.audio.mic_shift)
            self.mode = 'listening'
            self.face.set('listening')
            self.chest.play('listening')
            self.audio.record_to(s, seconds, None, self._listen_tick)
            s.settimeout(10)
            status, _ = net.read_head_blocking(s)
            if status != 200:
                raise net.HttpError(status)
        finally:
            if s:
                s.close()
            self.busy = False
            self.idle()

    async def _mime(self, ms):
        """Nothing to hear (no speaker, or its sound is off): the mouth moves to a made-up voice for
        about as long as the words would take."""
        from life import N
        voice, each = N['pretend'], N['pretendMs']
        start = time.ticks_ms()
        while True:
            at = time.ticks_diff(time.ticks_ms(), start)
            if at >= ms:
                return
            self.face.speak(voice[(at // each) % len(voice)])
            talk = self.face.life.talk
            self.chest.voice(talk if talk > 0 else 0)
            await asyncio.sleep_ms(40)

    def _cut_in(self):
        """While it speaks: any button, a touch on the head or a push on the knob stops it."""
        if self.talk():
            return True         # (and the input loop then starts listening: "wait, I meant...")
        for b in self.buttons:
            if b.pressed():
                if self.button_plan(b).get('tap') not in ('talk', 'converse'):
                    b.swallow()     # this press was "be quiet" (the one that talks goes on to listen)
                return True
        if self.knob and self.knob.sw and self.knob.sw.value() == 0:
            self.knob._down_at = -1     # this push was "be quiet", not "mute"
            return True
        if self.touch and self.touch._pressed():
            self.touch.down_at = -1     # and this touch isn't a pat
            return True
        return False

    async def say(self, text, audio=None, expression=None, chest_after=None, gesture=None, link=None, eyes=None, show=None, card=None):
        """Says something, looking the part. `show` is a chest drawing to wear while it speaks (a
        scene of a story) in place of the usual talking lights.
        `card` is what it says in big letters (its version, its address): on the face while it speaks and
        for some seconds after, in place of the eyes."""
        await self.stop_music()     # one thing at a time on the speaker
        self.mode = 'speaking'
        self.scene = None
        self.face.neural(False)
        self.face.set(expression or 'happy')
        if card:
            self.face.show_card(card)
        self.chest.hear(None)
        self.chest.play(show or 'speaking')
        self.chest.voice(0)
        self.face.speak(0)
        if gesture and gesture != 'none' and self.motion and self.cfg['motion'].get('gestureWithMood', True):
            # (It plays while the words come out: the arms are moved along with the face.)
            self.motion.gesture(gesture)
            self.beat_at = time.ticks_ms()
        if eyes:
            self.face.move(eyes)        # a nod with "yes", a shake with "no"
        played = False
        try:
            played = self._play(audio, link)
        except Exception as e:
            print('playback failed:', e)
        if not played:
            # No speaker (or no voice): show it for about as long as it takes to say.
            await self._mime(min(8000, 400 + 60 * len(text or '')))
        self.idle(not card)
        if chest_after and chest_after not in ('speaking', 'off'):
            self.chest.play(chest_after, 6)
        if card:
            self.revert_at = time.ticks_add(time.ticks_ms(), int(card.get('seconds', 5) * 1000))
            if self.hold_until:
                self.hold_until = self.revert_at        # it was resting: not back to the clock before it could be read
        elif expression and expression != self.cfg['face'].get('idleExpression', 'neutral'):
            self.express(expression, 4)

    async def converse(self, keep_going=None, talk=False):
        """Listens, sends the recording to the server, and says the answer. In a conversation (`talk`,
        or a second tap on the way) it goes on listening after each answer, until nobody says
        anything, a button is pressed or the server says that was a goodbye. After a question of its
        own it listens once more."""
        if self.busy or self.asking:
            return
        self.talking = talk
        how = 'talk' if talk else 'tap'
        try:
            while how:
                how = await self._exchange(how, keep_going)
                keep_going = self._until_any()
        finally:
            self.talking = False
            self.hurry = True       # whatever the server lined up to come after this needn't wait

    async def _exchange(self, how, keep_going):
        """One question and its answer. Returns how it should listen on: 'more' (the conversation goes
        on), 'answer' (it asked something) or None."""
        await self.stop_music()
        self.poke('voice')
        self.face.neural(False)
        on = how in ('more', 'answer')
        if not self.server.tls:
            self.look_listening(on)
        # The longest it listens. Normally it stops long before: the server hears the recording
        # while it arrives and answers (first with an interim "102") once the speaker has finished,
        # and the recording ends at the first sign of an answer. X-Early-Stop: 2 says so: the body
        # comes in pieces and ends when it ends, and the answer need not wait for all of it.
        seconds = self.cfg['voice'].get('listenSeconds') or self.cfg['voice'].get('recordSeconds', 5)
        headers = 'Content-Type: application/octet-stream\r\nX-Sample-Rate: 16000\r\nX-Play-Rate: 16000\r\nX-Early-Stop: 2\r\nX-Tones: %d\r\nX-Asked: %s\r\n' % (self.has_tone('nothing'), how)
        # Cut short a moment ago to say this: the server hears of it with the recording, not from a
        # check-in that could arrive while it is already working on the new answer.
        cut = [e for e in self.events if e['type'] == 'interrupt']
        if cut:
            self.events = [e for e in self.events if e['type'] != 'interrupt']
            headers += 'X-Cut: %s\r\n' % (cut[-1].get('detail') or '0')
        s = None
        kept = None
        self.asking = True
        try:
            # Over an encrypted route the connection takes a second or two to set up, and it only
            # looks like it is listening once it really is: what is said before would be lost.
            s = self.server.open_stream('POST', '/api/device/converse', None, headers, True)
            if self.server.tls:
                self.look_listening(on)
            self.busy = True
            self.tone('start')      # (before the microphone opens: it doesn't hear itself)
            begun = net.answering(s)
            self.audio.record_to(s, seconds, keep_going, self._listen_tick, begun, True)
            self.busy = False
            self.thinking(True)
            # Waiting for Whisper + the AI + Piper takes a few seconds: keep animating meanwhile.
            s.setblocking(False)
            reader = asyncio.StreamReader(getattr(s, 'io', s))
            if begun and begun.got:
                reader = net.Ahead(reader, begun.got)
            got = {}
            # (In a demo it gives up sooner: a room full of people watching it think for a minute and a half is worse.)
            status, length = await asyncio.wait_for(net.read_head(reader, got, lambda: self.tone('heard')), 40 if self.in_demo() else 90)
            raw = await asyncio.wait_for(net.read_body(reader, length), 30)
            if status != 200:
                raise net.HttpError(status, raw.decode())
            import json
            answer = json.loads(raw)
            if self.server.tls and length and got.get('connection', '').lower() == 'keep-alive':
                kept, s = s, None       # the answer's voice comes down the same connection
        except Exception as e:
            print('conversation failed:', e)
            self.note('A conversation failed', str(e))
            self.busy = False
            self.idle()
            if self.in_demo():
                # The hotspot let it down in front of people: a puzzled look, not an alarm.
                self.express('confused', 3)
                self.chest.play('thinking', 3)
            else:
                self.express('sad', 3)
                self.chest.play('warning', 3)
            return
        finally:
            self.asking = False
            if s:
                s.close()
        again = answer.get('again')
        if again == 'talk':
            self.talking = True     # ("let's talk")
        on = self.talking and answer.get('open')
        if not answer.get('heard') and not answer.get('say'):
            # Nobody said anything: that was it, without a word.
            if kept:
                kept.close()
            self.idle(not self.reading())
            self.tone('nothing')
            return None
        cuts = self.cuts
        await self.say(answer.get('say', ''), answer.get('audio'), answer.get('expression'), answer.get('chest'), answer.get('gesture'), kept, answer.get('eyes'), None, answer.get('card'))
        if self.cuts != cuts:
            # Somebody cut in. With a button that talks they are about to be listened to (press).
            self.talk_cut = time.ticks_ms() if self.talking else None
            return None
        if on:
            return 'more'
        self.talking = False
        if again == 'answer':
            return 'answer'
        self.after(answer.get('after'))
        return None

    def after(self, what):
        """Something to do once a reply is said: go to sleep, or show the clock for a bit."""
        if what == 'sleep':
            self.go_to_sleep()
        elif what == 'clock':
            self.show_clock(10)
        elif what == 'weather':
            self.show_clock(12, 'weather')

    async def main(self):
        played = False
        if GENTLE:
            # It lost power several times right after starting: skip what pulls the most current
            # at that moment (the chime, the arms), so it at least gets on the Wi-Fi to say so.
            self.note('It keeps losing power just after starting', 'It started without its chime and without moving its arms. Check the power supply and cable: the arms and the speaker need a steady 5 V.')
        else:
            # The radio starts joining the Wi-Fi now and gets on with it by itself while the show plays.
            net.join_early(config.WIFI_SSID, config.WIFI_PASSWORD, config.ROBOT_NAME)
            import startup
            played = startup.play(self, self.cfg.get('startup'))
            for m in ('startup', 'startup_data'):   # only needed once: give their memory back
                sys.modules.pop(m, None)
        gc.collect()
        for text in ota.take_notes():
            what, _, detail = text.partition('|')
            self.note(what, detail)
        for part, why in self.trouble:
            self.note('Its %s did not start' % part, why)
        self.connect(quiet=not played)
        await self.pair()
        self.idle()
        if self.motion and not GENTLE:
            self.motion.settle()
        asyncio.create_task(self.keep_running('face and chest animation', self.animate))
        if self.motion:
            asyncio.create_task(self.keep_running('arms', self.move_arms))
        asyncio.create_task(_settled())
        asyncio.create_task(self.keep_running('buttons and sensors', self.watch_inputs))
        if self.wake:
            asyncio.create_task(self.keep_running('wake word listening', self.wake.run))
        await self.heartbeat()


class _UntilClosed:
    """Reads a download that ends when the connection does, taking an abrupt end as the end."""

    def __init__(self, s):
        self.s = s
        self.close = s.close

    def readinto(self, buf):
        try:
            return self.s.readinto(buf)
        except OSError:
            return 0


def run():
    """Starts the robot. Errors go up to main.py, which logs them and decides whether to restart."""
    # Tidy memory up a little at a time rather than in one long pause when it has all run out:
    # shorter hiccups in the animation, and less chance of memory ending up in unusable crumbs.
    gc.collect()
    gc.threshold(gc.mem_free() // 4 + gc.mem_alloc())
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
    await asyncio.sleep(SETTLE_S)
    try:
        import os
        os.remove('boot_fails')
    except OSError:
        pass
    # Pins added from the portal have run for a minute: they stay.
    state = net.load_state()
    if state.pop('partsNew', None):
        net.save_state(state)
