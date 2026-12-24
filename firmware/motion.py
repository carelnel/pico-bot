# Two hobby servos (SG90 / MG90S): left arm and right arm. The head doesn't move.
# What the arms do for each gesture comes from moves_data.py, which the portal writes from the same
# list its picture of the robot plays. A gesture is not a job of its own that sleeps between steps:
# tick() works out where the arms should be at this moment, and the robot calls it along with the
# face and the chest. So the arms keep moving while it talks (when nothing else gets a turn), and
# stay in step with the face.
import time

from machine import PWM, Pin

import moves_data as M


def arms_at(steps, ms, l, r):
    """Where the arms are `ms` into a list of (left, right, ms) steps, starting from l, r:
    (left, right), or None once it is over. The same sums as armsAt() in shared/moves.ts."""
    t = ms
    for sl, sr, dur in steps:
        tl = l if sl is None else sl
        tr = r if sr is None else sr
        if t < dur:
            # Ease in and out, in 256ths.
            x = (t * 256) // dur
            s = (x * x * (768 - 2 * x)) >> 16
            return l + (((tl - l) * s) >> 8), r + (((tr - r) * s) >> 8)
        t -= dur
        l = tl
        r = tr
    return None


class Servo:
    def __init__(self, pin, angle=90):
        # No pulses yet: a servo that gets its first pulse jumps there at full speed, and two of
        # them doing that at power-on, with the Wi-Fi starting up too, can dip the supply enough
        # to restart the board. The first gesture moves them, one at a time (Motion.settle).
        self.pwm = PWM(Pin(pin))
        self.pwm.freq(50)
        self.pwm.duty_ns(0)
        self.angle = angle
        self.on = False

    def move(self, angle):
        angle = max(0, min(180, angle))
        if self.on and angle == self.angle:
            return
        self.angle = angle
        self.on = True
        # 0.5 ms (0 degrees) to 2.5 ms (180 degrees) pulses.
        self.pwm.duty_ns(int(500_000 + angle * 2_000_000 / 180))

    def off(self):
        self.on = False
        self.pwm.duty_ns(0)


class Motion:
    def __init__(self, pins, cfg):
        self.cfg = cfg
        self.left = Servo(pins['servo_left'], cfg.get('armRest', 20))
        # The right arm is mounted mirrored, so its angles run the other way.
        self.right = Servo(pins['servo_right'], 180 - cfg.get('armRest', 20))
        # Where the arms are, as a percentage of the way from rest (0) to up (100).
        self.l = 0
        self.r = 0
        self.steps = None           # the move being played
        self.began = 0
        self.l0 = self.r0 = 0
        self.rest_at = None         # when to let go of the servos after a move
        self.settling = None        # at start: when the arms began going to rest, one after the other

    def configure(self, cfg):
        self.cfg = cfg

    def busy(self):
        return self.steps is not None or self.settling is not None

    def gesture(self, name):
        steps = M.ARM_MOVES.get(name)
        if steps:
            self.play(steps)

    def play(self, steps):
        """Starts a list of (left, right, ms) steps from wherever the arms are now."""
        self.steps = steps
        self.began = time.ticks_ms()
        self.l0, self.r0 = self.l, self.r
        self.rest_at = None
        self.settling = None

    def set(self, left=None, right=None):
        """The portal's sliders: an angle in degrees for either arm."""
        rest, up = self.cfg.get('armRest', 20), self.cfg.get('armUp', 110)
        span = (up - rest) or 1
        self.play(((None if left is None else int((left - rest) * 100 / span), None if right is None else int((right - rest) * 100 / span), 400),))

    def settle(self):
        """At start: each arm goes to rest by itself, one after the other."""
        self.steps = None
        self.settling = time.ticks_ms()

    def _angles(self, l, r):
        rest, up = self.cfg.get('armRest', 20), self.cfg.get('armUp', 110)
        self.l, self.r = l, r
        self.left.move(rest + (up - rest) * l // 100)
        self.right.move(180 - (rest + (up - rest) * r // 100))

    def tick(self, now=None):
        """Puts the arms where they should be right now. Cheap when nothing is moving."""
        if now is None:
            now = time.ticks_ms()
        if self.steps is not None:
            at = arms_at(self.steps, time.ticks_diff(now, self.began), self.l0, self.r0)
            if at is None:
                # Over: on the last step's mark, then let go a moment later.
                l, r = self.l0, self.r0
                for sl, sr, _ in self.steps:
                    l = l if sl is None else sl
                    r = r if sr is None else sr
                self.steps = None
                self.rest_at = time.ticks_add(now, 250)
                self._angles(l, r)
            else:
                self._angles(at[0], at[1])
        elif self.settling is not None:
            rest = self.cfg.get('armRest', 20)
            dt = time.ticks_diff(now, self.settling)
            if dt < 450:
                self.left.move(rest)
            elif dt < 900:
                self.left.off()
                self.right.move(180 - rest)
            else:
                self.settling = None
                self.right.off()
                self.l = self.r = 0
        elif self.rest_at is not None and time.ticks_diff(now, self.rest_at) >= 0:
            # Let go once a move is done: hobby servos hum, jitter and draw current while they hold.
            self.rest_at = None
            self.left.off()
            self.right.off()
