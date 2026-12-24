# Two hobby servos (SG90 / MG90S): left arm and right arm. The head doesn't move.
#
# A gesture is a list of moves, and tick() carries the arms a little further along it every time it
# is called. The robot calls tick() with every animation step, and also from inside the long jobs
# that don't look up (playing its voice, recording), so its arms move while it talks.
import time
from machine import PWM, Pin


class Servo:
    def __init__(self, pin, angle=90):
        # No pulses yet: a servo that gets its first pulse jumps there at full speed, and two of
        # them doing that at power-on, with the Wi-Fi starting up too, can dip the supply enough
        # to restart the board. The first gesture moves them, one at a time (Motion.settle).
        self.pwm = PWM(Pin(pin))
        self.pwm.freq(50)
        self.pwm.duty_ns(0)
        self.angle = angle

    def move(self, angle):
        self.angle = max(0, min(180, angle))
        # 0.5 ms (0 degrees) to 2.5 ms (180 degrees) pulses.
        self.pwm.duty_ns(int(500_000 + self.angle * 2_000_000 / 180))

    def off(self):
        self.pwm.duty_ns(0)


class Motion:
    def __init__(self, pins, cfg):
        self.cfg = cfg
        self.left = Servo(pins['servo_left'], cfg.get('armRest', 20))
        # The right arm is mounted mirrored, so its angles run the other way.
        self.right = Servo(pins['servo_right'], 180 - cfg.get('armRest', 20))
        # What is left to do, first thing first:
        #   ('glide', left, right, ms)   both arms to these angles (None: stays where it is)
        #   ('jump', servo, angle, ms)   one arm straight there, then wait
        #   ('off', servo, 0, ms)        let one arm go, then wait
        self.moves = []
        self.began = None       # when the first move in the list started (None: not yet)
        self.start = (0, 0)     # where the arms were at that moment
        self.off_at = None      # when to let go of both arms, once everything is done

    def configure(self, cfg):
        self.cfg = cfg

    def busy(self):
        return bool(self.moves)

    def tick(self):
        """Carries the arms a step further. Cheap when there is nothing to do."""
        now = time.ticks_ms()
        if not self.moves:
            if self.off_at is not None and time.ticks_diff(now, self.off_at) >= 0:
                # Let go once a move is done: hobby servos hum, jitter and draw current while they hold.
                self.off_at = None
                self.left.off()
                self.right.off()
            return
        kind, a, b, ms = self.moves[0]
        if self.began is None:
            self.began = now
            self.start = (self.left.angle, self.right.angle)
            if kind == 'jump':
                a.move(b)
            elif kind == 'off':
                a.off()
        t = time.ticks_diff(now, self.began) / ms if ms > 0 else 1
        if t > 1:
            t = 1
        if kind == 'glide':
            goal = (a if a is not None else self.start[0], (180 - b) if b is not None else self.start[1])
            e = t * t * (3 - 2 * t)  # ease in and out
            self.left.move(self.start[0] + (goal[0] - self.start[0]) * e)
            self.right.move(self.start[1] + (goal[1] - self.start[1]) * e)
        if t >= 1:
            self.moves.pop(0)
            self.began = None
            if not self.moves:
                self.off_at = time.ticks_add(now, 250)

    def _run(self, moves):
        # A new gesture takes over from wherever the arms are now.
        self.moves = moves
        self.began = None
        self.off_at = None

    def set(self, left=None, right=None):
        self._run([('glide', left, right, 400)])

    def gesture(self, name):
        g = getattr(self, '_g_' + name, None)
        if g:
            self._run(g())

    def settle(self):
        """At start: each arm goes to rest by itself, one after the other. A servo that gets its
        first pulse jumps there at full speed, so they are never started together."""
        rest = self.cfg.get('armRest', 20)
        self._run([('jump', self.left, rest, 450), ('off', self.left, 0, 0), ('jump', self.right, 180 - rest, 450)])

    def _g_center(self):
        rest = self.cfg.get('armRest', 20)
        return [('glide', rest, rest, 500)]

    def _g_flap(self):
        rest, up = self.cfg.get('armRest', 20), self.cfg.get('armUp', 110)
        return [('glide', up * 0.7, up * 0.7, 160), ('glide', rest, rest, 160)] * 3

    def _g_wave(self):
        rest, up = self.cfg.get('armRest', 20), self.cfg.get('armUp', 110)
        return [('glide', None, up + 30, 300)] + [('glide', None, up - 10, 180), ('glide', None, up + 30, 180)] * 3 + [('glide', None, rest, 400)]

    def _g_droop(self):
        return [('glide', 0, 0, 900)]

    def _g_cheer(self):
        up = self.cfg.get('armUp', 110)
        return [('glide', up + 40, up + 40, 250)] + [('glide', up + 10, up + 10, 150), ('glide', up + 40, up + 40, 150)] * 3 + self._g_center()

    def _g_dance(self):
        rest, up = self.cfg.get('armRest', 20), self.cfg.get('armUp', 110)
        return [('glide', up, rest, 250), ('glide', rest, up, 250)] * 3 + self._g_center()
