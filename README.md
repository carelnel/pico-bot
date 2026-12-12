# Pico-Bot

A little desk robot you build yourself, and the home server that gives it a brain.

The robot has a round screen for a face, an 8x8 LED chest, a speaker and microphone, and
(optionally) a touch-sensitive head and three servos to turn its head and flap its arms.
It runs MicroPython on a **Raspberry Pi Pico W / Pico 2 W** or an **ESP32-S3**. The server runs
in a container on your network: it pairs robots, listens (Whisper), thinks (Claude or OpenAI),
talks back (Piper), and gives you a web portal to play with and configure every robot.

## Install the server (Proxmox LXC, Debian or Ubuntu)

Make a container (Debian 12/13 or Ubuntu 24.04, 2 cores, 2 GB RAM, 8 GB disk is plenty), then
as root inside it:

```bash
curl -fsSL https://github.com/carelnel/pico-bot/releases/latest/download/install.sh -o install.sh
bash install.sh
```

That installs everything: a private Node.js 22, the portal, a Python environment with
faster-whisper and Piper, the default Whisper model and voice, and two systemd services
(`pico-bot` for the portal, `pico-bot-speech` for speech). It asks for a port (default
**8095**) and prints the address to open.

If the repository is ever made private, the installer asks for a GitHub token (fine-grained,
*Contents: Read-only* on this repository) and keeps it root-only for later updates.

Afterwards:

| Command | What it does |
| --- | --- |
| `update` | Install the newest release (backs up first, reverts by itself if it fails) |
| `pico-bot update 0.2.0` | Install a given version |
| `pico-bot rollback` | Back to the version before the last update |
| `pico-bot status` | Versions, address, services |
| `pico-bot logs` / `pico-bot logs speech` | Follow the logs |
| `pico-bot voice en_GB-alba-medium` | Download another Piper voice ahead of time |
| `pico-bot sim "Desk Pal"` | A pretend robot, to try the portal without hardware |
| `pico-bot uninstall` | Remove it (keeps data in `/var/lib/pico-bot`) |

Settings live in `/etc/pico-bot/pico-bot.env` (port, `PUBLIC_URL`, optional API keys).

## Build a robot

Open the portal and go to **Build & flash**. Pick the board, type the Wi-Fi name and password,
tick what is fitted, and download the zip. The page shows the wiring for your board and a
step-by-step Thonny guide. Everything the robot needs is in the zip; there are no libraries to
install beyond MicroPython itself (1.22 or newer).

When the robot starts it shows a 4-digit code on its face. Type it in **Add a robot**.

> A plain Raspberry Pi Pico (no "W") has no Wi-Fi, so it can't reach the server. Use a
> Pico W, Pico 2 W or an ESP32-S3.

### Parts

- Raspberry Pi Pico W / Pico 2 W, or ESP32-S3 (N16R8 recommended)
- GC9A01 1.28" round 240x240 SPI screen
- 8x8 LED matrix: MAX7219 module (one colour) or WS2812 panel (full colour)
- INMP441 I2S microphone, MAX98357A I2S amplifier, small 4 to 8 Ω speaker
- Optional: 3x SG90/MG90S servos (neck, left arm, right arm), TTP223 touch pad or CST816S touch screen
- 5 V 2 A USB supply

## The portal

- **My robots**: every robot with online state, last active, last online, and a page each
  to change its face, chest, make it speak or move, and see its command and conversation history.
- **Face & chest**: eye colour, background, blinking, glancing, the "neural network"
  thinking animation, and the chest's animations, with a live animated preview.
- **Voice**: Whisper model and language, Piper voice and accent, with try-it buttons.
- **Brain (AI)**: Claude or OpenAI, model, which personality, and notes about you. Claude
  requests use server-side fallbacks, so a declined request is retried on a fallback model automatically.
- **Personality**: six characters (Pico, Grumble, Sparky, Reginald, Captain Nova, Moss), each a
  Markdown file in `personalities/` with how it talks, its quirks, and its fixed lines for the voice
  commands. Edit them, reset them, or write your own. `_house-rules.md` holds the speaking rules
  every character follows (short, spoken, no chatbot phrases), and the server tidies every reply
  before it's spoken. Each robot can have its own, or be told "switch to Grumble".
- **Voice commands**: a printable cheat sheet of the built-in commands (time, date, weather,
  timers, volume, sleep, jokes, coin, dice, dance, switching personality…). They're answered
  instantly without the AI, in the current personality's words, with a "try a phrase" box.
- **Wake word**: robots stream their mic to the server (TCP 8097), where openWakeWord listens for
  a ready-made word ("Hey Jarvis", "Alexa", "Hey Mycroft", "Hey Rhasspy") or one you trained, or
  Whisper listens for any phrase you type ("Hey Pico"). No recordings of your voice are needed.
- **Weather & calendar**: Open-Meteo weather (no key needed) and any number of ICS calendar
  feeds, so the robot can answer "what's on today?".
- **System**: versions, service health, and update commands.

Light, dark and five accent colours; works on a phone.

## How it fits together

```
 robot (MicroPython)  ──HTTP──▶  portal (Nuxt + Nitro, node:sqlite)  ──▶  speech (FastAPI: faster-whisper, Piper)
        ▲   UDP 41234 discovery         │                                  
        └───────────────────────────────┘──▶  Claude / OpenAI, Open-Meteo, ICS feeds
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
- TCP port 8097 (only with the wake word on): the robot sends a JSON hello line, then frames of
  `A`/`J` + 2-byte length + 16 kHz PCM or JSON; the server answers with JSON lines (`wake`,
  `thinking`, `reply`, `idle`). Try it without hardware: `node scripts/wake-test.mjs clip.wav`.

## Develop

```bash
pnpm install
pnpm dev                      # portal on :3000
python3 -m venv .venv && .venv/bin/pip install -r speech/requirements.txt
.venv/bin/python speech/server.py   # speech on :8096
pnpm sim http://localhost:3000      # a simulated robot
pnpm lint && pnpm typecheck && pnpm test
```

Releases: bump `version` in `package.json` and merge to the default branch. The release workflow builds the
tarball and publishes it with `install.sh`; `update` on the server picks it up.
