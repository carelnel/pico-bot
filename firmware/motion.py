# Two hobby servos (SG90 / MG90S): left arm and right arm. The head doesn't move. Gestures run as
# background tasks, so the face keeps animating while the robot moves.
try:
    import asyncio
except ImportError:
    import uasyncio as asyncio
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
        self.task = None

    def configure(self, cfg):
        self.cfg = cfg

    async def _glide(self, left=None, right=None, ms=300):
        steps = max(1, ms // 20)
        start = (self.left.angle, self.right.angle)
        goal = (left if left is not None else start[0], (180 - right) if right is not None else start[1])
        for i in range(1, steps + 1):
            t = i / steps
            t = t * t * (3 - 2 * t)  # ease in and out
            self.left.move(start[0] + (goal[0] - start[0]) * t)
            self.right.move(start[1] + (goal[1] - start[1]) * t)
            await asyncio.sleep_ms(20)

    def set(self, left=None, right=None):
        self._run(self._glide(left, right, 400))

    def gesture(self, name):
        g = getattr(self, '_g_' + name, None)
        if g:
            self._run(g())

    def _run(self, coro):
        if self.task:
            self.task.cancel()
        self.task = asyncio.create_task(self._then_rest(coro))

    async def _then_rest(self, coro):
        await coro
        # Let go once a move is done: hobby servos hum, jitter and draw current while they hold.
        await asyncio.sleep_ms(250)
        for s in (self.left, self.right):
            s.off()

    def settle(self):
        """At start: each arm goes to rest by itself, one after the other."""
        self._run(self._settle())

    async def _settle(self):
        rest = self.cfg.get('armRest', 20)
        self.left.move(rest)
        await asyncio.sleep_ms(450)
        self.left.off()
        self.right.move(180 - rest)
        await asyncio.sleep_ms(450)

    async def _g_center(self):
        c = self.cfg
        await self._glide(c.get('armRest', 20), c.get('armRest', 20), 500)

    async def _g_flap(self):
        rest, up = self.cfg.get('armRest', 20), self.cfg.get('armUp', 110)
        for _ in range(3):
            await self._glide(left=up * 0.7, right=up * 0.7, ms=160)
            await self._glide(left=rest, right=rest, ms=160)

    async def _g_wave(self):
        rest, up = self.cfg.get('armRest', 20), self.cfg.get('armUp', 110)
        await self._glide(right=up + 30, ms=300)
        for _ in range(3):
            await self._glide(right=up - 10, ms=180)
            await self._glide(right=up + 30, ms=180)
        await self._glide(right=rest, ms=400)

    async def _g_droop(self):
        await self._glide(left=0, right=0, ms=900)

    async def _g_cheer(self):
        up = self.cfg.get('armUp', 110)
        await self._glide(left=up + 40, right=up + 40, ms=250)
        for _ in range(3):
            await self._glide(left=up + 10, right=up + 10, ms=150)
            await self._glide(left=up + 40, right=up + 40, ms=150)
        await self._g_center()

    async def _g_dance(self):
        rest, up = self.cfg.get('armRest', 20), self.cfg.get('armUp', 110)
        for _ in range(3):
            await self._glide(left=up, right=rest, ms=250)
            await self._glide(left=rest, right=up, ms=250)
        await self._g_center()
