# Pico-Bot

A little desk robot you build yourself, and the home server that gives it a brain.

The robot has a round screen for a face, an 8x8 LED chest, a speaker and microphone, and
(optionally) a touch-sensitive head and two servos to flap its arms.
It runs MicroPython on a **DFRobot FireBeetle 2 ESP32-S3**, a **Raspberry Pi Pico W / Pico 2 W** or
another **ESP32-S3** board. The server runs
in a container on your network: it pairs robots, listens (Whisper), thinks (Claude or OpenAI),
talks back (Piper), and gives you a web portal to play with and configure every robot.

## What it can do

- **Timers, alarms and reminders.** "Remind me in ten minutes to check the oven", "wake me up at
  seven every weekday", "set a pasta timer for ten minutes". Timers have names, count down on the
  chest, and ring again every half minute until you tap its head, talk to it or press Stop.
  Everything is kept on your own server.
- **Your day.** A morning briefing (weather, calendar, reminders), a nudge before each meeting,
  a warning before it rains, and "put lunch with Sam in my calendar on Friday at one": into the
  robot's own calendar (which your calendar app can subscribe to) or a CalDAV calendar.
- **Lists and notes.** "Add milk and eggs to the shopping list", "what's on my to-do list?",
  "remember that the spare key is in the blue pot", "what do you remember?".
- **As loud as you want.** Mute, Soft, Visual only and Do not disturb, by voice ("do not disturb
  for an hour") or with one tap from any page. Muted, its answers scroll across the chest. Night
  mode dims the lights and quietens it between two times. Every kind of alert can be made quieter
  or switched off, and it tells you afterwards what it held back.
- **Focus.** "Start a focus session": 25 minutes of do not disturb with a countdown, then a break.
  Optional reminders to stretch and drink water during working hours.
- **A life of its own.** It fidgets, glances about, peeks out from behind the clock, has moods
  that follow the time of day and the weather, greets you in the morning, likes a pat on the head
  (too many make it dizzy), knows how long it has lived on your desk and celebrates Fridays and
  birthdays. One slider for how lively, one for how chatty, and a switch for each quirk.
- **Its own voice.** Robot effects on top of any Piper voice (pitch, warble, a metallic ring,
  chirps and beeps, eight presets from Cute bot to Glitchy), and you can upload your own Piper
  voices.
- **Conversation.** With a Claude or OpenAI key it chats about anything, in one of six
  characters, and can set reminders and add to your lists while it talks.
- **Fun.** Jokes, facts, compliments, a magic eight ball, rock paper scissors, coin, dice,
  a dance and a song. Ask it to make a face, draw a heart on its chest, count to ten or breathe
  with you for a minute.
- **Feelings.** Call it names and it goes cross until you say sorry; praise leaves it chuffed.
  Its resting face wears its mood, and every one of its faces, chest drawings and arm movements
  turns up somewhere in daily use (the Face & chest page says where).
- **Handy answers.** Quick sums, a stopwatch, how many days until Christmas or your birthday,
  sunrise and sunset, and "how was my day?".
- **Music.** "Play some jazz", "play my road trip playlist", "next song", "what's playing?".
  With Spotify Premium it is a voice remote for your speakers, phone or computer; radio stations
  and your own music files play on the robot's own little speaker. Alarms can wake you with
  music, and it bobs along while something plays.
- **Games and stories.** A quiz that keeps score, riddles, guess the number, and short stories.
- **More handy answers.** Unit conversions, the time in another city, the phase of the moon,
  whether you need an umbrella, how to spell a word, "choose between pizza and pasta", friends'
  birthdays, a water count, and a countdown to a day you pin.
- **Your own commands.** Teach it a phrase: what it answers, the face and drawing that go with
  it, and a web address to call (a smart-home hook, a script).
- **Goes where you go.** It remembers its settings and every Wi-Fi network you give it. Somewhere
  new, it opens a hotspot called `Pico-Bot-Setup` and shows a QR code: join with your phone and
  type the Wi-Fi password there. No keyboard, no cable. Away from its server it still tells the
  time. It updates itself over Wi-Fi.
- **It notices you.** With a presence sensor (Ai-Thinker RD-04) it dozes off when nobody is
  around, wakes with a start when you walk in, says hello after a longer absence, and tells you
  which timers and reminders went off while you were out.
- **A volume knob.** A rotary encoder (KY-040): turn for volume, with a ring and the number on its
  face; push to mute; hold to talk.
- **Other systems.** Home Assistant, a script or a doorbell can make it say or show something
  with one web request (`POST /api/notify`, examples on the Connections page).

A hundred things to say are answered at once without the AI; the portal's **Things to say** page
is the printable list. Robots on firmware 0.5 get nearly all of it without re-flashing; 0.6 adds
the fidgets, words scrolling on the chest and the timer countdown; 0.8 adds settings kept on the
robot, Wi-Fi setup from a phone, updates over Wi-Fi and music on its own speaker.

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

### FireBeetle 2 ESP32-S3

The FireBeetle 2 has its own wiring on Build & flash, drawn as a picture of the board. The screen
goes on the board's GDI display pins (SCK 17, MOSI 15, CS 18, DC 3, RST 38, BL 21), the MAX7219
on A4/A5/D12 and the microphone on D10/D11/MISO, all clear of the camera. The speaker amplifier,
servos and touch use pins the camera connector shares (IO1, 2, 4 to 8), so unplug the camera if
you fit them. Flash the ESP32-S3 **SPIRAM_OCT** build of MicroPython to get its 8 MB of PSRAM.
The BOOT button is the talk button.

### Parts

- DFRobot FireBeetle 2 ESP32-S3 (DFR0975, recommended), Raspberry Pi Pico W / Pico 2 W, or another
  ESP32-S3 (N16R8)
- GC9A01 1.28" round 240x240 SPI screen
- 8x8 LED matrix: MAX7219 module (one colour) or WS2812 panel (full colour)
- INMP441 I2S microphone, MAX98357A I2S amplifier, small 4 to 8 Ω speaker
- Optional: 2x SG90/MG90S servos (left arm, right arm), TTP223 touch pad or CST816S touch screen
- 5 V 2 A USB supply

## The portal

- **My robots**: every robot with online state, last active, last online, and a page each
  to change its face, chest, make it speak or move, and see its command and conversation history.
- **Face & chest**: five face themes (Classic from the design, Soft, Sparkle, Scanner, Pixel), 16 expressions, eye, background and cheek colours, blinking, glancing, the "neural
  network" thinking animation, 40 chest animations (including **Current weather**, the live sky
  and then the temperature), and an editor to draw your own chest
  animations dot by dot (robots get them with their settings, no re-flashing). A live robot
  preview plays every mood, in the body colour you printed it in. **Clock or weather while resting**: after
  a few quiet minutes the eyes make way for one of two weather faces (Weather; Time & weather) or nine clock faces (Classic, Skeleton with
  turning gears, Chronograph, Minimal and Orbit analog; Digital, Flip, Arcade and Peekaboo digital), with 12/24-hour time, seconds, date, time zone,
  a dimmed clock while it dozes, and a choice of what brings the eyes back (touch, talking to it,
  the portal).
- **Remote**: one screen for your phone: type to it, make it say something, run words across
  its chest, change its face. The portal can be added to a phone's home screen.
- **Today**: running timers, reminders and alarms, the next days of your calendar, the shopping
  and to-do lists, what it remembers, and what it told you by itself. A box at the top takes
  anything you would say to it, typed.
- **Sound & alerts**: mute, the four sound modes, volume and both brightness sliders in one
  place (also one tap away from every page), a table of what it tells you about with a Try button
  for each, night mode, how alerts look and sound, and the tune in front of alarms and timers.
- **Quirks & habits**: liveliness and chattiness, a switch for each quirk, the hourly chime,
  break and water reminders, bedtime and your birthday, with buttons to see each one.
- **Voice**: Whisper model and language, Piper voice and accent, with try-it buttons; the robot
  effects with presets and sliders; and your own voices (upload the `.onnx` and `.onnx.json`, or
  paste a link).
- **Brain (AI)**: Claude or OpenAI, model, which personality, and notes about you. Claude
  requests use server-side fallbacks, so a declined request is retried on a fallback model automatically.
- **Personality**: six characters (Pico, Grumble, Sparky, Reginald, Captain Nova, Moss), each a
  Markdown file in `personalities/` with how it talks, its quirks, and its fixed lines for the voice
  commands. Edit them, reset them, or write your own. `_house-rules.md` holds the speaking rules
  every character follows (short, spoken, no chatbot phrases), and the server tidies every reply
  before it's spoken. Each robot can have its own, or be told "switch to Grumble".
- **Things to say**: a printable cheat sheet of the built-in commands, grouped (everyday,
  reminders and timers, your day, lists and notes, sound and light, focus, the robot, fun).
  They're answered instantly without the AI, in the current personality's words, with a
  "try a phrase" box. Underneath: commands of your own.
- **Music**: connect Spotify, pick the speaker, add radio stations, see what is in the music
  folder, and choose what alarms play.
- **Wake word**: robots stream their mic to the server (TCP 8097), where openWakeWord listens for
  a ready-made word ("Hey Jarvis", "Alexa", "Hey Mycroft", "Hey Rhasspy") or one you trained, or
  Whisper listens for any phrase you type ("Hey Pico"). No recordings of your voice are needed.
- **Weather & calendar**: Open-Meteo weather (no key needed) and any number of ICS calendar
  feeds, so the robot can answer "what's on today?". The weather also drives the chest's Current
  weather and the weather faces. Here too: the morning briefing, meeting and rain alerts, and
  where new events go (the robot's own calendar, served at `/api/calendar/feed.ics`, or CalDAV).
- **System**: versions, a check-up of everything with a link to where each thing is fixed,
  backup and restore, an optional portal password, clearing history, a few numbers for fun,
  what's new, and the update commands.

Light, dark and five accent colours; works on a phone.

## Faces

Everything a face looks like is data in `shared/face.ts`: each expression is a *pose* (eye shapes,
lids, mouth, cheeks, extras such as Zzz or a sweat drop, where the eyes look), and each theme says
how an eye is drawn. The portal draws it as SVG (`RobotFace.vue`); the firmware draws the same
shapes with framebuf (`firmware/face.py`) from `face_data.py`, which the portal writes into every
firmware download. Add an expression by adding a pose; both sides pick it up, and the AI is told
about it.

## Clock faces

Clock faces live in `shared/clock.ts`. `clockShapes()` turns a face and a time into a short list of
plain shapes (ellipses, boxes, polygons, thick lines); the portal draws that list as SVG
(`ClockFace.vue`) and `firmware/clock.py` builds the same list with the same arithmetic and paints
it in horizontal bands through the face's scratch buffer. The pixel font and segment table travel
in `clock_data.py`. Robots get the time with every heartbeat and set their own RTC from it.

## Weather on the robot

Set your place on **Weather & calendar**, then on **Face & chest** pick **Current weather** as the
chest's resting animation (the sky's icon for about four seconds, then the temperature, from -9 to
99), and/or the **Weather** or **Time & weather** face under "Clock or weather while resting". The
server sends a small weather summary with every heartbeat (`robotWeatherNow()`, refreshed from
Open-Meteo every ten minutes), so robots follow the sky without new settings. Icons, words and the
8x8 temperature live in `shared/weather.ts`; the weather faces' shapes are in `shared/clock.ts` and
`firmware/clock.py`, built the same way as the clocks. The simulator (`pico-bot sim "Desk Pal"`) rests too;
add `--quick` to count the rest timers in seconds instead of minutes.

## Alerts, quirks and voice effects

Anything the robot brings up by itself goes through `alert()` in `server/utils/notify.ts`, which
asks `deliveryFor()` (`shared/settings.ts`) whether to say it, say it softly, only show it, hold
it or skip it, given the sound mode, night mode, mute and the per-kind choices. Reminders, alarms
and timers live in SQLite (`server/utils/reminders.ts`); a scheduler (`server/utils/scheduler.ts`)
fires them and runs the day's habits (`server/utils/day.ts`) and the quirks
(`server/utils/quirks.ts`). Times are parsed from speech in `shared/when.ts`. Words and numbers on
the 8x8 chest are drawn on the server (`shared/marquee.ts`) and sent as frames, so the firmware
only plays them. Voice effects are plain numpy/scipy in `speech/effects.py`; the knobs and presets
are in `shared/effects.ts`.

To try it all without hardware: `pico-bot sim "Desk Pal" --quick`, then type to it on the
**Today** page. In the simulator's terminal, Enter is a tap on the head.

## Power-on show

Plug a robot in and, before it even looks for Wi-Fi, it plays a three-second show: a spark in the
middle of the face, a ring of dots filling round the edge while the chest's LED ring fills with it,
the spark splitting into two eyes that open happily (with a heart on the chest), and a short chime.
The timings and chimes live in `shared/startup.ts`; the portal previews them (`StartupFace.vue`,
`app/lib/chime.ts`) and writes them into `startup_data.py` for `firmware/startup.py`, which
synthesises the chime on the robot (soft bell notes, no sound files). Switch it off or pick another
chime (Twinkle, Hel-lo, Bubble or quiet) on the Face & chest page. Robots keep that choice in
`robot.json`, since the show plays before there's any network.

## Settings on the robot, Wi-Fi setup and updates

Since 0.8 the robot writes the settings the portal sends it to `settings.json` on its own flash
and reads them back before anything else at power-on, so the chest is the right way up and the
face has your colours before Wi-Fi is there. `robot.json` holds what is the robot's own: its id,
the Wi-Fi networks it has been given, the server's address and your time zone's offset.

**Wi-Fi without a keyboard.** At power-on it scans and joins the strongest network it knows. If
there is none (after two tries, or straight away when it was built without one), `firmware/setup.py`
opens an open hotspot, `Pico-Bot-Setup`, and the face shows a QR code that joins it. A phone that
joins gets a page (at `192.168.4.1`, opened by the phone's own "sign in to network" prompt) listing
the networks in range; pick one, type the password, and the robot saves it and restarts its
connection. Every 90 seconds it also looks again for a network it already knows. Networks can be
added and forgotten from the robot's page (**Wi-Fi & update**) too, before you take it somewhere.
The same page can change the server address, for a move to another server.

**Offline.** Paired but unable to reach the server, it carries on by itself: the resting clock
keeps time (from an internet time server and the saved offset), and it tries the server again
every ten seconds.

**Updates over Wi-Fi.** `POST /api/robots/<id>/update` queues an `update` command; the robot
downloads each program file from `/api/device/firmware/<name>` to a temporary name, swaps them all
in only when every one arrived, and restarts. `config.py` (pins, the first Wi-Fi) is never
touched. A robot on 0.7 or earlier cannot fetch anything yet, so it needs its files copied once
with Thonny; see **Keeping up to date** below.

## Music

- **Spotify** (`server/utils/music.ts`): the portal signs in with your own Spotify app's Client ID
  (Authorization Code with PKCE, no secret). Spotify's rules for personal apps apply: the account
  needs Premium, and the robot is a *remote*: the music plays on a Spotify device (a speaker,
  phone or computer with Spotify open), not through the robot. Search, playlists by name, liked
  songs, pause, skip, volume and "what's playing" work by voice.
- **Radio and your own files** play on the robot's speaker: the server turns the stream or file
  into 16 kHz mono sound with `ffmpeg` and the robot plays it as it arrives. It is a small
  speaker on a slow Wi-Fi chip: fine for a radio in the background, not hi-fi. Files go in the
  `music` folder of the data folder (or any folder you name); a folder inside it is a playlist.
- **Alarms with music**: pick a playlist, station or folder on the Music page and alarms start
  it instead of ringing (they ring after all if the music can't start).
- Apple Music, YouTube Music and Amazon Music have no way for a home server to control or
  stream them, so they are not supported.

## Presence sensor and volume knob

Both are optional and both can be added to a robot that is already running: update it over Wi-Fi,
then open its page, **Wi-Fi & update**, tick what you fitted and type the pins. The robot keeps
them in `robot.json` and restarts. New builds can tick them on **Build & flash** instead.

| Part | Wire | FireBeetle 2 | Pico W | ESP32-S3 |
| --- | --- | --- | --- | --- |
| RD-04 presence sensor | VIN → 3V3, GND → GND, OUT → | IO1 | GP26 | GPIO 1 |
| KY-040 knob | + → 3V3 (not 5 V), GND → GND, CLK → | IO6 | GP6 | GPIO 39 |
| | DT → | IO47 | GP14 | GPIO 38 |
| | SW → | IO2 | GP19 | GPIO 48 |

On the FireBeetle these are the last free pins; IO1 is also where a touch pad would go, so with
both, move one to an arm-servo pin you don't use. The RD-04's other pins (SDA, SCL, IIC_EN) stay
unconnected: only OUT is read, high while it sees someone. Any sensor with such a pin (an LD2410,
a PIR) works the same.

`firmware/inputs.py` reads both. The knob is handled on the robot, so the ring on the face follows
your hand without waiting for the server; the new volume and mute travel with the next heartbeat
and become the portal's settings. Presence is reported as `present` in the robot's state; what to
do about it (how long alone before dozing off, greetings, "while you were out", no fidgets for an
empty room) is on the **Quirks & habits** page. "Can you see me?" asks it directly. To try it
without hardware: `pico-bot sim "Desk Pal" --quick --presence --knob`, then type `leave`,
`arrive`, `+`, `-` or `mute` in its terminal.

## Keeping up to date

There are two things with a version: the server (this portal) and each robot's program. The
portal always carries the robot program that matches it, so the order is server first, robots
after.

**The server.** `update` on the server (as root) installs the newest release. Once a day the
portal asks GitHub whether there is a newer one (nothing about you is sent; switch it off on the
**System** page) and shows a dot on System when there is. Servers installed with 0.10 or later
also get an **Update the server** button there: the portal drops a file in its data folder, and a
small systemd unit (`pico-bot-update.path`) runs `pico-bot update` when it appears. Older installs
get that button after running `update` once from the shell, because that refreshes the units.

**A robot on 0.8 or later.** Its page and the home page show a card when it is behind: one
button, a progress bar while it fetches the files, and "done" when it is back on the new version.
A robot that has not come back after four minutes is reported as failed, with what to try.
**Robots update themselves** (System page) does the same at an hour you pick, at night, only when
nobody is at the desk and nothing is playing. You can also say "update yourself" or "which
version are you?".

**A robot on 0.7 or earlier** (0.5.2 included). Updating over Wi-Fi arrived in 0.8, so it needs a
cable one last time. Its card says so and walks through it: download the program files
(`/api/firmware/program`, a zip with everything except `config.py`), open Thonny, stop the robot,
upload the files over the old ones, restart. Your `config.py` with its pins and Wi-Fi stays as it
is, and the robot stays paired. The program fills in what an old `config.py` does not have and
reads its version from `version.py`, so the portal sees the new version straight away. After
that it is the button above.

## Diagnostics

The robot now tells the server how it is: with every heartbeat its Wi-Fi signal, free memory,
free storage, chip temperature, why it last started and the longest its main loop was held up.
The server keeps a sample every five minutes for two weeks and draws them on the **Diagnostics**
page.

- **Crash reports.** `main.py` already wrote crashes to `error.log` on the robot. At its next
  start the robot sends the new part of that file (`POST /api/device/report`), and the portal
  lists it under **What went wrong**, with a badge in the menu until you have looked.
- **Notes.** Things that are not crashes but worth knowing (lost the server, rejoined Wi-Fi, a
  conversation that failed, an update that did not finish) travel as `log` events.
- **The server's own view.** Restarts it noticed, weak Wi-Fi, low memory or storage, a robot
  that went away and came back, and its own background errors go in the same list. The same
  problem is listed once per ten minutes at most; the list keeps the newest 400.
- **Files on the robot.** The page can ask the robot for its file list and read a text file
  (`error.log`, `robot.json`, `settings.json`, `config.py`, the program). Passwords and the
  pairing secret are blanked out on the robot, before anything is sent. `error.log` can be
  emptied from there; nothing else can be deleted.
- **Support file.** One download with versions, the check-up, recent problems, health samples and
  settings with keys and passwords removed, for attaching to a bug report.

"Are you okay?" or "run a check-up" makes it say the short version. The **System** page's
check-up has rows for weak Wi-Fi and recent problems.

## Stats

The **Stats** page counts, per day and on your server only: conversations, words it said, how fast
it answered, what you asked for (which built-in command, or the AI), the hour of the week you
talk, time at the desk (with a presence sensor), time switched on and awake, timers, alarms,
reminders, pats, music and suggested breaks you took. Charts are for a week, a month, three months
or a year, each with a table view, and **Spreadsheet** downloads the daily counts as CSV
(`/api/stats/export`). There are sixteen badges and a streak; the robot does a little dance when
one is earned and gives a one-sentence recap on Monday morning (both can be switched off on the
System page). "How much have we talked?" asks it directly. Conversations from before 0.10 are
counted from the history the server already had.

## Guard mode, the lamp and other systems

- **"Guard my desk."** With a presence sensor: while you are away it notes every time someone
  comes near, sounds an alert, and tells you how many visits there were when you say "I'm back".
- **"Remind me to ... when I'm back."** Kept until the sensor next sees you arrive.
- **"Lamp on" / "lamp off".** Face and chest at full white, for finding something on the desk.
- **Stretch and water reminders** wait for you to be at the desk, and count as taken when you
  get up soon after.
- **Tell another system** (Connections page): a web address that gets a small JSON `POST` when
  you arrive or leave, on alerts, guard sightings, problems or conversations. Made for Home
  Assistant or Node-RED webhooks. `GET /api/presence` answers whether someone is at the desk.
- **A backup every day** in the data folder (`backups/`, the newest seven by default), listed on
  the System page next to the manual one.

The simulator can pretend the awkward parts: type `crash`, `weak`, `strong` or `note` in its
terminal.

## Changes

- **0.10.0**: diagnostics (health over time, crash reports sent in by the robot, a look at its
  files), stats with charts and badges, an update card with progress and a walk-through for
  robots too old to update over Wi-Fi, automatic robot updates, a notice and a button for server
  updates, guard mode, reminders for when you are back, a lamp, webhooks and daily backups.
  Robots on 0.8 or 0.9 fetch it over Wi-Fi; older ones need the cable once.

- **0.9.0**: a presence sensor (it dozes off alone, wakes and greets you, tells you what you
  missed) and a volume knob (ring on the face, push to mute, hold to talk). Both can be added to
  a running robot from its page. Needs the 0.9 update, which 0.8 robots fetch over Wi-Fi.

- **0.8.0**: fifty things. The robot keeps its settings on board (right way up from power-on),
  sets up Wi-Fi from a phone through its own hotspot, remembers several networks, works offline,
  updates itself over Wi-Fi and has a self-test. Music: Spotify as a voice remote, radio and your
  own files on its speaker, alarms with music, a Music page. New things to say: conversions, the
  time anywhere, the moon, umbrella and what to wear, spelling, choosing, friends' birthdays, a
  water count, a pinned countdown, snooze for as long as you say, a quiz, riddles, guess the
  number and stories. A sunrise before an alarm, six alarm tunes, a fuller good night. Commands
  of your own, which can call a web address. Nine new chest drawings and decorations for the
  time of year. A phone remote, a home-screen icon, backup and restore, an optional password
  (`pico-bot password-reset` if you lose it), a check-up, search in a robot's activity, clearing
  history, and what's new after an update. **Robots need the files copied once more with Thonny**
  for the on-board parts; everything else works on older firmware.

- **0.7.0**: every face, chest drawing and arm movement now has a job in daily use (the angry
  face, drooping arms and several drawings never appeared before). Feelings: rude words make it
  sulk, sorry mends it. Its resting face follows its mood, its chest follows the day, it dresses
  up on special days, gets bored when left alone and rings more crossly the longer a timer is
  ignored. New things to say: make a face, draw on the chest, count, breathe, stopwatch, sums,
  days until, sunrise and sunset, goodbye, how was my day. Other systems can send it messages
  (`/api/notify`). Things to say has a search box, Activity says why it fidgeted, and taking
  something off a list no longer takes its neighbours too. The firmware itself is unchanged from
  0.6.0, so there is no need to re-flash.

- **0.5.2**: ESP32-S3 boards no longer reset the moment the robot starts. The screen's SPI bus
  left MISO unset, so MicroPython gave it SPI(2)'s default pin, GPIO37, which the octal PSRAM
  uses. The screen now has no MISO pin at all. Wi-Fi power saving is switched off with the ESP32's
  own value instead of the Pico W's.

- **0.5.1**: the firmware zip from an installed server holds the real .py files again (it held
  lists of byte values, since the built server reads them as bytes; only config.py was right). CI
  now checks the zip from the built server. The ESP32-S3 setup says how to put the Octal-SPIRAM
  build on with Thonny (download the SPIRAM_OCT .bin, then "Select local MicroPython image…"), and
  that `import main` in Thonny's Shell starts the robot while Thonny is connected. Safer start on
  the robot: it no longer restarts itself over and over after a crash (which on an ESP32-S3 also
  drops the USB connection and locks Thonny out). It waits 3 s first (hold BOOT to stay in the
  REPL), gives up after 3 crashes in a row, writes each crash to `error.log`, and never restarts
  the board when started by hand with `import main`.

- **0.5.0**: weather on the robot. "Current weather" for the chest (animated sky, then the
  temperature), two weather faces for while it rests (Weather; Time & weather), new chest skies
  (clear night, partly cloudy, fog), the moon at night, and a simulator that rests like a robot.

- **0.4.2**: servos on the arms only. The head/neck servo is gone everywhere: its pin on every
  board (on the FireBeetle 2, IO6 is now spare), the head-turn slider, and the "shake head",
  "look left" and "look right" gestures; dance and droop use the arms alone. Saved settings and
  firmware forms that still mention the neck servo are tidied up by themselves.

- **0.4.1**: the DFRobot FireBeetle 2 ESP32-S3 is a board choice on Build & flash, with its own
  pins, a wiring picture of the board, warnings for pins used twice or shared with its camera, and
  a flashing guide. Robot lists show the board's name.

- **0.4.0**: a power-on show on the face, chest and speaker, with a choice of chime and a preview
  on the Face & chest page. After it, the eyes stay awake while it joins the Wi-Fi.

- **0.3.1**: three more clock faces (Skeleton, a mechanical watch with brass gears ticking round;
  Chronograph with three small dials; Flip, a retro flip clock), and the Toon/Buddy face theme is
  gone. Faces and robots saved with it go back to Classic.

- **0.3.0**: clock faces while resting (six faces, settings on the Face & chest page, a clock
  face per robot, a "show the clock" button, "what time is it?" shows the clock for a moment), a
  time-zone setting used for clocks and spoken times, and Toon reworked into the friendlier
  Buddy theme (big soft pupils with shines, rosy cheeks, peach screen; faces saved in Toon's
  old colours move to the new ones by themselves).
- **0.2.0**: face themes and per-robot themes, six new expressions (excited, confused, dizzy, shy,
  bored, scared), livelier faces (pupils that follow, beating hearts, Zzz, a new face "pops" in),
  seven new chest animations and a chest animation editor, body colours, quick actions on the
  robot cards, a redesigned Face & chest page with an unsaved-changes bar and a mood reel.
  Fixes: the robot now rejoins Wi-Fi and finds a moved server after any run of failed check-ins
  (it only tried once before), long face text no longer runs off the screen, servos let go after
  a move instead of humming, a "say" from the portal waits for its voice so the robot never gets
  it silent, commands a robot never answered stop showing as sent, command and conversation
  history is capped, and an AI reply that isn't clean JSON is still spoken.
- **0.1.0**: first release.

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
