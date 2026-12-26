# How it works, and running it yourself

For people who want to read or change the code. To use Pico-Bot you need none of this.

## How it fits together

```
 robot (MicroPython)  ──HTTP──▶  portal (Nuxt + Nitro, node:sqlite)  ──▶  speech (FastAPI: faster-whisper, Piper)
        ▲   UDP 41234 discovery         │                                  
        └───────────────────────────────┘──▶  Claude / OpenAI / Ollama, Open-Meteo, ICS feeds
```

Robot protocol (all JSON over HTTP, robot-initiated, so no ports open on the robot):

- `POST /api/device/announce`: the robot says hello with its id and a secret it made up;
  until paired the answer carries the 4-digit code to show.
- `POST /api/device/heartbeat` every 2 s (headers `X-Robot-Id`, `Authorization: Bearer <secret>`):
  state and finished commands in, queued commands and new config out.
- `POST /api/device/converse`: raw 16-bit PCM from the mic in; what it heard, the reply,
  expression, chest animation, gesture, and a link to the reply audio out.
- `GET /api/device/audio/:id`: the reply as raw PCM at the robot's sample rate.
- UDP broadcast on port 41234: a robot that can't reach its saved server asks the network
  and the server answers with its address.
- The virtual robot (`app/lib/virtual/engine.ts`, the **Virtual robot** page): a paired robot whose
  body is a browser tab. The engine follows `firmware/picobot.py` function by function and uses
  the same `/api/device/*` routes with the robot's id and secret, which the server keeps for it
  (`server/utils/virtual.ts`) and hands to the page through `POST /api/virtual`. Three things exist
  only for it: `X-Typed` on `/api/device/converse` (a typed sentence instead of a recording),
  `POST /api/device/wake/feed` (the wake word's frames in small posts instead of a TCP stream) and
  `X-Virtual-Session` (one page at a time is the robot). Everything that counts or watches robots
  skips it: ask `isVirtual(id)` or look at `virtual` on a robot's summary when adding such a thing.
  `tests/api/virtual.test.ts` runs the engine in Node against the built server.
- `POST /api/device/mic`: a few seconds of raw PCM for the **Mic & speaker** page, after the command
  `mic_check` (robots that have `micCheck` among their capabilities). Kept in memory for ten
  minutes, never transcribed (`server/utils/mic.ts`, `shared/miclevel.ts`).
- The USB cable (`app/lib/cable/`, `useCable()`): the browser's Web Serial, so Chrome and Edge on a
  secure page only. `line.ts` is the port, `board.ts` speaks MicroPython's raw REPL (files arrive
  as `name.usb`, are checked against their SHA-256 and renamed together), `flash.ts` wraps Espressif's
  esptool-js, `setup.ts` puts the steps in order. The ESP32-S3 is two devices: the chip's own port
  (303A:1001) until MicroPython runs and MicroPython's (303A:4001) afterwards, so a person may have
  to pick it twice. `server/utils/micropython.ts` fetches the one MicroPython build the robot was
  made for from micropython.org and keeps it in the data folder (`MICROPYTHON_URL` for a mirror).
  `shared/cable.ts` explains the lines the firmware prints: change a `print` in
  `firmware/picobot.py` or `main.py` that it reads, and change the rule there too.
  `tests/cable/` runs all of it against a real MicroPython in a terminal and a pretend chip.
- Spotify on the robot's own speaker (`server/utils/soloist.ts`): runs Spotify Soloist and a private
  PulseAudio whose only sound card is a pipe, both only while it is switched on.
  `GET /api/device/music/spotify` reads that pipe at the speed it is played and turns it into 16 kHz
  mono. While the robot isn't listening nobody empties the pipe and Soloist waits, so no song
  loses its first notes. Who starts, pauses and resumes what is in `server/utils/music.ts`
  (`speakerChanged`, `carryOn`, `endSpeaker`). `tests/api/spotify.test.ts` runs all of it with a real
  PulseAudio and a stand-in for Soloist (`tests/spotify/`), served through `PICO_BOT_SOLOIST_URL`.
- TCP port 8099, the portal's secure address (`server/utils/secure.ts`): the whole portal over
  https with the door's certificate, off until switched on from the Virtual robot page, because
  browsers only allow the microphone and the USB cable on a secure page.
- TCP port 8098, the robots' door (`server/utils/door.ts`): HTTPS with a certificate the server
  makes for itself, the `/api/device/*` routes only and only for paired robots. A robot uses it
  when it is away (through a tunnel) or when encryption at home is on. The wake word connection
  goes through it as `GET /api/device/wake` with `Upgrade: picobot-wake`, then carries on exactly
  as on port 8097. `POST /api/device/hello` (plain port) lets a robot check that a server is its
  own before sending its secret. `node scripts/away-check.mjs` runs all of it with the real
  firmware and a stand-in for Tailscale Funnel (needs Go and openssl).
- TCP port 8097 (only with the wake word on): the robot sends a JSON hello line, then frames of
  `A`/`J` + 2-byte length + 16 kHz PCM or JSON; the server answers with JSON lines (`wake`,
  `thinking`, `reply`, `idle`). Try it without hardware: `node scripts/wake-test.mjs clip.wav`.

## What is where

| Folder | What |
| --- | --- |
| `app/` | The portal: Nuxt 4 pages and components (Vue 3, Tailwind 4, shadcn-vue style components on reka-ui) |
| `server/` | The portal's API and everything the server does on its own (Nitro; SQLite through `node:sqlite`) |
| `shared/` | Data and logic used by both, and by the generated robot files and docs: boards and pins, faces, clock faces, commands, help |
| `firmware/` | The robot's program (MicroPython). `server/utils/firmware.ts` adds a `config.py` and generated data files and zips it |
| `boardtests/` | Stand-alone MicroPython tests for one part each |
| `speech/` | The speech service (Python, FastAPI): faster-whisper, Piper, openWakeWord, voice effects |
| `personalities/` | The characters, one Markdown file each, and the house rules every character follows |
| `scripts/` | `install.sh` (the installer, and afterwards the `pico-bot` command), `package.sh` (builds a release file), the robot simulator, checks |
| `tests/` | Vitest tests, and the simulated board for the board tests |
| `docs/` | These pages |

Things that surprise people:

- **Components resolve by file name only** (`pathPrefix: false` in `nuxt.config.ts`): a component
  in `app/components/chart/ChartBars.vue` is `<ChartBars>`, so file names must be unique.
- **Files the server hands out** (`firmware/`, `boardtests/`, `personalities/`) are Nitro server
  assets. The built server returns them as bytes where the dev server returns strings: always
  read them through `assetText()` in `server/utils/assetText.ts`.
- **The robot's data files are generated** from `shared/` (faces, clock faces, the power-on show,
  the setup page's QR code), so the portal's preview and the robot draw the same thing. Where
  logic exists twice (`shared/clock.ts` and `firmware/clock.py`), they must stay arithmetically
  identical.
- **A look is only settings.** Putting one on (`server/utils/looks.ts`) saves its values as that
  robot's own. `lookKeys` in `shared/looks.ts` says which settings a look holds: add a new setting
  there when it is something you see, not when it is how a robot is built or behaves.
- **A picture or a song on the face** is a panel (`Face.show_panel()`): it has the screen whenever the
  robot has nothing better to do, so it comes back by itself after an answer or a reaction. Robots
  say they can do it with `capabilities.panels`.
- **Whose settings?** Each robot has its own (`shared/robotSettings.ts` lists which values; the rest
  is shared). On the server use `settingsFor(robotId)`; plain `getSettings()` has only the shared
  part, so reading a face or a volume from it does not compile. In the portal, a page that edits a
  robot's settings is marked `perRobot` in `app/lib/nav.ts` and calls `useSettings({ hold: true })`.
- **Older robots keep working.** The server checks a robot's firmware version before sending it
  a command it may not know (`firmware08()`, `firmware09()` in `server/utils/notify.ts`).
- **On an ESP32-S3, never open the screen's SPI bus without `miso=None`**, and never call
  `machine.reset()` on a general error: the first grabs a memory pin and resets the board, the
  second locks Thonny out.

## Run it on your own computer

You need Node.js 22 (see `.nvmrc`), pnpm, and for speech Python 3.10 or newer with ffmpeg.

```bash
pnpm install
pnpm dev                                  # the portal on http://localhost:3000
pnpm sim http://localhost:3000            # a pretend robot; pair it with the code it prints
```

The portal works without the speech service; talking and listening then say they are
unavailable. To run speech too:

```bash
python3 -m venv .venv && .venv/bin/pip install -r speech/requirements.txt
.venv/bin/python speech/server.py         # on port 8096
```

Data goes to `./.data` unless `DATA_DIR` says otherwise. Delete the folder to start fresh.

The simulator: `pnpm sim <url> --name Pico --quick` rests after seconds instead of minutes;
`--presence --knob` adds those parts, and then typing `leave`, `arrive`, `+`, `-` or `mute` in its
terminal acts them out. Enter alone is a tap on the head. `--firmware 0.5.2` pretends to be an old
robot.

Tests, checks and how to send a change: [CONTRIBUTING](../CONTRIBUTING.md).
