<!-- Written from shared/help.ts by tests/docs.test.ts. Don't edit by hand: change that file, then run UPDATE_DOCS=1 pnpm test docs -->

# When something doesn't work

Start from what you see. Each entry lists what to check, most likely first. Many end in a *board test*: a small program you paste into Thonny that tries one part and says in plain words what is wrong. The portal's **Help** page has the same list with a search box, and hands out the tests with your board's pins filled in.

On the server, `pico-bot doctor` (as root) checks the services, the port, the firewall, the disk, the speech models and the internet connection.

## Board tests

The files are in [`boardtests/`](../boardtests). As they are in the repository they carry the FireBeetle 2's standard pins; the portal's Help page fills in another board's. Once the robot's files are on the board, a test uses the pins in its `config.py` instead.

To run one: plug the robot into your computer, open Thonny, press the red **Stop** button, **File → New**, paste the test, press the green **Run** button (F5), and answer in the Shell. Nothing is saved on the board.

A finished robot also has a guided check-up of its own: in Thonny's Shell, press Stop, then type `import checkup` and `checkup.run()` (or `checkup.run('mic')` for one part). It uses the robot's own program, so it needs the robot's files on the board; the board tests below need nothing but MicroPython and also find swapped wires.

| # | Test | What it does | You |
| --- | --- | --- | --- |
| 1 | [Is the board alive?](../boardtests/01_board.py) | MicroPython version, memory (is the PSRAM build on?), storage, which of the robot's files are there, its last crash, and a blinking light. | Nothing: read the result. |
| 2 | [Wi-Fi and the server](../boardtests/02_wifi.py) | Lists the networks the board can hear, joins yours and asks the Pico-Bot server for an answer. Says which of the three fails. | Nothing when the robot's files are on the board; otherwise it asks for the Wi-Fi name and password. |
| 3 | [The face screen](../boardtests/03_screen.py) | Backlight, colours at full and low speed, then a hunt for two swapped wires that names them and the two numbers to change. | Watch the screen and answer yes or no. |
| 4 | [The chest matrix](../boardtests/04_matrix.py) | Lights every LED, tries every order of CLK, DIN and CS to find swapped wires, and shows an arrow to see which way up it is. | Watch the matrix and answer yes or no. |
| 5 | [The speaker](../boardtests/05_speaker.py) | Four rising notes; on an ESP32-S3 it then tries every order of the three wires. | Listen and answer yes or no. |
| 6 | [The microphone](../boardtests/06_mic.py) | A loudness bar for six seconds and a verdict; on an ESP32-S3 it finds swapped wires by itself. | Talk or clap while the bar runs. |
| 7 | [The arm servos](../boardtests/07_servos.py) | Moves each arm a little and asks which one moved. | Watch the arms; type l, r or n. |
| 8 | [Buttons, touch, knob, presence sensor](../boardtests/08_inputs.py) | Prints every change for 40 seconds. | Press, touch, turn, walk away and come back. |
| 9 | [Find a pin](../boardtests/09_find_pin.py) | Touch a wire from GND to any pin, or to the far end of any wire, and it names the pin: proof that a header pin is soldered and a wire is whole and in the right hole. | One loose jumper wire. |
| 10 | [Find the crash](../boardtests/10_find_crash.py) | Starts the robot one part at a time and writes each step to diag.log first, so even a board that drops off USB leaves a note of the step that did it. | The robot's files on the board. |

## The computer and Thonny

### Thonny doesn't find the board (no port to pick, or "Unable to connect")

**Most likely:** A USB cable that only charges, or a board that needs to be put in download mode once.

1. Not tied to Thonny? In Chrome or Edge, **Set up the board** on **Build & flash** does all of this without it.
2. Try another USB cable. Many cables that come with lamps and headphones carry power only. A cable that moved files to a phone is a data cable.
3. Plug it straight into the computer, not through a hub or a screen.
4. FireBeetle or other ESP32-S3: hold **BOOT**, tap **RST**, let go of BOOT. The board now shows up as a port for installing MicroPython. After installing, press **RST** once: it comes back as a *different* port, so pick the new one in Thonny's bottom-right corner.
5. Pico W: hold **BOOTSEL** while plugging in. It appears as a drive called RPI-RP2. That is right: install MicroPython from Thonny now (Build & flash, step 2).
6. In Thonny, **Tools → Options → Interpreter**: the interpreter must be *MicroPython (ESP32)* for a FireBeetle or ESP32-S3, *MicroPython (Raspberry Pi Pico)* for a Pico. Leave the port on *Try to detect port automatically*.
7. Windows, older ESP32-S3 boards with two USB sockets: use the one marked USB (not UART/COM) after MicroPython is on; the COM one needs a CH340 or CP210x driver.

### Thonny says "Device is busy", or the Shell shows no `>>>`

**Most likely:** The robot's program is running, or another program holds the port.

1. Press the red **Stop** button in Thonny (or click in the Shell and press Ctrl+C) once or twice. `>>>` should appear.
2. Close other programs that talk to the board: a second Thonny window, the Arduino IDE, a serial monitor.
3. Still nothing: unplug the board, wait three seconds, plug it in, and press Stop as soon as Thonny shows the port.
4. A robot that restarts over and over never lets Thonny in. Hold **BOOT** for the first three seconds after it starts (not while pressing RST): it then waits instead of starting.

### Installing MicroPython fails ("Failed to connect", "No serial data received", or it stops halfway)

**Most likely:** The board is not in download mode, or the cable is poor.

1. Try it from the portal instead: **Build & flash** → **Set up the board**, in Chrome or Edge. It fetches the right build, wipes the board and says what to press.
2. Put it in download mode again right before pressing Install: hold **BOOT**, tap **RST**, let go of BOOT.
3. In the install window, pick the port by hand under *Target port* instead of leaving it to Thonny.
4. Another cable, another USB socket (one on the back of a desktop computer).
5. Unplug everything else from the board first: a part wired to the wrong pin can stop the chip from starting.
6. In the ≡ menu of the install window, tick *Erase all flash before installing*; a board that ran something else before sometimes needs it.

### The board keeps restarting, or disappears from USB every few seconds

**Most likely:** The power dips when a part switches on, or the program crashes at start.

1. Portal → **USB cable**, in Chrome or Edge: it shows what the board prints and explains the usual causes.
2. Hold **BOOT** during the first three seconds after it starts. It stays put, and Thonny can connect.
3. Run board test 1: it prints the end of `error.log`, the robot's own note of its last crash.
4. Run board test 10: it starts the parts one at a time and names the one that knocks the board over.
5. Restarts when the arms move or the speaker is loud: the power supply is too weak. Use a 5 V 2 A supply rather than a computer's USB socket, and put a 470 to 1000 µF capacitor across 5 V and GND near the servos.
6. After three crashes in a row the robot stops trying and waits. Fix the cause, then type `import main` in Thonny's Shell.

Board test 1 settles it: [`01_board.py`](../boardtests/01_board.py).

### `MemoryError` in Thonny's Shell or in error.log

**Most likely:** On a FireBeetle or ESP32-S3: the plain MicroPython build is on the board, which ignores its 8 MB of extra memory.

1. Run board test 1. "Only 300 KB of memory" means the plain build: install the **SPIRAM_OCT** build as Build & flash step 2 describes (download the .bin, then *Select local MicroPython image…* in Thonny's ≡ menu).
2. Pico W (264 KB): memory is tight by nature. A Pico 2 W has twice as much and takes the same files.

Board test 1 settles it: [`01_board.py`](../boardtests/01_board.py).

### Copying the files fails, or the robot says a file is missing (`ImportError`)

**Most likely:** Not every file arrived on the board.

1. Quickest: portal → **USB cable** → **Update it over the cable**, in Chrome or Edge. It puts every program file on and checks each one; `config.py` stays.
2. In Thonny turn on **View → Files**. The bottom half is the board: it must list every .py file from the unzipped folder, loose in the top level, not inside a folder.
3. Upload the *files*, not the folder: open the unzipped folder in the top half, select everything in it, right-click, **Upload to /**.
4. Press Stop first. Thonny can't write while the robot's program runs.
5. Board test 1 lists exactly which files are missing.

Board test 1 settles it: [`01_board.py`](../boardtests/01_board.py).

## The face screen

### The screen stays completely dark

**Most likely:** No power or no backlight wire, or header pins that were never soldered.

1. Run board test 3. Its first step switches only the backlight, which needs just three wires: VCC, GND and BL.
2. Screen **VCC** to the board's **3V3** and **GND** to **GND**.
3. Look at the back of the screen and the board: every header pin needs its own small, shiny cone of solder. Pins pushed through the holes without solder touch now and then at best. This is the most common cause when *both* the screen and the matrix stay dark.
4. Board test 9 proves each pin and each wire in a minute.
5. FireBeetle: the backlight pin (IO21) also lights the small green lamp on the board. If the lamp lights and the screen doesn't, the BL wire is the one to check.

Board test 3 settles it: [`03_screen.py`](../boardtests/03_screen.py).

### The screen glows grey but shows no picture

**Most likely:** One of the five signal wires is on the wrong pin, or two are swapped.

1. Run board test 3. It tries each pair of swapped wires in turn and tells you which two they are, with the two numbers to change in `config.py` if you would rather not re-solder.
2. Screens print different names for the same pins: SCL = SCK = CLK, SDA = MOSI = DIN, RES = RST, BLK = BL.
3. If the test shows colours but the robot shows nothing, the robot's program stopped before drawing: board test 1 shows why.

Board test 3 settles it: [`03_screen.py`](../boardtests/03_screen.py).

### Speckles, torn or shifted pictures, or a face that is sometimes garbled

**Most likely:** The wires to the screen are too long or too loose for full speed.

1. In `config.py` on the board set `LCD_BAUD = 20_000_000` (and `8_000_000` if speckles remain). Thonny: View → Files, double-click config.py, change the line, save, restart the robot.
2. Keep the screen's wires under 15 cm, and away from the speaker and servo wires.
3. Twist the SCL wire together with a GND wire.

Board test 3 settles it: [`03_screen.py`](../boardtests/03_screen.py).

### Wrong colours (blue where red should be), or the picture is upside down or mirrored

**Most likely:** The screen is a variant with another colour order or mounting.

1. Red and blue swapped: in `config.py` set `LCD_MADCTL = 0x00`.
2. Upside down: `LCD_MADCTL = 0xC8`. Mirrored left to right: `0x48`. Mirrored top to bottom: `0x88`. (Add nothing for swapped colours; take 8 off each for those: `0xC0`, `0x40`, `0x80`.)
3. Colours inverted like a photo negative: tell us in an issue with the screen's name; it needs a one-line change.

### The face shows "WI-FI ?" and then a QR code

**Most likely:** It can't join the Wi-Fi it was given.

1. Nothing is broken: this is how it asks. Join the network **Pico-Bot-Setup** with your phone (scan the code, or pick it in the phone's Wi-Fi list). A page opens; choose your Wi-Fi and type its password.
2. The page doesn't open by itself? Stay on Pico-Bot-Setup and open `http://192.168.4.1` in the phone's browser. Some phones first ask whether to stay on a network without internet: say yes.
3. The boards hear 2.4 GHz Wi-Fi only. A network that is 5 GHz only doesn't appear in the list.
4. Board test 2 shows what the board can hear and why joining fails.

Board test 2 settles it: [`02_wifi.py`](../boardtests/02_wifi.py).

### The face shows "NO SRV"

**Most likely:** It joined the Wi-Fi but can't reach the server's address.

1. Is the server on? Open the portal in a browser. If that fails too, see "The portal doesn't open".
2. Has the server's address changed? Routers hand out new ones. The robot searches the network and usually finds the server again within a minute. To stop it happening, reserve a fixed address for the server in your router.
3. Robot and server must be on the same network. A guest Wi-Fi, or "AP isolation" in the router, keeps them apart.
4. Board test 2 tries the server from the board and says what answered.

Board test 2 settles it: [`02_wifi.py`](../boardtests/02_wifi.py).

### It shows "PAIR" and four digits, but the portal doesn't list it

**Most likely:** It is talking to a different server than the one you have open, or was paired before.

1. Open **Add a robot**. A new robot appears there within a few seconds, not on the home page.
2. Under "Heard on the network, but not reaching this server" on that page? Its `config.py` has another address. The server has told it the right one: wait a minute.
3. Two servers on the network (an old test install)? The robot may have found the other one. Switch that one off, or set the right address on Build & flash and copy `config.py` again.

### The face shows "OOPS"

**Most likely:** The robot's program hit an error and is about to restart.

1. Open the portal's **Diagnostics** page: on firmware 0.10 or later the robot sends in what went wrong.
2. Or plug it into Thonny and run board test 1, which prints the end of `error.log`.

Board test 1 settles it: [`01_board.py`](../boardtests/01_board.py).

## The chest matrix

### The chest matrix stays dark

**Most likely:** No 5 V on the module, CLK and CS swapped, or a level shifter without power.

1. Run board test 4. It lights all 64 LEDs with the chip's own lamp test, then tries every order of CLK, DIN and CS and tells you which wires are swapped.
2. The MAX7219 module needs **5 V** on VCC (the board's VCC or VBUS pin), not 3V3.
3. The module has two rows of five pins. Use the **IN** side, whose middle pin is marked **DIN**. The other side (DOUT) is for chaining a second module.
4. With a level shifter chip (74HCT125 or 74AHCT125) between board and module: the chip needs power itself. Pin 14 to 5 V, pin 7 to GND, and its four enable pins (1, 4, 10, 13) to GND. Unpowered, it passes nothing on and the matrix stays dark with every wire in the right place.
5. Unsoldered header pins or a loose wire: board test 9.

Board test 4 settles it: [`04_matrix.py`](../boardtests/04_matrix.py).

### Random dots, all LEDs on, or a picture that flickers and changes by itself

**Most likely:** A loose signal wire or a weak 5 V.

1. Run board test 4 to rule out swapped wires.
2. A 3.3 V board driving a 5 V MAX7219 is at the edge of what the chip accepts. Short wires (under 10 cm) usually work. Shorten them first; if it still flickers, put a level shifter (74AHCT125) between the board and the module.
3. Add a 10 µF capacitor across the module's VCC and GND.

Board test 4 settles it: [`04_matrix.py`](../boardtests/04_matrix.py).

### Chest pictures are sideways, upside down or mirrored

**Most likely:** The matrix is mounted turned. No re-soldering needed.

1. Portal → **Face & chest** → the chest's settings: set **Turned** (90, 180 or 270 degrees) and **Mirrored** until the preview and the robot agree.
2. Since firmware 0.8 the robot remembers this, so it is right from the moment it is switched on.
3. WS2812 panel where every second row runs backwards: switch on **Zig-zag wiring** there.

Board test 4 settles it: [`04_matrix.py`](../boardtests/04_matrix.py).

## Sound

### It doesn't speak (the face answers, the speaker is silent)

**Most likely:** Muted, no voice installed on the server, or the amplifier's wiring.

1. Portal → **Sound & alerts**: is it muted, on *Visual only* or *Do not disturb*, or is the volume at 0? A volume knob that was pushed mutes it too.
2. Portal → **Voice** → press **Try**. No sound in the browser either means no voice is installed: download one in the **Voice library**, or run `pico-bot models` on the server.
3. Sound in the browser but not from the robot: the robot's page → **Wi-Fi & update** → **What is connected**. If the microphone and speaker are listed as *Not switched on*, its program was made without them: switch them on there. If they are on, press **Check what is connected**: it plays two tones, listens for them with its own microphone and says which wires to look at.
4. No answer there either: run board test 5. It plays four notes and, on an ESP32-S3, finds swapped wires.
5. The speaker goes on the amplifier's two output terminals only. Neither wire goes to GND. Header pins that are pushed through the amplifier's board but not soldered are the most common fault.
6. FireBeetle: unplug the camera's ribbon cable. It shares the amplifier's pins.

Board test 5 settles it: [`05_speaker.py`](../boardtests/05_speaker.py).

### It only beeps or hisses, whatever it should say

**Most likely:** One of the amplifier's three signal wires (BCLK, LRC, DIN) is loose or on the wrong pin. The speaker itself is fine.

1. The robot's page → **Wi-Fi & update** → **What is connected** → **Check what is connected**. It listens to itself, tries the wires in the other orders on an ESP32-S3, and names the ones that are swapped.
2. Without a working microphone: run board test 5, which does the same and asks you what you hear.
3. No order works: one of the three is loose. Check the solder at the amplifier, and prove each wire with board test 9.

Board test 5 settles it: [`05_speaker.py`](../boardtests/05_speaker.py).

### It doesn't hear you, or hears nonsense

**Most likely:** The microphone's wiring, its sensitivity, or a Whisper model that is too small.

1. Portal → the robot's page → **Activity** shows what it thought you said. Empty means nothing arrived; wrong words mean it hears but misunderstands.
2. Nothing arrives: run board test 6. It shows a loudness bar and says whether the microphone sends anything at all.
3. INMP441: **VDD to 3V3** (5 V destroys it), **L/R to GND**.
4. It hears but gets it wrong: speak from about half a metre after the listening face appears, and set your language on the **Voice** page instead of "auto". The Whisper model *small* is much better than *base* and needs about 2 GB of memory on the server.
5. Too quiet or distorted: portal → **Mic & speaker** records a sentence and sets the right loudness. (Without the portal: `MIC_SHIFT` in `config.py`, where 13 is louder and 15 quieter; board test 6 suggests a value.)
6. Keep the microphone away from the speaker and point its small hole outwards.

Board test 6 settles it: [`06_mic.py`](../boardtests/06_mic.py).

### The first answer takes a minute, later ones are quick

**Most likely:** The speech models were not downloaded at install and are fetched on first use.

1. On the server run `pico-bot models`. It downloads the Whisper model and the voice ahead of time.
2. `pico-bot doctor` says whether they are there.
3. Every answer slow: the server is short of processor or memory. Two cores and 2 GB are comfortable; the Whisper model *tiny* is the quickest.

### Pressing the talk button does nothing

**Most likely:** Sound was not ticked when the files were built, or the button is on another pin.

1. The talk button is the board's own **BOOT** (FireBeetle, ESP32-S3) or **BOOTSEL** (Pico) button. Hold it while you speak, let go when done.
2. In `config.py`, `AUDIO` must be `True`. If it says False, build the files again with "Microphone and speaker" switched on.
3. Board test 8 shows whether the press arrives.
4. With a wake word switched on, the microphone is busy listening for it; the button still works but there is a short delay.

Board test 8 settles it: [`08_inputs.py`](../boardtests/08_inputs.py).

## Arms, knob and sensor

### The arms don't move, only twitch, or the wrong arm moves

**Most likely:** A servo plug the wrong way round, power from 3V3, or left and right swapped.

1. Run board test 7. It moves each arm and asks which one moved.
2. Servo plug: brown or black to GND, red (middle) to **5 V**, orange or yellow to the signal pin.
3. Arms are off unless "Servos" was ticked on Build & flash (`SERVOS = True` in `config.py`).
4. FireBeetle: unplug the camera's ribbon cable; it shares these pins.
5. How far they swing, and their resting position, is set on **Face & chest**.

Board test 7 settles it: [`07_servos.py`](../boardtests/07_servos.py).

### A touch button on the base does nothing, or does the wrong thing

**Most likely:** It rests the other way than the robot was told, or it is on another pin.

1. Portal → the robot's page → **Test its parts** → *Touch buttons*: touch all three within ten seconds. The face shows a + for each one it felt.
2. One that seems pressed all the time rests the other way. Change **Rests high** for it on the robot's page, under *Wi-Fi & update*. A TTP223 as it is sold rests low; with its AHLB pad (usually marked A) bridged it rests high.
3. It works every second touch: the TOG pad (usually marked B) is bridged. Open it again.
4. A double tap counts as two single ones, or a tap as holding: change the times on the portal's **Buttons** page, under *Your fingers*.
5. A single tap answers a moment late: with a double or triple tap set, it has to wait to see if another follows. For the button you talk with, set triple tap to *Nothing* and double tap to *Have a conversation* or *Nothing*: then it listens at once.
6. The robot won't start with the buttons fitted: the one on IO0 must rest high. If it rests low, the board waits for new firmware instead. Unplug that button to check.

Board test 8 settles it: [`08_inputs.py`](../boardtests/08_inputs.py).

### The volume knob does nothing, counts the wrong way, or skips

**Most likely:** CLK and DT swapped, or the knob's + pin without power.

1. Run board test 8 and turn the knob: it prints each click and its direction.
2. KY-040: **+** to **3V3** (not 5 V), GND to GND.
3. Wrong way round: on the robot's page, **Wi-Fi & update**, switch on "Turning it the wrong way round?". No re-wiring.
4. A knob added after the robot was built is switched on from that same page (tick it and type its pins), not in config.py.

Board test 8 settles it: [`08_inputs.py`](../boardtests/08_inputs.py).

### The presence sensor always sees someone, or never does

**Most likely:** Radar sensors see through desks and thin walls, and hold on for a while after you leave.

1. Run board test 8 and walk away for half a minute: it prints when the sensor's OUT pin changes.
2. RD-04: VIN to 3V3, GND to GND, OUT to the pin. Its other pins stay unconnected.
3. Always "someone": a fan, a curtain or a person in the next room counts. Turn the sensor so it faces your chair and nothing else.
4. Never "someone": after power-on it needs a few seconds. Then check OUT with the test.
5. How long it waits before dozing off is on **Quirks & habits**.

Board test 8 settles it: [`08_inputs.py`](../boardtests/08_inputs.py).

## Wi-Fi, pairing and the server

### The robot shows as offline in the portal, or drops out now and then

**Most likely:** Weak Wi-Fi where the robot stands.

1. Portal → **Diagnostics** draws its signal over time. Below about -75 dBm, dropouts are normal.
2. Move it nearer the router, or away from metal and the back of a monitor. Keep the antenna end of the board (the zig-zag trace) clear of the speaker and wires.
3. It reconnects by itself, and while away from the server it still shows the time.
4. Offline for good after working: unplug it and plug it in again, and watch the face. "WI-FI ?" and "NO SRV" have their own entries here.

Board test 2 settles it: [`02_wifi.py`](../boardtests/02_wifi.py).

### I changed my Wi-Fi, or took the robot somewhere else

**Most likely:** It needs the new network once.

1. Switch it on and wait about a minute. When it can't find a network it knows, it shows a QR code. Join **Pico-Bot-Setup** with your phone and give it the new Wi-Fi.
2. It remembers every network you give it, so home and office both work.
3. Before a trip you can add the other network from the robot's page, **Wi-Fi & update**.
4. Robots on firmware before 0.8 don't have this: build new files with the new Wi-Fi and copy them once with Thonny.

### The server got a new address, or I moved it to another machine

**Most likely:** Robots still knock at the old address.

1. Same network: do nothing. Robots that can't reach the server call out on the network, and the server answers with its address.
2. Give the server a fixed (reserved) address in your router, so this doesn't happen again.
3. Moving to another machine: on the old one, portal → **System** → **Backup**; install Pico-Bot on the new one and restore the backup there. Robots stay paired.
4. Behind a different network (a VPN, another house): set the address on the robot's page, **Wi-Fi & update**, while it is still connected to the old server.

## The portal and the server

### The portal doesn't open in the browser

**Most likely:** The service stopped, or the address or port is not the one you think.

1. On the server, as root: `pico-bot doctor`. It checks the services, the port, the firewall, the disk and the network, and says what to do for each thing that is wrong.
2. `pico-bot status` prints the address to open. Use `http://`, not `https://`.
3. It worked yesterday: the server probably got a new address from the router. Reserve one for it there.
4. After a failed start, `pico-bot logs` shows why.

### I forgot the portal's password

1. On the server, as root: `pico-bot password-reset`. Open the portal and set a new one on the **System** page.

### It answers the built-in commands but says it can't think about anything else

**Most likely:** No AI key, a key without credit, the server can't reach the internet, or the computer your own AI runs on is off.

1. Portal → **Brain (AI)** → paste a Claude or OpenAI key, save, and type something under **Talk to it**. The answer says exactly what the service replied.
2. With your own AI: press **Try it** there. If nothing answers, that computer is off or asleep, or Ollama isn't allowed to answer other computers yet (in its settings: **Expose Ollama to the network**).
3. Portal → **System** → the check-up has a row for the AI.
4. The built-in commands (the **Things to say** page) never need a key.

### The voice library is empty, or a voice won't download

**Most likely:** The server can't reach huggingface.co, its disk is nearly full, or the file was refused.

1. The library lives on huggingface.co. `pico-bot doctor` on the server says whether that can be reached. Voices already on the server work without it.
2. A download needs the voice's size plus 300 MB of free disk. The **Voice library** shows how much is free, and removes voices you don't use.
3. A voice from **Voices other people made** is read through before it is kept. One that is not a plain Piper voice is thrown away, and the message says why; that is the check working, not a fault. Pick another voice.
4. "The speech service is older than the portal": run `update` on the server, which brings both up to date.

### Settings don't save, history stops, or backups fail

**Most likely:** The server's disk is full.

1. `pico-bot doctor` shows the free space.
2. Old backups from updates are in `/var/backups/pico-bot`; the newest five are kept. Delete older ones, or give the container a bigger disk (Proxmox: Resources → Root Disk → Volume Action → Resize).
3. Voices you no longer use can be removed in the **Voice library**, which also shows how much room they take.

### Reminders don't arrive on my phone

**Most likely:** It is set to send only when you are out, and a presence sensor sees someone.

1. **Phone alerts → What and when** says whether it would send right now, and which kinds go to your phone. Timers and the morning briefing are off until you switch them on.
2. Press **Send a test** next to the phone, or in the ntfy card. When it doesn't go through, the reason is shown there.
3. The test arrives but reminders come late: the phone is saving battery. Allow the browser or the ntfy app to run in the background.
4. "This needs a secure (https) address": browsers only show a website's notifications over https. Use the ntfy app, or give the portal an address through Tailscale; the page has the command.
5. The notification arrives, but its button says the server could not be reached: the phone can't reach the portal from where it is. Use an address that works there (Tailscale), and put it under **More settings** in the ntfy card.

## Updates

### Updating the server fails

**Most likely:** The download didn't arrive, or the disk is too full for the backup it makes first.

1. Nothing is lost: a failed update leaves the old version running, or puts it back by itself.
2. Run `update` again; the message at the end says what stopped it. From the portal's button, the same text is in `pico-bot logs update`.
3. "Couldn't reach GitHub": the server has no internet right now. `curl -I https://github.com` on the server shows whether it does.
4. A new version that misbehaves: `pico-bot rollback` goes back to the one before, with the robots and settings from then.

### A robot's update over Wi-Fi doesn't finish

**Most likely:** Weak Wi-Fi during the download, or the robot was unplugged.

1. The robot keeps its old version until every file has arrived, so nothing is broken. Press **Try again** on its card.
2. Move it closer to the router for the minute it takes.
3. A robot on firmware 0.7 or earlier can't update over Wi-Fi at all. Its card says "needs one last update by cable" and walks through it: download the program files, open Thonny, upload them over the old ones. Its `config.py` stays.
4. After an update the robot doesn't come back: plug it into Thonny and run board test 1 (it shows the last crash). Copying the program files again by cable always recovers it.
