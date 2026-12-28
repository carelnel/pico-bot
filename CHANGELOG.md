# Changes

What each release brought, newest first. The portal shows the highlights of the last few under
**System → What's new**.

## 0.22.2 (2026-12-28)

Only the server changes. Robots keep the firmware they have.

### It wears the face you chose

- **The look you choose on Face & chest now stays, whatever day it is.** Until now four habits could go over it: its mood on its face, the day on its chest, the Sparkle eyes on birthdays and holidays, and the seasonal looks. On a birthday that gave you star eyes, an excited face and a cake, whatever the resting face said, and **Stop dressing up** only stopped the eyes. After this update none of them happens unless you ask for it. The festive faces in between stay away too; it still wishes you a happy birthday once.
- **One switch brings them back**: **Face & chest → Let the day change its look**, for each robot, with the habits it covers right under it. They are no longer on **Quirks & habits**. A seasonal look you picked yourself ("Always: Snow") stays on.
- **With the switch on, the previews show what the robot wears**, on every page, with what is different, why, and one button that ends all of it. The robot follows within a few seconds.
- **"Use your normal eyes"**, "go back to your default face" or "stop dressing up" does the same by voice.
- **Face & chest is the only place for its look.** The face and chest buttons on a robot's own page are gone. To make it pull a face for a moment, use **Remote**.

## 0.22.1 (2026-12-28)

Only the server changes. Robots keep the firmware they have.

- **The wiring picture can look like your own wiring.** On **Build & flash**, click a name in the picture, or the dot in the table under it, and give that wire the colour of the one you're using. Twelve usual wire colours, or any other.
- **Turn the board the way it lies on your desk**: with the USB plug at the top, bottom, left or right. The pins move along and the words stay readable, so you can count from the end you are looking at.
- Both are remembered in the browser you set them in, like the rest of that page.

## 0.23.0 (2026-12-28)

Update the server first, then each robot from its page: this needs firmware 0.23.0.

### See which parts are connected

- **What is connected**, on a robot's page under **Wi-Fi & update**: the robot checks its parts and the portal shows each one as connected, not found, or wrongly wired, with the wires to check and the pins they go to.
- **It can hear its own speaker.** An amplifier only takes sound in and has no way to say it is there. So the robot plays two tones and listens for them with its microphone. It tells the right tones from a steady beep or a hiss, which mean that a signal wire is loose or in the wrong place. When it does not hear them, it checks whether the amplifier's wires touch each other, GND or power, and (on an ESP32-S3) tries them in the other orders and says which ones are swapped.
- The microphone, the presence sensor, the knob and the touch buttons answer by themselves, and so do screens that tell which chip they have. The chest lights and the arms can't: the robot shows them to you and asks whether it worked.

### Switch a part on later, over Wi-Fi

- A robot whose program was made without a microphone and speaker, arms, chest lights or touch sensor can now be told that they are there. It restarts and uses them. Before, that took making the files again and copying them over the cable.
- It says no when another part is on one of the pins, and forgets the change when it can't start with it.

## 0.24.0 (2026-12-28)

Only the server changes. Robots keep the firmware they have.

- **Talk to the robot through your phone.** **Remote** has a **Talk to ...** button: tap it and speak into your phone, from another room if you like. It stops listening when you stop talking. The robot gives the answer itself, with its own voice, face and arms; the phone stays quiet and shows what was heard and said. The robot looks like it is listening while you speak.
- It understands everything it does when you talk to it directly. A guest link can use it too, and is answered the way a guest is.
- Browsers only give a page the microphone at a secure (https) address. Opened at the usual address, the button offers to switch on the portal's secure address and takes you to Remote there, with the same robot.

## 0.22.0 (2026-12-27)

Only the server changes. Robots keep the firmware they have.

### Your lights and devices, by voice

- **Works with Home Assistant.** "Turn on the kitchen lights", "dim the reading light to thirty percent", "close the blinds", "set the bedroom to 21 degrees", "movie night". Give the portal the address of your Home Assistant and an access token once, on the new **Smart home** page. The devices, what they are and which room they are in are found by themselves, and new ones too.
- **It picks the right one.** "The kitchen light" is every light in the kitchen, unless one is called exactly that, and "the kitchen counter light" is that one alone. "The lights" is the room the robot stands in. When two fit, it asks which one. "And the hallway", "a bit brighter" and "turn them off again" work afterwards.
- **You can ask, too**: "is the garage door open?", "which lights are on?", "how warm is it in the bedroom?".
- **You choose what it may use.** Locks, garage doors, gates, water valves and alarms start switched off, and the AI can never work them. A guest or an audience can't switch anything, unless a guest's link may use your own commands: such a link now covers the lights too, but never the locks.
- With the AI on, "it's too dark in the kitchen" works as well. The names of your devices are then sent along with the conversation; there is a switch for that.

## 0.21.0 (2026-12-27)

Only the server changes. Robots keep firmware 0.20.0.

- **Your own AI is a choice beside Claude and OpenAI.** **Brain (AI) → Your own** takes the address of a computer that runs Ollama, LM Studio, llama.cpp or anything else that works like OpenAI's API. It lists the models that computer has, with their size, and **Try it** asks a real question and says how long you would wait for the answer. It is free, needs no key, and with **try Claude or OpenAI** off, what you say to the AI never leaves your home. Each robot can have its own choice and model.
- Before, this was an address field that only showed once you had picked OpenAI, and newer models often didn't work with it. **Ollama is now asked in its own way**: the model has room for the robot's whole set of instructions (Ollama reads 4,096 tokens by itself on most computers and drops the rest), and it answers at once instead of thinking out loud first. One small model went from 68 seconds and no answer to about 5 seconds and a good one.
- The model stays loaded for half an hour after an answer, and starts loading as soon as you begin to talk.
- If Claude or OpenAI can't be reached, your own AI can step in, and the other way round. The daily spending limit doesn't stop your own AI, because it costs nothing.
- When that computer is off, the robot says so instead of blaming the internet. The check-up on **System** notices it too, and a model that is no longer there.
- **An address you had filled in under OpenAI moves over by itself**, with its model and key.
- A server that asks for a key now has a key of its own. Your OpenAI key is no longer sent to it.

## 0.20.1 (2026-12-26)

Only the server changes. Robots keep firmware 0.20.0.

- **Scroll back through everything you and the robot said, next to the robot.** **What was said before** under its face opens the conversation as a chat: beside the robot on a computer, under its face on a phone. It is on **Virtual robot**, on a robot's own page and on **Remote**; on the small virtual robot in the corner it is the clock button. With the virtual robot, what is being said appears in it at once.
- Scroll up and it fetches earlier ones, as far back as they are kept (the last 500). Before, **Activity → Conversations** stopped at 50. Searching, putting a misheard sentence right and "Why this answer?" work in all of these places.
- On **Virtual robot**, the Talk button and the box to type in stay in view on a laptop screen while you scroll the rest of the page.
- **A shorter menu.** Pages that belong together now share one line that unfolds when you click it, such as **Voice & hearing** or **Help & repair**, so the menu is about half as long and fits on the screen. The page you are on unfolds its own line, and only one is unfolded at a time. **Music** moved up to the everyday pages. The phone's **More** list works the same way. Every page kept its name and address.

## 0.20.0 (2026-12-26)

Update the server first, then each robot from its page: the listening tones and the drawings on its face need firmware 0.20.0. Everything else works at once, and the virtual robot has all of it.

### Hear when it listens

- **You can hear when it listens**, like on a two-way radio: two rising notes when it starts, two the same when it heard you, and two falling ones when nobody spoke and it stopped. In a conversation the first one sounds after every answer, when it is your turn again. **Voice → Listening tones** has five sets of sounds, a loudness, and a switch for each of the three. Silent while the robot is muted, on do not disturb or in a quiet hour.
- When nobody spoke, that last tone takes the place of "I didn't catch that". It still says so when it heard a voice but no words, and when you switch the tone off.
- With the wake word on, the robot shows that it is thinking as soon as you stop talking, not only once your words have been read.

### Drawings with its answers

- **Drawings with its answers.** A die tumbles across its face, a coin spins and lands, and the magic eight ball floats up its answer. Rock paper scissors shows its hand, guess the number an arrow up or down, "pick a number" rolls its digits, and the quiz your score.
- **Things you ask get one too**: a calendar for the days until Christmas, the sun on its path for sunrise and sunset, tonight's moon (the right way round for where you live), a clock for the time in Tokyo and a glass that fills up as you count your water. An alarm that goes off is a ringing alarm clock.
- "Stop the music in 30 minutes" shows the time left for a moment, and again when you ask. It doesn't stay, because it is there to fall asleep with.
- **Face & chest → Looks & pictures → Drawings with its answers** shows them all, and turns them off. Each robot has its own switch.

### Spotify on its own speaker

- **Spotify on the robot's own speaker.** Your robot can now be in the Spotify app's list of devices: pick it there and the music comes out of it. The server runs Spotify's own player for home-made devices (Spotify Soloist) for this. It needs Premium, a free personal key from Spotify and a server on Debian 13 or Ubuntu 24.04 (Debian 12 is too old for Spotify's player), and it is off until you set it up on the **Music** page. The song waits while you talk to the robot. Works with the firmware the robot has.

### Talking and reading back

- **Answers no longer lose the names in them.** The AI writes titles in italics, and the robot took anything in italics for an action to act out, like *waves*, and left it out: ask for a book and you got its rating and release date without its title. Now only real actions are left out. A year at the end of a sentence, a title that is a link and a "#1" are said too, and the AI is told to put the name first and keep figures to one or two.
- **Conversations read like a chat.** Under **Activity** on a robot's page the oldest is now at the top and the newest at the bottom, and the list opens at the newest. Before, the newest question came first with its answer below it, so it read in neither direction. **Talk to it** on the **Brain** page now scrolls along with the answers too.

## 0.19.0 (2026-12-26)

One release for a long list of ideas. Update the server first, then each robot from its page: conversations, answers as text on its face, eye sliders, pictures, songs and timers on its face, and your own clock face need firmware 0.19.0. Everything else works at once. Your settings and memories come along by themselves.

### Talking with it

- **Conversations: it listens again after every answer.** Tap the right button (or the virtual robot's **Talk**) twice, call the robot by its wake word, or say "let's talk", and you can go back and forth without touching it. It is over when you say nothing for 8 seconds, say "that's all", or press a button while it listens. A single tap still asks one thing, and still at once.
- How long it waits for you is a new setting on the **Brain** page (4 to 20 seconds). Whether the wake word starts a conversation or asks one question is on the **Wake word** page.
- **Games go on by themselves on the virtual robot.** It asked the next question, then did not listen, so twenty questions needed a click on **Talk** every time.
- A right button left the way it came gets the double tap. One you set up yourself stays as it is.

### It knows about itself

- **It knows about itself.** Ask for its version, its IP address, which Wi-Fi it is on or where the portal is, in your own words. Until now only a few exact sentences about its version worked; anything else went to the AI, which knew nothing about the robot and could go and search the web for it. The AI is now given these facts with every question and told not to look them up. The virtual robot says that it is virtual and runs what the server runs.
- **Those facts in big letters on its face.** While it says its version, address, Wi-Fi name or the portal's address, the same thing stands on its screen, and for a few seconds longer (twelve for an address, so you can type it over). Ordinary conversation never has text. **Brain (AI) → Conversation → Shows text on its face**, for each robot: never, facts about itself (as it comes), or figures too, for an answer that is one number, such as the height of a mountain or a sum. On the robot this needs the new firmware; the virtual robot has it at once.
- In demo mode it neither says nor shows its address, its Wi-Fi's name or the portal's address.
- In a conversation the text stays up for its time while it listens on.

### Memory, dates and your day

- **A memory that sorts itself.** Every fact gets a category by itself: people and pets, special dates, plans and events, likes and dislikes, work, home, and other things. The **Memory** page groups them, the AI sees them sorted, and "What do you know about my work?" reads one category back. Facts from before are sorted too, and the birthdays the robot kept apart are now facts like any other.
- **It knows the dates in what you told it.** "What happens in August?", "Anything on the 14th?" and "Any birthdays coming up?" are answered from your own life: every birthday, anniversary and plan in its memory for those days, then your calendar and reminders. Before, the AI could take it for a question about history. The Memory page marks the date in each fact and says when it comes round next.
- **It brings dates up by itself:** a week before, the day before and on the day. Birthdays, anniversaries and coming events are switched on automatically, history isn't, and every fact has a switch. With several robots one of them says it. It waits for do not disturb and for somebody to be there, keeps quiet in a demo, and says it once more if nobody answered. The Memory page ticks off what it told you and whether you were there for it.
- **The first hello of the day has it all.** The morning briefing includes the dates from its memory. When your first hello comes later in the day, it tells you those dates and what is left in your calendar and reminders.
- **Reminders from your memories** are listed under your own reminders on the **Today** page, with the same switch as on the Memory page.
- **Tap a reminder or an alarm to change it:** its words, day, time and how often it comes back.
- **Build your own briefing.** On **Weather & calendar**, choose what is in it and in which order, with another list for weekends if you like: weather, dates, your countdown, calendar, reminders, habits, the to-do list and headlines. What you had switched off stays off.
- **Headlines from sites you pick.** Type a site's address and the server finds its news feed. "What's in the news?" reads the newest.
- **Habits with streaks.** "Ask me every day at six if I did my exercises." It asks, takes a yes or a no, counts the days in a row and celebrates the big ones. The new **Habits** card on the Today page shows the last two weeks, and a tap puts a day right.
- **Reminders follow you.** With presence sensors, reminders and meetings go off on the robot that sees you and not in empty rooms. A timer also rings where it was set, and alarms stay where they are. One switch on **Weather & calendar** turns it off.
- **"7:15 every weekday", typed on the Today page, is 7:15.** The time was missed when it had a colon, and the alarm was set for nine.

### Calendar, lists, sounds and your phone

- **Move or cancel events by voice.** "Move lunch with Sam to three", "push my next meeting back half an hour", "cancel the dentist". It asks when two events fit, and "undo that" puts the last change back. Works for the robot's own calendar and for a CalDAV calendar. Calendars added as a link can only be read, and events that repeat are left alone. The **Today** page has a pencil next to events in the robot's own calendar.
- **Lists with your own names.** "Make a packing list", or just "add sunscreen to the packing list". Rename, delete and undo by voice or on the **Today** page.
- **Sleep and focus sounds.** Rain, the sea, a fan or white noise on the robot's own speaker, by voice or on the **Music** page. They go on after you ask it something.
- **"Stop in 30 minutes"** for whatever is playing: sounds, radio, your own files or Spotify. "Play some jazz for an hour" and "turn the music off at eleven" work too.
- **Reminders on your phone.** The new **Phone alerts** page sends reminders, alarms, meetings and more to your phone, when no presence sensor sees anyone or always. Through the free ntfy app, or as your browser's own notifications when the portal has an https address.
- **Warnings about strong wind and strong sun**, next to rain, heat and frost, under **Weather & calendar → What it does with them**. Wind is on (gusts from 60 km/h), the UV index is off until you switch it on.
- **Dates from its memory reach your phone too** when no robot is on or nobody is near one, with a **Got it** button. The robot says it once more when you are back. Habits ask on your phone with a **Yes** button.

### Voices and your own commands

- **A shortlist of voices.** Press the star next to a voice, on the **Voice** page or in the **Voice library**, and it joins the **Shortlist**. **Play all** lets them say the same sentence one after another, each as you kept it or all with the robot's own effects. **Keep how it sounds now** saves a voice together with its effects and speed under a name, one tap to go back to.
- **Your own commands can do several things.** Under **Things to say → Your own** a phrase now has a list of steps, picked from a menu: brightness, volume, sound mode, an alarm, a timer, music, web addresses (more than one), anything it already knows how to answer, going to sleep. "Good night", "Good morning", "Movie time" and "Start work" are there to start from. Commands you made before keep working; their web address is now their first step.
- **And run at a set time.** Switch on **Also by itself, at a set time** and pick the days. **Sound & alerts** has a line for how these may reach you ("Your own commands").
- **What it didn't understand.** A new list on **Things to say**: sentences of the last seven days that nothing could answer, that the AI was lost on, or that you had to say again. **Make a command** turns one into a command of your own.
- **When it woke up.** The **Wake word** page lists every time the wake word fired, how sure it was and what was said after it. Mark the false ones there, or say "that wasn't me", and it suggests a better sensitivity, or says so when the slider can't help. The list starts empty.
- **Why this answer?** Under each conversation on a robot's page: what it heard, whether a command, your own command or the AI answered, and which step took the time. Conversations from before this don't have it.

### Several robots

- **Rooms.** Give each robot a room on its overview, picked from a list or with a name of your own. **My robots** then has a row for each room, and one for all of them, to mute, dim, play music or put to sleep. Or say it: "mute the kitchen", "play some jazz in the lounge", "you live in the study".
- **Announcements.** "Tell the kitchen that dinner is ready", "tell everyone it's time to go", or the new **Announce** card on Remote. Each robot follows its own sound settings, so one on do not disturb stays quiet, and you see which ones said it.
- **Update every robot with one button.** **Update all** on My robots, or "update all robots". One that is switched off does it when it is back on, within two weeks.
- **Robots that chat with each other.** "Talk to each other", or **Let them talk to each other** on Games & stories: a short, silly exchange between two robots, each in its own voice and character, about something you pick if you like. The AI writes a new one each time; without an AI there are ten to choose from. A touch, a button or "stop" ends it.

### Its face

- **Fine-tune the eyes.** Sliders for size, spacing and roundness, on top of any theme, on **Face & chest**. They stay when you change theme.
- **Whole looks.** Keep the face, chest and clock together under a name ("Work", "Evening") and change into it with a tap on **Face & chest** or **Remote**, by saying "switch to your evening look", with a touch button, or by itself at a time of day. A change you make by hand stays until the next planned one. Looks work on every robot, and leave alone how a robot is built.
- **A clock face of your own.** **Face & chest → Clock or weather while resting → Your own**: choose the dial, the hands, the numbers, the seconds, the colours, and what stands above and below the middle (the date, the time in digits, the weather, a word of your own).
- **A picture on its face.** Add a logo or a photo, move and zoom it inside the circle, and the robot shows it on its whole screen: until you take it away, or for a while. "Show the logo" works too. Pick one on **Demo mode** and it is part of the show, also without a connection.
- **What's playing, on its face.** The song and who it is by, with a ring that fills up as the song goes on: when a song starts, for the whole song, or never. For music the robot plays, for Spotify it was asked to play and, if you like, for Spotify you started yourself. "What's playing?" shows it as well.
- **The stopwatch ticks on its face.** Say "start the stopwatch" and the seconds count up on its round screen, with a hand that jumps every second and a ring that fills up each minute. "How long has it been?" says it and lets it run on. "Stop the stopwatch" leaves the time in big letters for a moment.
- **So do timers and focus sessions.** A timer shows its name and the time left, with a ring that runs out and digits that blink in the last ten seconds. A focus session shows the round you are in, its break a steaming cup, and it says so when it is on hold. With several timers you see the one that ends first.
- **Counting and breathing along are on its face too**, next to the ones on its chest: big numbers, and a circle that grows while you breathe in.
- A tap on its head brings its eyes back while the timer runs on. Ask how long is left to see it again. When it has something to say its eyes come first, and then the timer is back.
- **Face & chest → Looks & pictures → Timers and the stopwatch**: as long as they run, for a moment, or never. Each robot has its own.

### Setting up a robot

- **Set up a board from the browser.** On **Build & flash**, plug the board in and press **Set up the board**: the portal puts on the right MicroPython (it knows the plain one can't use the FireBeetle's big memory), copies the robot's files, checks each one, starts the robot and offers to pair it. No Thonny. It works in Chrome and Edge on a computer, over the portal's secure address, which the page helps you open. A robot that is already on the board is recognised and keeps what you choose. On a Pico the MicroPython file still goes on by hand. The steps with Thonny stay on the page.
- **See what a robot is doing over the cable.** The new **USB cable** page shows what a robot says while it starts, how far it got (Wi-Fi, server, paired), and explains what holds it up: a wrong Wi-Fi password, a missing file, weak power, a wire on the wrong pin. The check-up and the board tests run there with buttons to answer their questions, and a robot that is too old to update over Wi-Fi gets its new program there.
- **A microphone and speaker helper.** The new **Mic & speaker** page shows a live level while the robot listens, plays the recording back in the browser or on the robot, and sets the right loudness with one button. That number used to sit in `config.py`; the one there still counts until you set one here. The robot needs its next update for it.
- The robot prints a line for each step between power-on and paired.
- The address Build & flash suggests for the server is right when the portal is open on its secure address.

### Less to type

Where the robot or the server knows the answer, you pick it from a list.

- **Pick the Wi-Fi when you build a robot, and the hotspot for a demo.** **Build & flash** and **Demo mode** list the networks a robot you already have can hear, with their strength. Typing a name still works, and is the only way for your first robot.
- **A new Wi-Fi for every robot at once.** On a robot's page, adding a network has a switch **Give it to every robot**. Robots that are off or too old are named, so you know which to do later.
- **Find a radio station by name** on the **Music** page, listen to it first, and add it. The search uses the free directory radio-browser.info; only the words you type are sent there.
- **Drag songs into the Music page**, or a whole folder as an album. They never replace a file that is there, and only songs added this way can be removed there.
- **Spotify's sign-in finishes by itself** when the portal's secure address is on. Without it, the old way of copying an address still works.
- **Correct a misheard word where it happened.** On a robot's page, tap a sentence under **Conversations** and type what you said. It remembers just the part it got wrong.
- **The list of AI models is asked from your own account**, so a new model is there the day you can use it. For an AI server of your own, **Look for it** finds Ollama and LM Studio on the server and on the computer you are using.
- **Weather for where you are.** **Use where I am** asks your browser. Browsers only allow that on the portal's secure address. The place is kept to about a kilometre.
- **Pick your calendar from a list.** Choose iCloud, Fastmail or another service, sign in with an app password, and choose the calendar new events go in.
- **Only pins that are free.** Where a part's pin is chosen, the list leaves out pins the board needs and says what is on the others. A robot on the new firmware tells the portal which pins it uses.
- **Plain words on the robot's page.** The Wi-Fi signal reads "strong" or "weak", and memory is only mentioned when it runs low. The exact figures are on **Diagnostics**.
- Fixed: a speed test started in the portal was spoken out loud on do not disturb. If you ask the robot itself, it still answers.
- Fixed: the limit of 20 speed tests a day counted only the ones that worked.
- Fixed: **Stats** counted what an audience said during a demo.

### Your portal

- **Earlier settings.** A new page lists what was changed and when, from what to what, with an undo for each change. Old keys and passwords are never kept, only that they changed.
- **Backups somewhere else.** Each day's backup is copied to a network drive, a cloud folder (WebDAV: Nextcloud, Koofr, a Synology NAS) or a disk on the server, locked with a password if you like. If copies fail for two days, Diagnostics says so.
- **Put back only a part of a backup:** the lists, the reminders, the settings and so on, each with a tick.
- **Guest links.** With a portal password set, a link opens Remote and nothing else, for the robots you pick and for a day, a week, a month or until you take it back. A guest gets no answers about your calendar, lists or memories unless you allow it, and can't change its look, see your pictures or reach your other settings.
- **Your internet speed over time** on **Stats**, with tests that run by themselves up to four times a day.
- **Shorter pages.** Face & chest, Things to say and System have tabs.
- For copies to a network drive or a disk under `/mnt`, run `pico-bot update --force` once on the server after this update: the program that does it is installed by the new installer, and the first update still runs the old one.

Tried with the real firmware on a PC, pretend robots and the virtual robot. Not tried yet: a real board (setting one up from the browser ran against a pretend chip and a real MicroPython on a PC), real presence sensors, a real network drive, a real CalDAV calendar, Spotify's sign-in over the secure address and real phone notifications.

## 0.18.0 (2026-12-26)

Silence ends a question, not a timer. Update the server first, then each robot from its page: the new listening needs firmware 0.18.0.

- **It listens until you stop talking.** The limit on a question (5 seconds for the talk button, 8 after the wake word) is gone. Silence ends it, and the longest it listens at all is a safety net for a room that never goes quiet: 30 seconds unless you change it, up to 2 minutes, on the **Voice** page under **Hearing**. One setting for the talk button and the wake word. A press after which nobody says anything is given up on after 8 seconds.
- **How long a pause counts as finished.** New on the **Voice** page: **Waits … s of silence before it answers**, from 0.6 to 3 seconds (1 second until you change it), for each robot. Longer if you pause to think and it cuts in; every tenth here is a tenth later that it answers.
- **Stopping at silence works on the encrypted connection and away from home too.** Until now the robot only stopped early over the plain connection at home; encrypted, it listened for the whole length every time. The recording is now sent in pieces that simply end, and the robot ends it at the first sign of an answer.
- **The virtual robot stops at silence as well.** A click on **Talk** used to record the full length. It now sends the recording while it is made and stops when the server has heard the end.
- A robot on older firmware keeps recording the fixed length it always did (5 seconds unless you had changed it) until it is updated.
- Someone who pauses often no longer makes the answer wait: only one early reading of the recording runs at a time.
- Not tried on a real board yet: the firmware side ran on the bench (the real firmware under MicroPython on a PC, plain, encrypted and through a stand-in for Tailscale Funnel).
- **A robot in a shared room can skip your name.** **Brain (AI) → Personality → Calls you by your name** is a switch for each robot, on unless you change it. Off, lines said to somebody use the personality's own word ("friend", "boss") and the AI is told it can't tell who is talking. A robot in demo mode does the same.
- **Voice library: the voices on the server, sorted by where they came from.** "On this server" now has tabs and headings for **Piper's collection**, **From Hugging Face** and **Added by you** (uploaded, or fetched from a link), each with a count, and a box to find a voice by name. A Hugging Face voice shows who published it, its language and its speakers, and opens its publisher's page when clicked.
- **A voice whose file is only called "model" is named after its repository.** One downloaded earlier (shown as "model-by-…") keeps its file but is listed under its repository's name, also on the **Voice** page.
- A voice somebody published that has the same name as one of Piper's is no longer listed as Piper's.
- **Names said right.** On the **Voice** page, under **Names and words**, tell the robot how a name or any other word sounds: spelled another way ("Shivawn" for Siobhan), read the way another language reads it (Afrikaans, Dutch, French and more), or as exact sounds. A play button lets you hear each one before saving. It works with every voice and for every robot, and needs nothing new on the robot. Captions and memory keep the real spelling. For your own name there is a **How it sounds** box right under **Your name** on the **Brain (AI)** page.

## 0.17.0 (2026-12-26)

The robot's Wi-Fi, from the portal. Update the server first, then each robot from its page.

- **Pick the network.** The robot's page, under **Wi-Fi & update**, has a **Join** button for every network. The robot changes to it at once and tries it first from then on. When the password is wrong, the network is out of range, or this server can't be reached from it, the robot goes back to the best of the others and the page says why. A password that didn't work isn't kept.
- **See what is around.** **Look for networks** lists every network the robot hears with its strength, known or not, and keeps the list up to date for a minute.
- **The strongest at power-on.** Until now the robot first tried the network it was on last. Now it looks around first, during the power-on show, and joins the strongest one it knows, or the one you picked.
- **The strongest access point.** With several access points under one name, it took the first one it came across. Now it takes the strongest, and the page offers to move it when a stronger one is in range.
- **A Wi-Fi without the server.** When the server doesn't answer on the network the robot is on, it tries the other networks it knows, and remembers to use that one last.

## 0.16.2 (2026-12-25)

The speed test on the robot's face. Update the server first, then each robot from its page.

- **The dial stays from the download into the upload.** The robot's resting look changes by itself (its mood, the hour); when that happened during a test, the resting face flashed up in the middle.
- **The chest keeps its arrows.** For the same reason the chest could show its resting animation during the upload instead of the upward arrows.

## 0.16.1 (2026-12-25)

The speed test on the robot's face. Update the server first, then each robot from its page.

- **The upload shows on the dial.** Against the real test service it could stay at 0.0 for the whole upload, with a result that was too low. This was fixed on the server in 0.16.0.
- **The ping is on the dial too,** for a moment, before the download starts. A robot needs firmware 0.16.1 for that; 0.16.0 did not offer it to robots, this version does.

## 0.16.0 (2026-12-25)

Every robot has settings of its own. Only the server changes; robots on 0.15.0 need no update, and
each one keeps exactly what it had.

- **One place for each setting.** Until now a setting was either on a page for all robots or in a short "Just for this robot" list on the robot's own page. Now the settings pages are about one robot: **Face & chest**, **Voice**, **Wake word**, **Personality**, **Brain (AI)**, **Quirks & habits**, **Sound & alerts**, **Buttons** and **Diagnostics**. The menu and the top of each page name that robot, and a tap on the name switches to another. Unsaved changes are asked about first. **Remote** and **Games & stories** work the same way.
- **Shared by all robots** is a group of its own in the menu: weather and calendar, music, memory, things to say, the voice library, away from home, demo mode. On a robot's page the few things that are shared (AI keys and costs, the Whisper model, the time zone, your own drawings and voices, your name and birthday, how long a snooze is) carry a mark that says so.
- **Copy to another robot**, on every settings page: what is on that page, for the robots you tick. A new robot can start with the settings of one you have. How a robot is built (its kind of chest lights, which way they are turned, its arms) is never copied.
- **My robots** has a mute on each robot, one for all of them, and the sound mode of each. A robot's own page is now its **Overview**: what it is doing, playing with it, Wi-Fi and updates, history, and the way to its settings.
- By voice too: "mute", "louder", "do not disturb for an hour" and "switch to Grumble" change the robot you say them to. A focus session quiets the robot that keeps the time, not the others.
- A robot has one name: what you call it in the portal is what it calls itself.
- A personality that brings its own voice or effects can be used without them, with a switch on **Voice**. Choosing a voice by hand does the same.
- Your own systems: `POST /api/sound` and `PUT /api/settings/<section>` take a robot (`robot` in the body, `?robot=` in the address). Without one they set every robot, as before.
- **Sunrise before an alarm** moved from Weather & calendar to **Sound & alerts**, because it is something one robot does.

## 0.15.0 (2026-12-25)

Three touch buttons. Update the server first, then each robot from its page.

- **Touch buttons on the base.** Three TTP223 pads, each telling a tap, a double tap, a triple tap and a long press apart. The new **Buttons** page sets what each press does: one of some forty actions (the weather, your next event, a timer, a focus session, a speed test, a joke...), one of your own commands, or any sentence you could say to the robot. A Try button does it on the spot.
- **Tap to talk.** Out of the box the right button makes it listen, without the wake word. It has no double or triple tap, so it reacts at once instead of waiting to see if another tap follows. Tap it again to say "that's all"; hold it to mute. The left button is for looking things up (weather, time, speed test, the day ahead), the center one for your day (next event, today's calendar, a joke, a focus session).
- Any button hushes the robot while it speaks, stops an alarm that rings and ends its show. A question asked while the server is out of reach is dropped with a puzzled look, not answered minutes later.
- **Build & flash** has the wiring: IO43, IO44 and IO0 on a FireBeetle 2, all of which can be changed. The button on IO0 works beside BOOT and has to rest high, or the board would not start; the portal refuses the combination that would not work. On a running robot the pins are set on its own page.
- The virtual robot has the buttons too, the self-test and board test 8 check them, and the *touch* webhook says which button was pressed and how.
- Fixed: the wiring picture on **Build & flash** broke when a presence sensor or a volume knob was switched on.

## 0.14.0 (2026-12-25)

A voice library, and a round of refining: the portal on a phone, how the robot itself runs, and
faults found where the newest features meet. Update the server first, then each robot from its page.

- **A voice library.** A new page, **Voice library**, shows the 190 voices the Piper project keeps on Hugging Face: language, accent, size, number of speakers, and what each voice's card says about whose recordings it learned from and under what licence. Every voice has a recorded sample, and every speaker of a voice with several, which plays without downloading anything. A download runs in the background with a progress bar and can be stopped; the page shows what is on the server, how much room the voices take and how much disk is left, and removes the ones you don't use.
- **Voices other people published.** The same page searches the Piper voices that anybody has put on Hugging Face (an Australian accent, languages Piper has none for, characters). Nobody checks those, so the server does: it fetches only the voice's two files at the exact version it showed you, checks the settings file, reads the model file through and throws it away unless it is a plain Piper voice that needs nothing else from the server. A voice Hugging Face's own scan has flagged is not downloaded. Their descriptions are shown as plain text. The licence shown is the publisher's own choice, and the page says so.
- The model file of a voice you upload, or fetch from a link, is read through in the same way before it is kept.
- The **Voice** page now lists the voices on the server and sends you to the library for more. Pressing play there no longer downloads a voice you only wanted to hear.
- Piper's voice list is refreshed once a day again (it was only read once per start), and when the server is offline it is asked for again after five minutes rather than a day.

On a phone:

- **The picture of the robot is the robot.** Home, the robot in the browser and **Remote** now draw what each robot really shows: its dressed-up face, its seasonal look, its resting clock with the weather, its own chest. Remote keeps a small live robot and a Stop button at the top while you scroll, and shows what you sent at once.
- **A preview that follows you.** On **Face & chest** the preview shrinks into the top corner once its card has scrolled away, so a change far down the page can still be seen.
- **Readable at 360 pixels.** Text beside a button no longer folds into one-word columns, option rows wrap evenly, switches are easier to hit, and charts are drawn at the width they are shown at, so their labels can be read.
- **Things to say** is shorter on a phone (a card opens on a tap), and every example answer reads the way the robot would say it.

How the robot runs (firmware 0.14.0):

- **On the Wi-Fi sooner.** The radio starts joining the network it was on last time before the power-on show, instead of after it.
- **No standing still on a weak connection.** While sound is on its way the face keeps moving and the talk button still stops it; sound that stops arriving is given up on in seconds instead of half a minute, and what was said counts as said. Music and radio no longer hold the robot still when the station pauses.
- **A wake word connection that died without a word** is noticed after five seconds, and a press of the talk button at that moment still counts.
- **Weeks without a restart.** Timers that outlive the chip's own clock (12 days) no longer misfire, and the time it has been running is counted properly.
- **Lighter check-ins**, a touch sensor that is not plugged in no longer makes the robot sluggish, and the speed test gives its memory back.

Fixed on the server:

- A reminder, an alert or a speed test result could reach the robot a moment before its voice, and was then shown in silence.
- A story or a show step whose voice takes long to make no longer makes the robot think the server is gone.
- The robot in the browser, while its page is closed, no longer collects the house's reminders and alerts as "missed", and what is told to it alone no longer sets off webhooks.
- In a demo that keeps memories private, the diary no longer gets a line about what the room said, and a demo ends when it is switched off even if the robot is out of reach.
- A speed test no longer stays on "running" when its robot is removed half-way.
- Diagnostics no longer counts a long answer or a story as late check-ins.
- Signing in at the portal's secure address no longer locks you out of the plain one.

Where the four met:

- **In a demo, it no longer counts down to birthdays.** "How long until Sam's birthday?" or "until my birthday?" told the room the date. With memories kept private it now declines, as it does for the calendar; Christmas, Friday and the robot's own birthday still work.

Not yet tried on a real board: see the pull request.

## 0.13.1 (2026-12-25)

Update the server first, then each robot from its page.

- **Answers about two seconds sooner.** The robot no longer records a fixed five seconds. The server listens while the recording arrives, starts on the answer once you have been quiet for a second, and tells the robot to stop recording (firmware 0.13.1; older firmware records to the end but is still answered earlier). Whisper starts reading half-way through the closing pause, and Whisper and the voice are loaded before the first question. From the last word to the first sound: 4.1 s before, about 1.7 s now (measured on real recordings, not on a real robot).
- **Hears real speech better.** Better Whisper settings at the same speed, faint recordings turned up before reading, cleaner resampling, and English-only models (`base.en`, `small.en`) on the Voice page. The measurements are in `docs/speech-measurements.md`.
- **The portal shows the face the robot is really wearing.** The "Dresses up" habit has put the Sparkle face on for birthdays and holidays since 0.6, while the portal went on showing the face you chose, which looked like a fault. The robot's page and **Face & chest** now show the dressed-up face, say why, and have a **Stop dressing up** button.
- **Steady eyes.** A switch under **Face & chest → Expressions** for a plainer, more robotic look: the eyes keep their exact shape (no leaning toward where they look, no breathing).

## 0.13.0 (2026-12-25)

Six strands of work in one release, tested together. Update the server first, then each robot from
its page: the firmware has new files, and the new things wait for a robot that says it has them.

- **A livelier robot.** One animator, written once for the portal's picture and once for the board and compared step by step, moves the face in milliseconds instead of frames. The mouth, the chest's bars and (now and then) an arm follow the voice. There are fourteen reactions (a pat, hooray, a shrug, a yawn), eye moves for yes and no, and seasonal looks that follow the calendar. Settings under **Face & chest → Coming alive**.
- **Games and skills.** Twenty questions in both directions (it learns what it could not guess), twelve stories it acts out scene by scene with its face, arms and chest, stories of your own, quiz topics, focus rounds with breaks and stretches, and web look-ups for questions about today's world (with an AI key; about a cent a search; a switch on the Brain page). Page **Games & stories**.
- **Demo mode.** A show the robot plays by itself, with or without the server. In front of guests it keeps your calendar, reminders, lists, memories and messages to itself and holds their alerts until afterwards. On a weak hotspot it stays calm instead of showing Wi-Fi errors. **Ready to demo?** checks each robot. Demo mode can switch itself on whenever a robot is away from home.
- **A virtual robot** in a browser tab: a paired robot like any other, with the page as its body, for trying things before the parts arrive. With a microphone it needs the portal's optional secure address (https on port 8099); otherwise you type to it. It is left out of stats, health watches and updates.
- **Internet speed test.** "Run a speed test", or the card on the home page: the server measures its own line with Measurement Lab and the robot shows a dial, then says the result. Switched on once, after reading what the service publishes.
- **Away from home, hardened.** A robot on a Wi-Fi that is not home says nothing to anybody until the server has proved itself, also when the Wi-Fi changes under it. The robots' door gives a caller that is not a paired robot twenty seconds and one of 128 places, so silent connections can no longer lock robots out. A removed robot's wake word connection is closed.
- **Speech on a fresh install** works again: PyAV is kept below version 19, which faster-whisper cannot open recordings with.

Where the six met, and what was changed so they work together:

- The speed test's dial is now let through the robots' door, so it shows when the robot is away or encrypted at home.
- A reaction no longer takes the face back from the dial or from the show, and the robot's own fidgets wait while the dial is up.
- The virtual robot does what firmware 0.13 does: reactions, eye moves, a talking mouth, seasonal looks, story scenes on its chest, the show and the speed dial. Its secret opens nothing at the robots' door.
- In a demo that keeps memories private, twenty questions learns nothing from the room.
- **Ready to demo?** treats the virtual robot as a place to rehearse, not as a robot that travels.
- A robot is no longer shown as offline while it speaks a long answer (it cannot check in while its voice plays), so the show, the speed test and **Try it now** are not refused just after one.

Not yet tried on a real board: see the pull request.

## 0.12.0 (2026-12-24)

The robot can leave the house, and its connection can be encrypted. Nothing changes until it is
switched on under **Connections → Away from home**. Update the server first, then each robot.

- **An away address.** Point Tailscale Funnel (or any HTTPS tunnel) at the server's new robots' door and save the address in the portal. A robot tries home first, uses the away address when home can't be reached, and returns to the home connection by itself, checking once a minute. It works on any Wi-Fi that needs only a password, and on a phone's hotspot (2.4 GHz); Wi-Fi with a sign-in page won't work.
- **Encrypted connections in the firmware**, with the certificate checked: check-ins, speech, music, updates, rescue mode and the wake word. Away is always encrypted. **Encrypt at home too** is a switch, off as it comes: your Wi-Fi's own password already encrypts the air, and encryption costs the robot a second or so per connection. A robot that can't manage it falls back to the plain connection and says so on Diagnostics.
- **The robots' door**: a second port (8098, `DOOR_PORT`) with a certificate of the server's own. It has the robot's routes and nothing else, and only for robots that are already paired; pairing a new robot is done at home. The portal's own port refuses whatever arrives through Funnel, so a tunnel pointed at the wrong port opens nothing.
- **A test** on the page tries the address the way a robot would (reachable, leads to this server, certificate a robot accepts, wake word connection passes, portal not exposed), and **Try it now** makes a robot use the away address for five minutes while still at home.
- The wake word travels through the same door while away (a steady stream, about 115 MB an hour on phone data; a switch turns it off for away only).
- Before a robot sends its secret to a server on a Wi-Fi it doesn't know, it asks that server to prove it is its own. A server found at a strange Wi-Fi no longer replaces the saved home address.
- Robots on older firmware are untouched: the plain connection and port 8097 stay as they were.
- New checks: `scripts/away-check.mjs` runs the real firmware against the built server through a stand-in for Funnel (home, away, a stranger at the home address, back home, encrypted at home).

Not yet tried on a real board or a real Funnel: see the pull request.

## 0.11.0 (2026-12-23)

Five strands of work in one release. Robots on 0.8 or later fetch it over Wi-Fi from their page;
an older robot needs the cable once (its page walks you through it). Update the server first.

Conversation:

- It copes with misheard words ("set a time or for to minutes"), several requests in one sentence, and follow-ups such as "make it five", "cancel that" and "and tomorrow?". You can list your own corrections on the AI page.
- AI answers are streamed and spoken sentence by sentence. The talk button, a touch or a push on the knob stops it mid-sentence; the rest of the answer is dropped and the history keeps what was actually said. A reminder or alarm that was waiting its turn is still said.
- After it asks a question it listens again; if nobody answers it lets the matter rest.
- A **Memory** page: what you told it, what it picked up, and a diary line per chat. Every line can be changed or deleted.
- Tokens and an estimated cost per day, with an optional daily limit. OpenAI uses the Responses API; Ollama and LM Studio work through an address field.
- When the AI can't be reached it says so in character and says what still works.

The robot:

- Wi-Fi updates check every file (length, SHA-256, and that it parses), run the new version on trial and put the old one back if it will not start.
- Rescue mode after three crashes in a row: no face, no sound, only Wi-Fi, **Update it** and **Restart**.
- A part that will not start is left out instead of stopping the robot; damaged settings are set aside; arms no longer jump at power-on.
- `checkup.run()` in Thonny walks through each part. The portal can test one fitted part at a time and shows what the robot measured.
- Fixed: a Wi-Fi drop could crash it, long answers from the server could be cut short, the crash counter never counted on an ESP32, beeps and the end of speech were clipped.
- The firmware now runs on a bench in CI (`tests/firmware/`), against a server that misbehaves on purpose, and against the real server (`scripts/robot-check.mjs`): pairing, talking, interrupting, updating, resetting.

The portal:

- Search (`/` or Ctrl/⌘ K) over every page, card, robot and thing to say.
- A tab bar and a "More" sheet on phones, where most pages could not be reached before.
- One floating "Unsaved changes" bar, colour themes that tint the whole interface, two new themes (gold, graphite), a bundled font, empty states and loading outlines.
- No accessibility violations reported by axe-core on any page, in dark and light.

The server:

- Security: stricter pairing, downloads only for paired robots, changes asked for by other websites are refused, request sizes are capped, web addresses only for radio and calendars. Behind an unusual reverse proxy, list the portal's address in `PICO_BOT_ALLOWED_ORIGINS`.
- Reminders and alarms keep their time when the clocks change; "today at 8" said in the morning means this evening; a snoozed repeating reminder rings once more instead of moving the series.
- Calendar, focus, birthdays, weather and update fixes, and tests for all of it (`tests/server/`, `tests/api/`, `tests/speech/`).

Setting up and looking after it:

- The installer tries a failed download again, checks the disk and the machine before it changes anything, cleans up after an update that was interrupted halfway, and says in plain words what went wrong and that nothing was lost.
- New commands on the server: `pico-bot doctor` (checks everything and prints the fix), `pico-bot backup`, `pico-bot restore`, `pico-bot models`, `pico-bot logs update`, `pico-bot uninstall --purge`.
- In a container that refuses systemd's sandboxing, the services are started without it instead of failing.
- The update log is kept in `/var/log/pico-bot`.
- Ten board tests (`boardtests/`): small programs to paste into Thonny that try one part each and name what is wrong, down to which two wires are swapped.
- A **Help** page in the portal: what to check for each symptom, and the board tests with your board's pins filled in. Build & flash gained a soldering check, power and ground for every part, and a test after each part.
- Documentation in `docs/`: installing, building, wiring, living with it, things to say, troubleshooting, and a contributor guide.

## 0.10.0 (2026-12-22)

Diagnostics (health over time, crash reports sent in by the robot, a look at its
files), stats with charts and badges, an update card with progress and a walk-through for
robots too old to update over Wi-Fi, automatic robot updates, a notice and a button for server
updates, guard mode, reminders for when you are back, a lamp, webhooks and daily backups.
Robots on 0.8 or 0.9 fetch it over Wi-Fi; older ones need the cable once.

## 0.9.0 (2026-12-22)

A presence sensor (it dozes off alone, wakes and greets you, tells you what you
missed) and a volume knob (ring on the face, push to mute, hold to talk). Both can be added to
a running robot from its page. Needs the 0.9 update, which 0.8 robots fetch over Wi-Fi.

## 0.8.0 (2026-12-22)

Fifty things. The robot keeps its settings on board (right way up from power-on),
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

## 0.7.0 (2026-12-22)

Every face, chest drawing and arm movement now has a job in daily use (the angry
face, drooping arms and several drawings never appeared before). Feelings: rude words make it
sulk, sorry mends it. Its resting face follows its mood, its chest follows the day, it dresses
up on special days, gets bored when left alone and rings more crossly the longer a timer is
ignored. New things to say: make a face, draw on the chest, count, breathe, stopwatch, sums,
days until, sunrise and sunset, goodbye, how was my day. Other systems can send it messages
(`/api/notify`). Things to say has a search box, Activity says why it fidgeted, and taking
something off a list no longer takes its neighbours too. The firmware itself is unchanged from
0.6.0, so there is no need to re-flash.

## 0.5.2 (2026-12-21)

ESP32-S3 boards no longer reset the moment the robot starts. The screen's SPI bus
left MISO unset, so MicroPython gave it SPI(2)'s default pin, GPIO37, which the octal PSRAM
uses. The screen now has no MISO pin at all. Wi-Fi power saving is switched off with the ESP32's
own value instead of the Pico W's.

## 0.5.1 (2026-12-21)

The firmware zip from an installed server holds the real .py files again (it held
lists of byte values, since the built server reads them as bytes; only config.py was right). CI
now checks the zip from the built server. The ESP32-S3 setup says how to put the Octal-SPIRAM
build on with Thonny (download the SPIRAM_OCT .bin, then "Select local MicroPython image…"), and
that `import main` in Thonny's Shell starts the robot while Thonny is connected. Safer start on
the robot: it no longer restarts itself over and over after a crash (which on an ESP32-S3 also
drops the USB connection and locks Thonny out). It waits 3 s first (hold BOOT to stay in the
REPL), gives up after 3 crashes in a row, writes each crash to `error.log`, and never restarts
the board when started by hand with `import main`.

## 0.5.0 (2026-12-15)

Weather on the robot. "Current weather" for the chest (animated sky, then the
temperature), two weather faces for while it rests (Weather; Time & weather), new chest skies
(clear night, partly cloudy, fog), the moon at night, and a simulator that rests like a robot.

## 0.4.2 (2026-12-15)

Servos on the arms only. The head/neck servo is gone everywhere: its pin on every
board (on the FireBeetle 2, IO6 is now spare), the head-turn slider, and the "shake head",
"look left" and "look right" gestures; dance and droop use the arms alone. Saved settings and
firmware forms that still mention the neck servo are tidied up by themselves.

## 0.4.1 (2026-12-14)

The DFRobot FireBeetle 2 ESP32-S3 is a board choice on Build & flash, with its own
pins, a wiring picture of the board, warnings for pins used twice or shared with its camera, and
a flashing guide. Robot lists show the board's name.

## 0.4.0 (2026-12-14)

A power-on show on the face, chest and speaker, with a choice of chime and a preview
on the Face & chest page. After it, the eyes stay awake while it joins the Wi-Fi.

## 0.3.1 (2026-12-14)

Three more clock faces (Skeleton, a mechanical watch with brass gears ticking round;
Chronograph with three small dials; Flip, a retro flip clock), and the Toon/Buddy face theme is
gone. Faces and robots saved with it go back to Classic.

## 0.3.0 (2026-12-14)

Clock faces while resting (six faces, settings on the Face & chest page, a clock
face per robot, a "show the clock" button, "what time is it?" shows the clock for a moment), a
time-zone setting used for clocks and spoken times, and Toon reworked into the friendlier
Buddy theme (big soft pupils with shines, rosy cheeks, peach screen; faces saved in Toon's
old colours move to the new ones by themselves).

## 0.2.0 (2026-12-12)

Face themes and per-robot themes, six new expressions (excited, confused, dizzy, shy,
bored, scared), livelier faces (pupils that follow, beating hearts, Zzz, a new face "pops" in),
seven new chest animations and a chest animation editor, body colours, quick actions on the
robot cards, a redesigned Face & chest page with an unsaved-changes bar and a mood reel.
Fixes: the robot now rejoins Wi-Fi and finds a moved server after any run of failed check-ins
(it only tried once before), long face text no longer runs off the screen, servos let go after
a move instead of humming, a "say" from the portal waits for its voice so the robot never gets
it silent, commands a robot never answered stop showing as sent, command and conversation
history is capped, and an AI reply that isn't clean JSON is still spoken.

## 0.1.0 (2026-12-12)

First release.
