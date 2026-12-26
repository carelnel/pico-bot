# The firmware bench

The robot's firmware (`firmware/*.py`) is MicroPython, and most of it never touches a pin: it talks
to the server, decides what to show, keeps itself alive. The bench runs those real files under
MicroPython's own **unix port** (the same interpreter, built for a PC), with pretend hardware and a
pretend server, and puts the robot through the things that go wrong on a real desk.

`pnpm test` runs it (`tests/firmware-bench.test.ts`) when it finds a `micropython` to run: the one
in `$MICROPYTHON`, or on the `PATH`. Without one the bench is skipped. To build it (3 minutes):

```sh
git clone --depth 1 -b v1.29.0 https://github.com/micropython/micropython
make -C micropython/mpy-cross && make -C micropython/ports/unix submodules && make -C micropython/ports/unix
export MICROPYTHON=$PWD/micropython/ports/unix/build-standard/micropython
```

## What is in here

| | |
|---|---|
| `stubs/machine.py` | Pins, PWM, the SPI screen (it follows the GC9A01's window and pixel commands into a 240 x 240 picture and complains about drawing outside it), an I2S speaker that plays in real time and **drops what is still in its buffer when switched off**, a microphone that hears a tone, and `machine.reset()` / a chip panic as ways for the run to end. |
| `stubs/network.py` | One Wi-Fi radio with the ESP32's awkward corners: asking for the signal while disconnected raises, `connect()` while it is still trying raises, so does a scan. |
| `fake-server.mjs` | Speaks `/api/device/*` and can go away, hang, answer a few bytes at a time, cut a download short or damage it, or stop in the middle of a sound. It also listens for the wake word connection, and can let that go dead without hanging up. |
| `boot.py` | Starts `main.py` the way a board does, with one scenario running beside the robot. Exit code 42 = the robot called `machine.reset()`, 99 = the chip fell over; the test then "powers it on" again with the reset reason a real chip would report (they differ between ESP32 and Pico). |
| `scenarios/*.py` | The situations: `basics` (an ordinary day), `nets` (Wi-Fi and server trouble), `updates` (Wi-Fi updates going right and wrong), `starts` (crash loops, bad settings, bad pins, weak power), `shows` (demo mode), `away` (off the home network), `wifi` (which network it joins, one picked in the portal, what is around it), `running` (how it runs: getting on the Wi-Fi at power-on, sound that stops arriving, a wake word connection that dies, weeks without a restart, parts not plugged in, what a check-in costs), `together` (every feature at once, in a random order). |
| `bench.ts` | Makes a "board" (a folder with exactly the files Thonny would copy) and runs scenarios on it. |

One scenario by hand, with everything the robot prints:

```sh
pnpm vitest run tests/firmware-bench -t "router going away"
```

## Everything at once

`together:mayhem` sends the robot some fifty things in a random order (reactions, the show, the speed
dial, talking, the clock, sleep, music, seasonal looks, the knob, the sensor, pats, a Wi-Fi that
blinks, a server that hangs), then leaves it alone and checks that it is its usual self: idle,
its own face and chest, nothing still running, nothing left loaded, no more memory in use than
before. The order comes from a seed, so a failure can be played again:

```sh
BENCH_SEEDS=21,22,23,24 pnpm vitest run tests/firmware-bench -t "everything at once"
BENCH_SEEDS=7 BENCH_SECONDS=170 BENCH_LIMIT=420 BENCH_SHOW=1 pnpm vitest run tests/firmware-bench -t "everything at once"
```

## What it cannot tell you

It is the real interpreter and the real firmware, but not the real chip. Not covered: timing and
frame rate on an ESP32-S3, how much memory really fragments there, real I2S sound (the microphone
and the amplifier), servo current and brownouts, the radio itself, flash wear, and the screen's
colours. For those there is the check-up on the robot: `import checkup; checkup.run()` in Thonny.
