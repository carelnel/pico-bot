# Living with the robot

What to do once the robot shows its eyes: the first ten minutes, talking to it, and where each
thing is in the portal. For the full list of sentences it understands, see
[Things to say](things-to-say.md).

- [The first ten minutes](#the-first-ten-minutes)
- [Talking to it](#talking-to-it)
- [What it does by itself](#what-it-does-by-itself)
- [Touch, the knob and the buttons](#touch-the-knob-and-the-buttons)
- [Keeping it quiet](#keeping-it-quiet)
- [Where things are in the portal](#where-things-are-in-the-portal)
- [Moving it to another Wi-Fi](#moving-it-to-another-wi-fi)
- [Updating the robot](#updating-the-robot)
- [No hardware yet?](#no-hardware-yet)

## The first ten minutes

1. **Pair it.** The robot shows **PAIR** and four digits. In the portal open **Add a robot**,
   type the digits and give it a name.
2. **Tell it where you are.** On **Weather & calendar**, type your town for the weather (or press **Use where I am**,
   on the portal's secure address). Check
   the time zone on **Face & chest**, under the clock: the clock and reminders use it.
3. **Try it without talking.** On the robot's page, press a face, a chest animation, and type
   something into **Say**. If the screen, chest and speaker all answer, the build is good.
4. **Talk to it.** Hold the talk button (BOOT on a FireBeetle or ESP32-S3, BOOTSEL on a Pico),
   say "what time is it?", and let go.
5. **Give it a brain, if you like.** Everything in [Things to say](things-to-say.md) works
   without one. For open conversation, paste a Claude or OpenAI key on the **Brain (AI)** page, or
   use [an AI on your own computer](#an-ai-on-your-own-computer).
6. **Pick who it is.** **Personality** has six characters; **Voice** has the voice and the robot
   effects; **Face & chest** has the looks.

The **System** page has a check-up that looks at every part of the setup and links to where each
problem is fixed.

## Talking to it

There are four ways to start:

- **Hold the talk button** while you speak, and let go when you are done. Always works.
- **Tap the right touch button**, if you fitted the three on its base: it listens until you stop
  talking. No wake word, nothing to hold. Tap again for "that's all".
- **Say the wake word.** Switch one on at **Wake word** ("Hey Jarvis" and others ready-made, or
  any phrase you type). The robot then listens for it all the time. This needs the microphone
  and a steady Wi-Fi connection.
- **Keep a finger on its head** for a second, if you fitted a touch pad, or **hold the knob**, if
  you fitted one.

While it listens the face shows the listening eyes and the chest a sound wave; while it thinks,
the thinking animation. Then it answers out loud.

You can hear it too, like on a two-way radio: two rising notes for "go ahead", two the same for "got it",
and two falling ones when nobody spoke and it stopped listening. Speak after the first one. Choose
other sounds, their loudness, or switch any of the three off under **Voice → Listening tones**.

What you say is first matched against the built-in commands, which are answered at once and work
without internet: the time, timers, reminders, lists, the weather, the volume and so on. Anything
else goes to the AI, when you gave it a key. Without a key it can't answer those.

Speak after the listening face appears, at arm's length, in a normal voice. If it often mishears
you, pick a larger Whisper model on the **Voice** page (slower, more accurate) and set your
language there instead of leaving it on automatic. When it gets one word wrong, open its page, tap the
sentence under **Conversations** and type what you said: it corrects that word from then on.

You can also type to it: the box at the top of **Today** and the **Remote** page take anything
you would say.

### Talking through your phone

On **Remote**, tap **Talk to ...** and speak into your phone, from the next room if you like. It
stops listening when you stop talking; tap again if you are done sooner. The robot answers itself:
its own voice, face and arms. The phone stays quiet and only shows what was heard and said. A guest
link can do this too.

Browsers give a page the microphone only at a secure (https) address. Opened at the usual address,
the button offers to switch on the portal's secure address (port 8099) and takes you there. The
first time the browser warns about the certificate, because this server made it itself. If you
have a portal password, you sign in there once more.

### A robot in a shared room

A robot on your desk calls you by the name under **Brain (AI) → Personality**. For one in a kitchen
or an office, where other people talk to it too, switch off **Calls you by your name** there. It then
takes nobody for you: greetings, reminders and answers leave your name out or use the personality's
own word ("friend", "boss"). It still knows whose desk it stands on, and on your birthday it tells
people that it is yours. If somebody says who they are, the AI may use that name for the chat. This
is set per robot, and it is about names, not privacy: your calendar and lists can still be asked for.
To keep those to yourself in front of others, use demo mode.

## A conversation

Normally a question gets one answer. In a conversation the robot listens again by itself after every
answer, so you can go back and forth without touching it. Start one by

- tapping the right button (or the virtual robot's **Talk**) twice,
- calling it by its wake word, or
- saying "let's talk".

It is over when you say nothing for 8 seconds, say "that's all" or "goodbye", or press a button while
it listens. Things that need its speaker or some peace (music, a story, do not disturb) end it too.
How long it waits is set on **Brain**; whether the wake word starts a conversation or asks one
question is on **Wake word**. After a tap for a single question it still listens once more when it
asks you something, and all through a game.

## What it does by itself

- **Rests.** After a few quiet minutes the eyes make way for a clock or weather face, dimmed at
  night. Choose which on **Face & chest**.
- **Keeps the look you chose.** Its face and chest at rest are the ones set on **Face & chest**. With
  **Let the day change its look** on, its mood, the hour, birthdays and holidays may go over them.
- **Tells you things.** Reminders, alarms and timers you set, meetings from your calendar, rain
  on the way, strong wind, a high UV index (off until you switch it on), a morning briefing.
  **Sound & alerts** has a table of everything it can tell you
  about, each with a Try button and a choice of how loudly it does so.
- **Keeps your habits with you.** Say "ask me every day at six if I did my exercises". It asks,
  you say yes or no, and it counts the days in a row. The **Habits** card on **Today** shows the
  last two weeks; tap a day to put it right.
- **Tells you your way.** On **Weather & calendar** you choose what the briefing holds and in
  which order, with another one for weekends if you like, and headlines from news sites you add.
- **Finds you.** With a presence sensor, reminders and meetings go off on the robot that sees
  you. A timer also rings where you set it, and an alarm stays where it is.
- **Has habits of its own.** Hourly chimes, stretch and water reminders, a yawn at bedtime, moods. All on
  **Quirks & habits**, each with its own switch, and two sliders for how lively and how chatty
  it is overall.
- **Notices you**, with a presence sensor: it dozes when you leave, wakes and says hello when
  you return, and tells you what went off while you were out.

## Making it look the way you like

All of this is on **Face & chest**.

- **The eyes.** Pick a theme, then **Fine-tune the eyes**: size, spacing and roundness.
- **A clock face of your own.** Under **Clock or weather while resting**, pick **Your own** and tap the
  dial, hands and numbers you like, and what stands above and below the middle.
- **Whole looks.** Set the robot up for work and press **Keep this look**. Do the same for the evening.
  From then on one tap changes everything: face, chest and clock. Or say "switch to your evening look".
  Under **Change by itself** you set the time it happens on its own. If you change something by hand
  after that, it stays until the next time on the list.
- **A picture.** Add your logo or a photo, drag it into place and press **Show it**. It fills the
  screen until you take it away or touch the robot. When the robot has something to say its eyes come
  back for that, and then the picture does. Say "show the logo" for half a minute of it, or "keep the
  logo on your face". For a demo, pick it on **Demo mode**: it is then part of the show, and the robot
  keeps it on board for when there is no connection.
- **Timers and the stopwatch.** While a stopwatch, a timer or a focus session runs, it ticks away on
  the face. A tap brings the eyes back and the timer runs on; ask "how long is left?" to see it again.
  Choose between as long as it runs, for a moment, or never.
- **Drawings with its answers.** Roll a dice and it tumbles across the face; flip a coin, ask the
  magic eight ball, play rock paper scissors, guess the number or a quiz, and you see it happen. So
  do days until a date, sunrise and sunset, tonight's moon, the time in another city, your glasses of
  water and an alarm that goes off. They stay for a few seconds after the words. One switch turns
  them all off.
- **What's playing.** The song, who it is by and how far along it is: when a song starts, for as long
  as it plays, or never. Spotify you started on your phone counts too if you switch that on.

## Touch, the knob and the buttons

| You do | It does |
| --- | --- |
| Hold the talk button | Listens until you let go |
| Tap the head (touch pad) | Wakes from resting, and it may react to the pat |
| Keep a finger on the head | Starts listening |
| Turn the knob | Volume, shown as a ring on the face |
| Press the knob | Mute and unmute |
| Hold the knob | Starts listening |
| Tap, double tap, triple tap or hold a touch button on the base | What you chose for it (below) |
| Hold BOOT in the first 3 seconds after power-on | Stays stopped, so Thonny can connect |

The three touch buttons are set on the portal's **Buttons** page. As they come (left and right as
you look at the robot):

| | Left | Center | Right |
| --- | --- | --- | --- |
| Tap | The weather | Your next event | **Talk to it** |
| Double tap | The time | What's on today | **Have a conversation** |
| Triple tap | Internet speed test | A joke | |
| Hold | The day ahead | Focus session on/off | Mute on/off |

Each of the twelve can be any action from the list, one of your own commands from **Things to
say**, or a sentence of your own, which works as if you had said it. With a double or triple tap set,
a single tap has to wait a moment to see if another follows. The right button is the exception: it
listens at the first tap, and a second one right after it makes a conversation of it. While the robot speaks, any button hushes it; while an alarm rings, any button stops it.

## Your calendar, by voice

"Cancel lunch with Sam", "move the dentist to Friday at ten", "push my next meeting back half an
hour". When two events fit, it asks which one. Straight after, "make it four" is about the same
event, and "undo that" puts it back as it was.

This works for the robot's own calendar and for a CalDAV calendar (**Weather & calendar → Adding to
your calendar**), also for events you made elsewhere. A calendar that was added as a link can only
be read, and events that repeat are left alone; the robot says so. On the **Today** page a pencil
changes an event in the robot's own calendar.

## Lists

Shopping and to-do are always there. "Make a packing list", or just "add sunscreen to the packing
list", starts one with a name of your own, up to twenty. From then on it works like the others. "Rename the
packing list to camping" and "delete the packing list" do what they say; "undo that" brings a
deleted list back. All of them are on the **Today** page.

## Your lights and other devices

If you use [Home Assistant](https://www.home-assistant.io), your robot can work the lights, plugs, fans,
blinds, heating, TVs, vacuums and scenes in it. This works without the AI.

**Setting it up**, once, on the **Smart home** page:

1. Type the address you open Home Assistant at, such as `http://192.168.1.50:8123`. An address that ends
   in `.local` often doesn't work from a server, so use its number.
2. In Home Assistant, click your name at the bottom left, open **Security**, and make a **long-lived
   access token**. Paste it on the Smart home page and click **Connect**.
3. Look through **What it may use**. Locks, garage doors, gates, water valves and alarms start switched
   off. What is off is never switched, but you can still ask whether it is on or open.

The devices, what kind of thing each one is and the rooms come from Home Assistant. Your robot keeps a
copy, renewed every ten minutes and when you name something new.

| Say | What happens |
| --- | --- |
| "Turn on the kitchen light" | Every light in the kitchen goes on, unless one is called exactly "Kitchen light" |
| "Turn on the kitchen counter light" | Only that one |
| "Turn off the lights" | The lights in the room the robot stands in |
| "Turn off the lights upstairs" | Every light on that floor |
| "Dim the reading light to 30 percent", "make it blue" | Brightness, colour, or warm and cool white |
| "And the hallway", "a bit brighter", "turn them off again" | About what you asked for just before |
| "Close the blinds halfway", "set the heating to 21" | Blinds, curtains and heating |
| "Movie night" (after "turn on" or "activate") | A scene or a script |
| "Is the garage door open?", "Which lights are on?" | It looks, and tells you |

If two devices fit, it asks which one you mean. For the name you use at home, add an alias to the device
in Home Assistant. For "the lights" to be about the right room, give the robot a room on its own page,
with the same name as in Home Assistant.

**Good to know**

- A robot does not know who is talking. Think about that before you allow a lock or a garage door.
- With the AI on, "it's too dark in here" works too. The names and rooms of what it may use are then
  sent to the AI with your conversation; the switch for that is on the same page. The AI can never work
  locks, garage doors, gates or alarms.
- It can't switch something later or for a while ("for ten minutes"). For a set time, make a command of
  your own on **Things to say**, or use an automation in Home Assistant.
- In demo mode, and for guests, it switches nothing. A guest link that may use your own commands may use
  the lights as well, but never the locks.

## Sounds to sleep or work to

"Play rain sounds", "play the sea for half an hour", "fan noise", "white noise": from the robot's
own speaker, made by your server, so nothing is downloaded and they never loop. After you ask
something, or a reminder is said, the sound goes on by itself. Anything that plays, Spotify and
radio too, stops when you say "stop in 30 minutes" or "turn the music off at eleven"; a sleep
sound fades out. The **Music** page has buttons for all of this.

## Spotify on the robot's own speaker

Your robot can be in the Spotify app's list of devices, like any other speaker. You need Spotify
Premium and a server on Debian 13 or Ubuntu 24.04 (Debian 12 is too old for Spotify's player). It is
off until you set it up on the **Music** page, under **Spotify on the robot's speaker**:

1. Make a free personal key on [Spotify's page](https://developer.spotify.com/dashboard/soloist)
   and paste it in.
2. Press **Switch on**. Your server downloads Spotify's own player for home-made devices.
3. On a phone on the same Wi-Fi as the server, open Spotify, tap the **devices** icon and pick your
   robot. That signs it in, once.

Spotify only checks the key at that last step. If it isn't right, the Music page says so then.

From then on you pick it in the Spotify app whenever you like. Pause, skip and volume in the app
work. When you talk to the robot the song waits and goes on afterwards, and a tap on its head
pauses it. It is a small speaker, so think kitchen radio, not hi-fi. The key and the sign-in stay on
your server and are left out of backups. With several robots, one of them is the Spotify speaker.

Doesn't it show up in the app? The phone and the server have to be on the same network, and a guest
Wi-Fi usually isn't.

## Reminders on your phone

**Phone alerts** sends reminders, alarms, meetings, weather warnings and messages from other
systems to your phone, by default only while no presence sensor sees anyone. Without a sensor they
are always sent. It works while the robot is switched off, too. There are two ways, and you can use both:

- **The ntfy app** (Android and iPhone) works straight away. Switch it on, install the app and
  subscribe to the secret topic on the page. The text passes through ntfy's server, unless you run
  your own.
- **Your browser's own notifications** are encrypted all the way, but browsers only allow them when
  the portal has a secure (https) address. With Tailscale, run
  `tailscale serve --bg --https=8443 http://<server>:8095` on the Tailscale machine and open the address it
  prints. Only your own Tailscale devices can. On an iPhone, add the portal to the home screen first.

A reminder has a button to be told again later. That button has to reach your server, so away from
home it needs an address that works there, such as Tailscale's.

## Keeping it quiet

Four sound modes, on **Sound & alerts**, in the bar at the top of every portal page, or by
voice ("quiet mode", "silent mode", "do not disturb", "back to normal"):

- **Normal**: speaks and plays sounds.
- **Soft**: quieter, and little things are shown instead of said.
- **Visual**: nothing out loud; alerts appear on the face and chest only.
- **Do not disturb**: holds everything back except your own timers and alarms, and tells you
  afterwards what you missed.

"Mute" and the knob's press silence it completely until you unmute it.

Night mode switches to one of these, and dims the lights, between hours you choose.

## When it says a name wrong

A voice reads a name the way its own language would. On **Voice**, under **Names and words**, add the
name and say how it sounds. There are three ways, and a play button to compare them:

- **Spelled another way.** Write it as you would for somebody who has never heard it: "Shivawn" for
  Siobhan. This is the one to try first.
- **The way of a language.** Pick the language the name comes from, such as Afrikaans or French. The
  voice gets as close as its own sounds allow: an English voice has no Afrikaans "g".
- **Exact sounds**, in the phonetic alphabet (IPA), for when neither is right.

For your own name, **How it sounds** under **Your name** on the **Brain (AI)** page does the same. Keep the
real spelling in **Your name** itself: that is what the AI reads.

The list is the same for every robot and works with every voice (a few, such as the Chinese and
Japanese ones, only take the first way). Captions, memory and the AI keep the real spelling.

## Teaching it something new

On **Things to say**, under **Your own**, give it a phrase and pick what it does: an answer, a face,
and up to ten steps, such as setting an alarm, playing music or calling the lights. **Also by itself,
at a set time** runs the same thing on the days you choose. A web address step is a call the server
makes, for example to a Home Assistant webhook.

**What it didn't understand**, on the same page, lists the sentences of this week that went wrong.
**Make a command** starts a command of your own from one.

To see why it answered the way it did, open the robot's page, then **Activity → Conversations → Why
this answer?** It shows what was heard, who answered, and which step took the time. Conversations
read like a chat: the newest is at the bottom, and that is where the list opens.

The same chat opens next to the robot: **What was said before** under its face, on its own page, on
**Virtual robot** and on **Remote**. On the small virtual robot in the corner it is the clock button.
Scroll up for earlier ones; the last 500 are kept.

## An AI on your own computer

The robot can think with an AI that runs at home instead of Claude or OpenAI. It costs nothing, needs
no key, and what you say to it stays in the house. In return it is less clever, can't look things up
on the web, and needs a computer that is on: best one with a graphics card, or a Mac with enough
memory. The small server Pico-Bot runs on is usually too slow for it.

1. **Install [Ollama](https://ollama.com) on that computer** and download a model. A model has to fit
   in the graphics card's memory with a little to spare: `ollama pull gemma4:e4b` (about 7 GB) suits
   a card with 8 to 12 GB, `ollama pull gemma4:12b` (about 8 GB) one with 12 GB or more. Very small
   models, under 3 GB, answer but muddle things up.
2. **Let other computers use it.** Ollama only answers its own computer until you say otherwise. In the
   Ollama app: **Settings → Expose Ollama to the network**. On a Linux server: `systemctl edit
   ollama.service`, add `Environment="OLLAMA_HOST=0.0.0.0:11434"` under `[Service]`, and restart it.
   There is no password on it, so do this on your home network only.
3. **Portal → Brain (AI) → Your own.** Press **Look for it**, or type the address, such as
   `http://192.168.1.20:11434`. Pick the model and press **Try it**: it says how long you will wait
   for an answer. Under 3 seconds is comfortable. A robot gives up after half a minute.
4. **Save.** Switch off **If it isn't answering, try Claude or OpenAI** if nothing may leave the house.

LM Studio works too (turn on its server and **Serve on Local Network**, port 1234), and so does
anything else that works like OpenAI's API, such as llama.cpp and vLLM. With those, set the model's
context length to 8,192 tokens or more yourself; with Ollama the robot asks for what it needs. A model
marked *runs in Ollama's cloud* is not at home, whatever computer you reach it through.

## When it wakes up for nothing

Say "that wasn't me", or mark it under **When it woke up** on the **Wake word** page. After two
false ones and three real ones it suggests a sensitivity that stops the first and keeps the second.
When both sound alike to it, a longer or more unusual wake word helps more, and it says that.

## Where things are in the portal

With more than one robot, each has settings of its own: another face, another voice, another wake
word. The pages marked **per robot** below are about one robot at a time. Its name is at the top of
the page and in the menu; tap it to switch to another robot. **Copy to**, next to the name, hands over what is on that page. Everything else is shared by all your robots.

Pages that belong together share one line in the menu, such as **Voice & hearing**: click it and it
unfolds. One line is unfolded at a time, so the menu stays short. The search at the top of the menu
(Ctrl K) finds any page or setting by name.

| Menu line | Pages in it |
| --- | --- |
| Voice & hearing | Voice, Wake word, Mic & speaker, Voice library |
| Personality & brain | Personality, Brain (AI), Quirks & habits |
| Sound & buttons | Sound & alerts, Buttons |
| Memory & stats | Memory, Stats |
| Home & calendar | Smart home, Weather & calendar, Phone alerts |
| Away & demo | Away from home, Demo mode |
| Set up a robot | Add a robot, Build & flash, Virtual robot |
| Help & repair | Help, Diagnostics, Earlier settings, USB cable |

| Page | For |
| --- | --- |
| My robots | Every robot, whether it is online, a mute for each, and an Overview to talk to it, check its parts and set up its Wi-Fi |
| Today | Timers, reminders, alarms, calendar, lists, notes; a box to type to it |
| Sound & alerts (per robot) | Volume, brightness, sound modes, night mode, what it alerts you about |
| Remote (per robot) | One screen for your phone: a talk button, a box to type in, and buttons for the rest |
| Stats | How much you talk, when, about what; your internet speed over time; badges |
| Personality (per robot) | Its character: pick one, edit one, write your own |
| Quirks & habits (per robot) | What it does unasked, and the presence sensor's behaviour |
| Brain (AI) (per robot) | Claude, OpenAI or your own AI, the model, notes for this robot, whether it calls you by name. The keys, your name and the spending limit are shared |
| Memory | What it remembers: what you told it, what it picked up while chatting, and a diary line per conversation. Facts are sorted into categories, with the date in each one marked and a switch for being reminded of it (a week before, the day before, on the day). Every line can be edited or deleted |
| Things to say | The built-in commands, a box to try a phrase, what it didn't understand this week, commands of your own with several steps or a set time |
| Face & chest (per robot) | Face theme, colours, the shape of the eyes, expressions, chest animations and editor, clock faces, whole looks, pictures, timers on its face, what's playing |
| Voice (per robot) | Listening (Whisper) and speaking (Piper) settings, the sounds when it starts and stops listening, robot effects, a shortlist to compare voices, how it says names and other words, your own voices |
| Mic & speaker (per robot) | A live level, a recording to listen back to, and the right loudness for its microphone |
| Voice library | Piper's voices on Hugging Face: listen to samples, read about each, download and remove them; a search of voices other people published |
| Wake word (per robot) | Hands-free listening, and a list of when it woke up. Give two robots in one room different words |
| Buttons (per robot) | What each press of the touch buttons does |
| Smart home | Lights, plugs, blinds, heating and scenes by voice, through Home Assistant, and which of them your robots may use |
| Weather & calendar | Place, calendar feeds, which calendar new events go in, briefing, links to other systems |
| Phone alerts | Reminders and warnings on your phone when you are out |
| Music | Spotify by voice and on the robot's own speaker, a search for radio stations, your own files (drag them in), sleep and focus sounds, a stop timer |
| Away from home | An address for when the robot leaves the house, encrypted connections, a test |
| Add a robot | Pairing |
| Build & flash | Wiring, setting up a board over the USB cable, the robot's files, the steps with Thonny |
| USB cable | What a robot on the cable is doing, in plain words; the check-up, the board tests, and a new program (Chrome or Edge) |
| Diagnostics (per robot) | A robot's health over time, crash reports, its files |
| Help | What to check for each symptom, and the board tests |
| Earlier settings | What was changed in the settings and when, with a button to undo one change |
| System | Check-up, updates, backups here and somewhere else, password, guest links, what's new |

The longest pages are in tabs. A search result or a link opens the right one by itself.

## A link for a housemate or a colleague

With a portal password set, **System, Password & guests** makes links that open **Remote** and
nothing else: no settings, no history, no other page. Choose which robots, and whether the link
stops after a day, a week or a month. Asked about your calendar, reminders, lists or memories, the
robot tells a guest that those are private, unless you allowed that for the link. **Take back** stops a
link at once. It works where the portal's address works, which is normally only on your own network.

## Moving it to another Wi-Fi

Before you move it, you can add the other network on the robot's page, under **Wi-Fi & update**.
With several robots, **Give it to every robot** there adds it to all that are switched on.

Otherwise just switch it on in the new place. When it finds no network it knows, it shows a QR
code after about a minute. Scan it with your phone (or join the network **Pico-Bot-Setup** by
hand), and a page opens where you choose the Wi-Fi and type its password. If the page doesn't
open by itself, stay on Pico-Bot-Setup and open `http://192.168.4.1`. The same page has a
**Server address** box, for when the server moved.

The robot remembers several networks. When it starts, it joins the strongest one it knows.

To change its network while it is running, open its page, **Wi-Fi & update**, and press **Look for
networks**: it lists every network it hears, with the strength. **Join** changes to one at once, and
the robot tries that one first from then on (**Let it choose the strongest** undoes that). If the
password is wrong, or your server can't be reached from that network, the robot goes back by itself
and the page says what went wrong. While it changes it is out of touch for up to a minute.

That is for moving the robot within reach of its server. To take it somewhere else while the
server stays at home (the office, a phone's hotspot), see
[Taking the robot away from home](away.md).

To show it to other people, with a show it plays by itself and your private things kept quiet, see
[Showing the robot to other people](demo.md).

## Updating the robot

Update the server first ([how](install.md#updating)). Each robot's page then shows a card with
one **Update** button and a progress bar. Or say "update yourself". On the **System** page you
can let robots update themselves at night.

An update over Wi-Fi is safe to try: the robot checks every file it fetched, runs the new version
on trial, and puts the old one back by itself if the new one won't start. The Diagnostics page
says when that happened.

A robot on version 0.7 or older needs a USB cable one last time, because updating over Wi-Fi
arrived in 0.8. In Chrome or Edge that is one button on the **USB cable** page; its card also
explains it with Thonny. The Wi-Fi settings and pairing stay.

## No hardware yet?

Open **Virtual robot** in the portal and switch it on. It is a robot in your browser: the face,
the chest lights, the arms and the voice, answering through your computer's speakers. It is
paired with the server like a real one, so faces, voices, reminders, quirks and conversation can
all be tried before the parts arrive, and it follows you around the portal in a corner while you
change things. Nothing it does is counted on the Stats page or mixed up with your real robots.

Talking to it needs your computer's microphone, and browsers only allow that on a secure (https)
page. The portal is plain http at home, so the page tells you what to do: switch on the portal's
secure address (one button; your browser will warn once about the home-made certificate), or
tell Chrome or Edge to trust the portal's address. Until then you type what you would say, and
everything else is the same.

`pico-bot sim "Desk Pal"` on the server is the older, plainer way: a pretend robot in a terminal.
