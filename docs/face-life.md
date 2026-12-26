# How the face, chest and arms move

The robot has a round screen for eyes, an 8 x 8 grid of lights on its chest and two arms. This page
says how they are made to look alive, what that costs the board, and what has and has not been
checked on a real one.

## What it does

- **One face melts into the next.** Eyes of the same kind (open, half-shut, angry, sad) glide from one
  to the other in about a quarter of a second. Eyes of a different kind (an arch, a heart, a star)
  squeeze shut and open as the new kind, with a small bounce.
- **Blinks and glances.** Blinks close fast and open slower, now and then come in twos, and often
  come with a glance. Happy or excited eyes blink less, sleepy ones more. The eyes drift a little as
  if breathing and lean the way they look.
- **Nods without a neck.** There is no head servo, so a "yes" is a nod of the eyes and a "no" a
  shake. The server adds these to answers that begin with a plain yes or no.
- **Speech you can see.** While it talks, the mouth opens as far as the voice is loud at that
  moment, the chest's bars stand as tall, and an arm lifts a little on a word it leans on. While it
  listens, the mouth and chest show that it hears you.
- **Reactions.** Fourteen small scenes (hello, pat, startled, hooray, shrug, yawn ...) in which the
  face, chest and arms do one thing together. The robot plays them by itself, so the timing between
  the parts does not depend on the Wi-Fi.
- **Seasonal looks.** Snow and a string of lights at Christmas, confetti at New Year, hearts for
  Valentine's Day, bats at Halloween, balloons on birthdays. On by the calendar; **Face & chest →
  Coming alive** turns them off or pins one.

Everything can be tried in the portal under **Face & chest → Coming alive**.

## One set of numbers, written twice

The portal's picture of the robot and the robot itself must move the same way. So the mover is
whole-number arithmetic only, written once for the browser (`shared/life.ts`) and once for the robot
(`firmware/life.py`), and `tests/face-life.test.ts` runs both through the same 12,000 steps of a
robot's life and requires the same numbers out of each: where each eye is, how big, how far open.
The same goes for the seasonal bits (`shared/seasons.ts` and `firmware/decor.py`) and the arms
(`shared/moves.ts` and `firmware/motion.py`). Sizes, timings and the lists of reactions live in
`shared/` and reach the robot as generated files (`face_data.py`, `moves_data.py`,
`season_data.py`).

The sliders for the eyes' size, spacing and roundness are sums on top of a theme, done the same way
in `RobotFace.vue` and `firmware/face.py`. Clock faces, also one of your own, and the song that is
playing are lists of plain shapes (`shared/clock.ts` and `firmware/clock.py`, `shared/playing.ts` and
`firmware/playing.py`), and so are the stopwatch and timers (`shared/ticker.ts` and
`firmware/ticker.py`) and the drawings with its answers (`shared/sketch.ts` and
`firmware/sketch.py`); `tests/clock-parity.test.ts`, `tests/playing.test.ts`, `tests/ticker.test.ts`
and `tests/sketch.test.ts` compare the lists.
A picture needs no sums at all: the browser turns it into the screen's own 240 x 240 dots, and the
server, the robot (`firmware/picture.py`) and the portal pass on those same bytes.

Everything is timed in milliseconds, not frames. A board that manages 12 frames a second plays a
blink in the same time as one that manages 25, in bigger steps.

## What it costs the board

The screen is the expensive part: every pixel that changes is two bytes down a wire. So the face is
four patches (two eyes, the mouth, one corner) and a patch is only sent when one of its numbers
changed. The chest only gets the rows that changed.

`tests/face-cost.test.ts` runs the real firmware on a PC (MicroPython's unix port) at 25 ticks a
second and counts what a board would have to do. For the Classic face, with the screen at its usual
40 MHz (5,000 bytes take one millisecond on the wire):

| Scene | Bytes to the screen per tick | Wire time per tick | Busiest tick | Ticks with nothing to send | Memory used up per tick |
| --- | --- | --- | --- | --- | --- |
| Resting | 7,366 | 1.5 ms | 36,288 bytes, 7.3 ms | 77% | 356 bytes |
| Talking | 10,200 | 2.0 ms | 44,352 bytes, 8.9 ms | 39% | 768 bytes |
| A new face every 0.8 s | 16,161 | 3.2 ms | 48,912 bytes, 9.8 ms | 53% | 1,381 bytes |
| Nodding and shaking | 20,200 | 4.0 ms | 36,288 bytes, 7.3 ms | 43% | 922 bytes |
| Resting in the snow (Christmas) | 23,455 | 4.7 ms | 50,682 bytes, 10.1 ms | 3% | 4,764 bytes |
| Resting in confetti (New Year) | 36,070 | 7.2 ms | 51,348 bytes, 10.3 ms | 0% | 7,177 bytes |
| Resting among hearts | 22,157 | 4.4 ms | 51,612 bytes, 10.3 ms | 10% | 2,377 bytes |
| Resting among bats | 13,138 | 2.6 ms | 48,492 bytes, 9.7 ms | 6% | 2,975 bytes |
| Resting among balloons | 32,646 | 6.5 ms | 53,176 bytes, 10.6 ms | 0% | 5,794 bytes |
| Talking among balloons | 37,934 | 7.6 ms | 52,920 bytes, 10.6 ms | 0% | 6,366 bytes |

The face holds on to about 32 KB of memory, and about 51 KB while it wears a seasonal look.
The other four face themes send within a tenth of these bytes; the memory they use up per tick is up to a third more.

A tick is 40 ms, so even the busiest tick keeps the wire busy for about a quarter of it. The test
fails if a change pushes these figures past a fence set a little above them.

## What only a real board can tell

The bench counts bytes and memory exactly. It cannot know how long the board's own processor takes
over the Python between the bytes, and it has no ears. None of the following has been checked on a
real FireBeetle 2 ESP32-S3 yet:

1. **The frame rate.** Run `import checkup` and then `checkup.pace()` in Thonny's Shell (press Stop
   first). It plays four scenes as fast as the board can and prints, for each, the milliseconds a
   frame took on average and at worst, and the memory a frame used. Under 40 ms is as smooth as it
   gets. The portal's **Self-test** reports the same three figures for resting, talking and
   changing face on the Diagnostics page ("screen shown, 6/9/14 ms a frame (worst 31)").
2. **Pauses for tidying memory.** MicroPython stops now and then to clear used memory. With 8 MB of
   extra RAM a pause may be long enough to see as a hitch, most likely with a seasonal look on. The
   "worst" figure from `checkup.pace()` shows it.
3. **Whether the mouth is in step with the voice.** The speaker plays a moment after the robot hands
   it the sound. The mouth waits 250 ms for it, which is a reasoned guess; **Mouth timing** under
   Coming alive moves it either way.
4. **How loud a real voice measures.** The mouth's four openings are set for Piper's usual loudness.
   If the mouth hardly opens, or is always wide open, the steps in `shared/life.ts` (`talkSteps`)
   need shifting.
5. **Arms while it talks.** The lifts are small and slow on purpose, because servos and the speaker
   share the 5 V supply. If the voice crackles or the robot restarts when an arm moves, turn off
   **Its arms move while it talks**.
6. **How the seasonal bits look on the real 32 mm screen.** They are 6 to 10 pixels across; they may
   want to be bigger, or fewer.
7. **The chest at speed.** The speaking bars change up to nine times a second; the MAX7219 should
   not mind, but it has only been counted, not seen.

If the board turns out slow, the cheap fixes in order are: turn seasonal looks off, lower the
blink and glance settings, and (in `config.py`) keep `LCD_BAUD` at 40 MHz.
