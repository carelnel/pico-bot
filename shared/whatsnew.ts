// What changed, in words for the person who owns the robot. The newest version comes first; the
// home page shows it once after an update, the System page keeps the whole list.

export interface Release { version: string; title: string; items: { what: string; to?: string }[]; note?: string }

export const releases: Release[] = [
  {
    version: '0.22.2',
    title: 'It wears the face you chose',
    note: 'Only the server changes: robots keep the firmware they have.',
    items: [
      { what: 'The face and chest you choose now stay, on birthdays and holidays too. If you like it to dress up and wear its mood, switch on "Let the day change its look".', to: '/studio' },
      { what: 'Say "use your normal eyes" and it drops everything the day put on top.', to: '/commands' },
      { what: 'Its look is set in one place, Face & chest. To make it pull a face for a moment, use Remote.', to: '/remote' },
    ],
  },
  {
    version: '0.22.1',
    title: 'A wiring picture that looks like yours',
    note: 'Only the server changes: robots keep the firmware they have.',
    items: [
      { what: 'Give each wire in the wiring picture the colour of the one you\'re using, and turn the board so the USB plug is where yours is.', to: '/firmware' },
    ],
  },
  {
    version: '0.23.0',
    title: 'See which parts are connected',
    note: 'Update the server first, then each robot from its page: this needs firmware 0.23.0.',
    items: [
      { what: 'Ask the robot which of its parts are really connected. It plays two tones and listens for them itself, so it can tell whether the amplifier and speaker work, and it lists the wires to check. Under Wi-Fi & update on its page.', to: '/' },
      { what: 'Fitted a microphone, speaker, arms, chest lights or touch sensor later? Switch it on from the same place, over Wi-Fi. No cable and no new files.', to: '/' },
    ],
  },
  {
    version: '0.24.0',
    title: 'Talk to it through your phone',
    note: 'Only the server changes: robots keep the firmware they have.',
    items: [
      { what: 'Tap "Talk to ..." on Remote and speak into your phone, from another room if you like. The robot answers out loud itself; the phone stays quiet. The button helps you to the secure address that browsers want for the microphone.', to: '/remote' },
    ],
  },
  {
    version: '0.22.0',
    title: 'Your lights and devices, by voice',
    note: 'Only the server changes: robots keep the firmware they have.',
    items: [
      { what: 'Works with Home Assistant: "turn on the kitchen lights", "dim the reading light", "close the blinds", "is the garage door open?". Connect it once and your devices and rooms are found by themselves.', to: '/smart-home' },
      { what: 'You choose what it may use. Locks, garage doors, gates and alarms start switched off.', to: '/smart-home' },
    ],
  },
  {
    version: '0.21.0',
    title: 'An AI on your own computer',
    note: 'Only the server changes: robots keep the firmware they have.',
    items: [
      { what: 'Let it think with an AI that runs at home, in Ollama, LM Studio and the like: free, private, and without a key. It has a place of its own beside Claude and OpenAI, with a list of the models you have and a button to try one.', to: '/ai' },
    ],
  },
  {
    version: '0.20.1',
    title: 'What was said, next to the robot, and a shorter menu',
    note: 'Only the server changes: robots keep the firmware they have.',
    items: [
      { what: 'Scroll back through everything you and the robot said, right beside it: "What was said before" under its face, also on Remote and on the small robot in the corner.', to: '/virtual' },
      { what: 'A shorter menu: pages that belong together share one line that unfolds when you click it.' },
    ],
  },
  {
    version: '0.20.0',
    title: 'Listening tones, drawings with its answers, and Spotify on its speaker',
    note: 'Update the server first, then each robot from its page: the tones and the drawings need firmware 0.20.0.',
    items: [
      { what: 'Hear when it listens: a tone when it starts, one when it heard you, and one when nobody spoke and it stopped. Five sets of sounds to choose from.', to: '/voice' },
      { what: 'Drawings with its answers: a die that tumbles, a coin that lands, tonight\'s moon, the days until Christmas and more.', to: '/studio' },
      { what: 'Spotify on the robot\'s own speaker: pick your robot in the Spotify app. Needs Premium and a server on Debian 13 or Ubuntu 24.04.', to: '/music' },
      { what: 'Answers no longer lose titles and names: ask for a book and it says which one.', to: '/ai' },
      { what: 'Conversations under Activity on a robot\'s page read like a chat, with the newest at the bottom.' },
    ],
  },
  {
    version: '0.19.0',
    title: 'Conversations, dates it remembers, and a face of your own',
    note: 'Update the server first, then each robot from its page: conversations and the new things on its face need firmware 0.19.0.',
    items: [
      { what: 'Talk back and forth: tap the right button twice, use the wake word or say "let\'s talk", and it listens again after every answer.', to: '/ai' },
      { what: 'It brings up birthdays and plans from its memory a week before, the day before and on the day, and answers "What happens in August?" from your own life.', to: '/memory' },
      { what: 'Tap a reminder to change it, build your own briefing, and keep habits with streaks.', to: '/today' },
      { what: 'Eye sliders, whole looks you can switch between, your own clock face, and a picture or the song that is playing on its face.', to: '/studio' },
      { what: 'The stopwatch, timers, focus sessions, counting and breathing tick on its face.', to: '/studio' },
      { what: 'It knows its own version, address and Wi-Fi, and shows them in big letters.', to: '/ai' },
      { what: 'Move or cancel events by voice, make lists with your own names, and play rain or the sea to sleep by.', to: '/today' },
      { what: 'Reminders on your phone when you are out.', to: '/phone' },
      { what: 'Your own commands can do several things, and run at a set time.', to: '/commands' },
      { what: 'Several robots: rooms, announcements, updating all of them, and robots that chat with each other.', to: '/' },
      { what: 'Set up a new robot\'s board from the browser, without Thonny, and see over the cable what a robot is doing. In Chrome or Edge.', to: '/firmware' },
      { what: 'A microphone helper: a live level, a recording to listen back to, and the right loudness with one button.', to: '/mic' },
      { what: 'Less to type: pick Wi-Fi networks, radio stations, AI models, calendars and free pins from a list, and drag songs in.', to: '/music' },
      { what: 'Undo for settings, and backups copied to a network drive or a cloud folder.', to: '/changes' },
      { what: 'Links for guests that open Remote and nothing else.', to: '/about' },
    ],
  },
  {
    version: '0.18.0',
    title: 'It listens until you stop talking',
    note: 'Update the server first, then each robot from its page: the new listening needs firmware 0.18.0.',
    items: [
      { what: 'No more fixed length for a question: silence ends it. The longest it listens at all (30 seconds, up to 2 minutes) is only a safety net for a room that never goes quiet.', to: '/voice' },
      { what: 'Choose how long a pause counts as finished, for people who stop to think mid-sentence.', to: '/voice' },
      { what: 'Stopping at silence now also works over the encrypted connection, away from home, and on the virtual robot.' },
      { what: 'Names said right: tell the robot how a name or a word sounds, and hear it at once.', to: '/voice' },
      { what: 'A robot in a shared room can stop calling everybody by your name: a switch for each robot, under Personality.', to: '/personality' },
      { what: 'Voice library: the voices on the server are sorted by where they came from.', to: '/voices' },
      { what: 'Virtual robot: captions that follow the voice, and a bigger floating robot.', to: '/virtual' },
    ],
  },
  {
    version: '0.17.0',
    title: 'Pick the robot\'s Wi-Fi from the portal',
    note: 'Update the server first, then each robot from its page: this needs firmware 0.17.0.',
    items: [
      { what: 'See the Wi-Fi networks around the robot with their strength, live for a minute at a time, also the ones it doesn\'t know. On the robot\'s page, under Wi-Fi & update.' },
      { what: 'Join another network with one tap. If the password is wrong, or this server can\'t be reached from there, the robot goes back by itself.' },
      { what: 'At power-on it joins the strongest network it knows, by the strongest access point of that network. One you picked yourself goes first.' },
    ],
  },
  {
    version: '0.16.2',
    title: 'The speed test keeps the face and the chest',
    note: 'Update the server first, then each robot from its page: the fix is in firmware 0.16.2.',
    items: [
      { what: 'Speed test: the dial stays on the face from the download straight into the upload, and the chest keeps its arrows (up for the upload) to the end.' },
    ],
  },
  {
    version: '0.16.1',
    title: 'The speed test shows its upload and ping',
    note: 'Update the server first, then each robot from its page: the ping on its face needs firmware 0.16.1.',
    items: [
      { what: 'Speed test: the dial moves during the upload too, and shows the ping for a moment before the download starts.' },
    ],
  },
  {
    version: '0.16.0',
    title: 'Every robot its own settings',
    note: 'Only the server changes: robots on 0.15.0 need no update. Each robot starts with exactly what it had.',
    items: [
      { what: 'Settings belong to a robot now: its face, chest, voice, wake word, personality, AI model, quirks, sound, buttons. The menu and the top of each page name the robot you are setting up; tap the name to switch.', to: '/studio' },
      { what: 'Copy a page\'s settings to another robot with one button, or let a new robot start with the settings of one you have.', to: '/robots/add' },
      { what: 'What is about you or your home stays shared: weather, calendar, Spotify and radio, memory, lists, your own commands and drawings, AI keys. On a robot\'s page a "Shared by all robots" mark says so.' },
      { what: 'Mute, volume, sound mode and do not disturb count for one robot, whether you tap them or say them. My robots has a mute for each, and one for all.', to: '/' },
      { what: 'A wake word for each robot, with a warning when two would wake at the same one.', to: '/wake' },
    ],
  },
  {
    version: '0.15.0',
    title: 'Three touch buttons that do what you choose',
    note: 'Update the server first, then each robot from its page: the buttons need firmware 0.15.0.',
    items: [
      { what: 'Buttons: three touch buttons on the robot\'s base, each with its own action for a tap, a double tap, a triple tap and a long press. Pick from 40-odd actions, your own commands, or any sentence you could say to it.', to: '/buttons' },
      { what: 'Tap to talk: tap the right button and it listens, no wake word needed.', to: '/buttons' },
      { what: 'The virtual robot has the same three buttons, so you can try them before the parts arrive.', to: '/virtual' },
    ],
  },
  {
    version: '0.14.0',
    title: 'A voice library, a portal that fits your phone, and a steadier robot',
    note: 'Update the server first, then each robot from its page: the quicker start and the steadier sound need firmware 0.14.0.',
    items: [
      { what: 'Voice library: browse the 190 Piper voices on Hugging Face, hear a sample of each, read where a voice came from, and download or remove voices from the portal. Voices that other people published are checked before they are kept.', to: '/voices' },
      { what: 'On a phone: pictures that show what each robot really shows, a preview that follows you down Face & chest, a live robot and Stop button on Remote, and pages that read well on a small screen.', to: '/remote' },
      { what: 'A steadier robot: on the Wi-Fi sooner after power-on, no freezing when sound or music arrives slowly, and no odd behaviour after weeks without a restart.' },
      { what: 'Fixed: reminders that appeared without their voice, the robot in the browser "missing" alerts while its page was closed, and signing in at the secure address locking out the plain one.' },
      { what: 'Demo mode: it no longer tells the room how long it is until your birthday, or anyone else\'s.', to: '/demo' },
    ],
  },
  {
    version: '0.13.1',
    title: 'Answers two seconds sooner, and the eyes you chose',
    note: 'Update the server first, then each robot from its page: stopping the recording early and steady eyes need firmware 0.13.1.',
    items: [
      { what: 'Quicker answers: it stops listening when you stop talking instead of recording a fixed five seconds, so the answer starts about two seconds sooner.', to: '/voice' },
      { what: 'Hears better: quiet and far-away speech is read more accurately, and there are English-only models that get fewer words wrong.', to: '/voice' },
      { what: 'The face you chose: when the robot dresses up for a holiday (the Sparkle face, an older habit), the portal now shows that face too, says why, and has a button to stop it.', to: '/studio' },
      { what: 'Steady eyes: a switch for a plainer, more robotic look, where the eyes keep their exact shape.', to: '/studio#expressions' },
    ],
  },
  {
    version: '0.13.0',
    title: 'A livelier robot, games and stories, a demo mode, and a robot in your browser',
    note: 'Update the server first, then each robot from its page: the new faces, the show, story scenes and the speed dial need firmware 0.13.',
    items: [
      { what: 'Livelier: its mouth, chest and arms follow its voice, it nods and shakes its eyes, and it has reactions (a pat, hooray, a shrug) and seasonal looks.', to: '/studio' },
      { what: 'Games and stories: twenty questions both ways, stories it acts out, quiz topics, focus rounds with breaks, and (with an AI key) answers it looks up on the web.', to: '/play' },
      { what: 'Demo mode: a show it plays by itself, your calendar, reminders, lists and memories kept private in front of guests, calm on a weak hotspot, and a "Ready to demo?" check.', to: '/demo' },
      { what: 'Virtual robot: a robot in a browser tab that does what the real one does, so everything can be tried before the parts arrive.', to: '/virtual' },
      { what: 'Internet speed test: say "run a speed test" and a dial on its face follows the measurement. Switched on once, on the home page.', to: '/' },
      { what: 'Safer away from home: on a strange Wi-Fi a robot stays silent unless the server proves itself, and the door from outside can no longer be clogged up.', to: '/away' },
      { what: 'Fixed: a freshly installed server could not understand any speech (a library it depends on had changed).' },
    ],
  },
  {
    version: '0.12.0',
    title: 'Take the robot with you, and encrypted connections',
    note: 'Nothing changes until you switch it on. Update the server first, then each robot from its page; the new page explains the rest.',
    items: [
      { what: 'Away from home: give the server an away address (Tailscale Funnel, step by step on the page) and the robot works on any ordinary Wi-Fi or your phone\'s hotspot. It tries home first, uses the away address when home is out of reach, and goes back by itself.', to: '/away' },
      { what: 'Encrypted connections: everything the robot sends while away is encrypted and it checks that it really is your server. A switch does the same at home.', to: '/away#encrypt-at-home-too' },
      { what: 'Only the robot\'s own door is reachable from outside, and only by a robot you have already paired. The portal stays at home, password or not. A Test button checks all of it.', to: '/away' },
      { what: 'A robot that finds a server at a strange Wi-Fi no longer forgets where home is.' },
    ],
  },
  {
    version: '0.11.0',
    title: 'Better conversation, a robot that looks after itself, and a tidier portal',
    note: 'Robots on 0.8 or later fetch this over Wi-Fi from their page, and from now on an update that will not start undoes itself. An older robot needs a cable one last time: its page walks you through it.',
    items: [
      { what: 'Conversation: it copes with misheard words, several requests in one sentence and follow-ups like "make it five". AI answers are spoken sentence by sentence as they arrive, and you can stop it mid-sentence with the talk button, a touch or the knob.', to: '/ai' },
      { what: 'Memory: everything it knows about you and a diary line per chat, all of it yours to change or wipe. The AI page shows what it costs, with an optional daily limit.', to: '/memory' },
      { what: 'Search (press / or Ctrl K), every page reachable on a phone, one "unsaved changes" bar, colour themes that tint the whole portal, and two new themes.' },
      { what: 'Safer robot updates: every file is checked, and the old version comes back by itself if the new one will not start. After three crashes in a row it waits in rescue mode to be updated or restarted.', to: '/diagnostics' },
      { what: 'Help: what to check for each symptom, ten small board tests with your pins filled in, and "Test its parts" on a robot\'s page.', to: '/help' },
      { what: 'Security and correctness: stricter pairing, robot-only downloads, reminders that keep their time when the clocks change, and many smaller fixes.' },
      { what: 'On the server: "pico-bot doctor" checks everything and prints the fix; "pico-bot backup" and "pico-bot restore".', to: '/about' },
    ],
  },
  {
    version: '0.10.0',
    title: 'Diagnostics, stats and updates that explain themselves',
    note: 'Robots on 0.8 or 0.9 fetch this over Wi-Fi from their page. An older robot needs a cable one last time: its page walks you through it.',
    items: [
      { what: 'Diagnostics: Wi-Fi signal, memory, storage and temperature over time, crash reports sent in by the robot, and a look at the files on it.', to: '/diagnostics' },
      { what: 'Stats: conversations per day, when in the week you talk, what you ask for, time at your desk, and badges to earn.', to: '/stats' },
      { what: 'Updates: a card with one button and a progress bar, robots that update themselves at night if you like, and a notice when a newer server is out.', to: '/about' },
      { what: 'New things to say: "guard my desk", "remind me to … when I\'m back", "lamp on", "how much have we talked?", "run a check-up", "update yourself".', to: '/commands' },
      { what: 'It can tell another system when you arrive, leave or get an alert (Home Assistant, Node-RED), and makes a backup every day.', to: '/integrations' },
    ],
  },
  {
    version: '0.9.0',
    title: 'It notices you, and has a volume knob',
    note: 'Update the robot over Wi-Fi from its page, then tell it there which pins the new parts are on.',
    items: [
      { what: 'A presence sensor (Ai-Thinker RD-04): it nods off when nobody is around, wakes and says hello when you walk in, and tells you what went off while you were out.', to: '/quirks' },
      { what: 'A rotary knob (KY-040): turn for volume with a ring on its face, push to mute, hold to talk.' },
      { what: 'Both can be added to a robot that is already running: no cable, no re-flashing.' },
    ],
  },
  {
    version: '0.8.0',
    title: 'Music, Wi-Fi from your phone, and 50 other things',
    note: 'The robot needs its files copied over once more with Thonny. After that it updates itself from its own page.',
    items: [
      { what: 'It remembers its settings: the right way up from the moment it switches on, before the Wi-Fi is there.' },
      { what: 'Wi-Fi from your phone: with no network it knows, it opens a hotspot called "Pico-Bot-Setup" and shows a QR code. It remembers several networks.' },
      { what: 'Music: Spotify by voice (with Premium), radio stations and your own files on its speaker, and alarms that wake you with music.', to: '/music' },
      { what: 'A remote for your phone, which you can add to your home screen.', to: '/remote' },
      { what: 'Commands of your own, which can also call a web address.', to: '/commands#your-own' },
      { what: 'Games and handy answers: a quiz, riddles, guess the number, stories, conversions, the time anywhere, the moon, birthdays, a water count.', to: '/commands' },
      { what: 'A sunrise before your alarm, a choice of alarm tunes, nine new chest drawings and decorations for the time of year.', to: '/sound' },
      { what: 'Backups, an optional password, and a check-up of everything in one place.', to: '/about' },
    ],
  },
  {
    version: '0.7.0',
    title: 'Every face and drawing has a job',
    items: [
      { what: 'Moods you can see, a chest that follows the day, and a line under each face saying when it turns up.', to: '/studio' },
      { what: 'Other systems can make it speak up: one address to call.', to: '/sound' },
    ],
  },
  {
    version: '0.6.0',
    title: 'A proper day companion',
    items: [
      { what: 'Reminders, alarms, timers, lists, notes and its own calendar.', to: '/today' },
      { what: 'Sound modes, quirks you can tune, and robot voices.', to: '/quirks' },
    ],
  },
]
