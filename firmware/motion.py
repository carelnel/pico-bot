# Three hobby servos (SG90 / MG90S): neck turn, left arm, right arm. Gestures run as background
# tasks, so the face keeps animating while the robot moves.
try:
    import asyncio
except ImportError:
    import uasyncio as asyncio
from machine import PWM, Pin


class Servo:
    def __init__(self, pin, angle=90):
        self.pwm = PWM(Pin(pin))
        self.pwm.freq(50)
        self.angle = angle
        self.move(angle)

    def move(self, angle):
        self.angle = max(0, min(180, angle))
        # 0.5 ms (0 degrees) to 2.5 ms (180 degrees) pulses.
        self.pwm.duty_ns(int(500_000 + self.angle * 2_000_000 / 180))

    def off(self):
        self.pwm.duty_ns(0)


class Motion:
    def __init__(self, pins, cfg):
        self.cfg = cfg
        self.neck = Servo(pins['servo_neck'], cfg.get('neckCenter', 90))
        self.left = Servo(pins['servo_left'], cfg.get('armRest', 20))
        # The right arm is mounted mirrored, so its angles run the other way.
        self.right = Servo(pins['servo_right'], 180 - cfg.get('armRest', 20))
        self.task = None

    def configure(self, cfg):
        self.cfg = cfg

    async def _glide(self, neck=None, left=None, right=None, ms=300):
        steps = max(1, ms // 20)
        start = (self.neck.angle, self.left.angle, self.right.angle)
        goal = (neck if neck is not None else start[0], left if left is not None else start[1], (180 - right) if right is not None else start[2])
        for i in range(1, steps + 1):
            t = i / steps
            t = t * t * (3 - 2 * t)  # ease in and out
            self.neck.move(start[0] + (goal[0] - start[0]) * t)
            self.left.move(start[1] + (goal[1] - start[1]) * t)
            self.right.move(start[2] + (goal[2] - start[2]) * t)
            await asyncio.sleep_ms(20)

    def set(self, neck=None, left=None, right=None):
        self._run(self._glide(neck, left, right, 400))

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
        for s in (self.neck, self.left, self.right):
            s.off()

    async def _g_center(self):
        c = self.cfg
        await self._glide(c.get('neckCenter', 90), c.get('armRest', 20), c.get('armRest', 20), 500)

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

    async def _g_shake(self):
        c, r = self.cfg.get('neckCenter', 90), self.cfg.get('neckRange', 35) * 0.6
        for _ in range(2):
            await self._glide(neck=c - r, ms=200)
            await self._glide(neck=c + r, ms=200)
        await self._glide(neck=c, ms=200)

    async def _g_look_left(self):
        await self._glide(neck=self.cfg.get('neckCenter', 90) + self.cfg.get('neckRange', 35), ms=500)

    async def _g_look_right(self):
        await self._glide(neck=self.cfg.get('neckCenter', 90) - self.cfg.get('neckRange', 35), ms=500)

    async def _g_droop(self):
        await self._glide(neck=self.cfg.get('neckCenter', 90), left=0, right=0, ms=900)

    async def _g_cheer(self):
        up = self.cfg.get('armUp', 110)
        await self._glide(left=up + 40, right=up + 40, ms=250)
        for _ in range(3):
            await self._glide(left=up + 10, right=up + 10, ms=150)
            await self._glide(left=up + 40, right=up + 40, ms=150)
        await self._g_center()

    async def _g_dance(self):
        c, r = self.cfg.get('neckCenter', 90), self.cfg.get('neckRange', 35) * 0.5
        rest, up = self.cfg.get('armRest', 20), self.cfg.get('armUp', 110)
        for _ in range(3):
            await self._glide(neck=c - r, left=up, right=rest, ms=250)
            await self._glide(neck=c + r, left=rest, right=up, ms=250)
        await self._g_center()
