// What the portal's search knows about: every page, every card on it and the settings people look
// for by name. An entry leads to a page and, with `section`, to the card whose heading starts with
// that text (a test checks that every section named here is a heading on its page).

export interface SearchEntry {
  /** What the person sees and most likely types. */
  title: string
  /** The page it is on, as the menu calls it. */
  page: string
  to: string
  /** The heading of the card on that page. */
  section?: string
  /** Other words people use for it. */
  words?: string
}

type Row = [title: string, section?: string, words?: string]
const on = (page: string, to: string, rows: Row[]): SearchEntry[] => rows.map(([title, section, words]) => ({ title, page, to, section, words }))

export const searchEntries: SearchEntry[] = [
  ...on('My robots', '/', [
    ['Rooms: mute, dim or play music by room', undefined, 'kitchen bedroom lounge house group every robot all'],
    ['Update every robot at once', undefined, 'firmware new version all robots wifi'],
  ]),
  ...on('Today', '/today', [
    ['Type something to your robot', 'Tell it something', 'say talk chat message text'],
    ['Timers', 'Timers', 'countdown stopwatch pasta egg'],
    ['Focus session', 'Timers', 'pomodoro concentrate work do not disturb'],
    ['Reminders and alarms', 'Reminders and alarms', 'wake me remind snooze'],
    ['Calendar: coming up', 'Coming up', 'events meetings agenda'],
    ['Shopping, to-do and your own lists', 'Lists', 'groceries tasks todo packing gifts new list rename'],
    ['Things it remembers', 'Things it remembers', 'notes memory facts'],
    ['Habits and streaks', 'Habits', 'exercise pills daily yes no streak'],
    ['What it told you', 'What it told you', 'notifications missed alerts history'],
  ]),
  ...on('Sound & alerts', '/sound', [
    ['Mute, sound mode, volume and brightness', 'Right now', 'quiet silent loud dim soft visual do not disturb dnd'],
    ['Volume', 'Right now', 'loud quiet speaker'],
    ['Screen brightness', 'Right now', 'dim bright display'],
    ['Chest brightness', 'Right now', 'dim bright leds matrix'],
    ['Which alerts it tells you about', 'What it tells you about', 'notifications timers alarms reminders calendar briefing weather chatter chime'],
    ['Night mode', 'Night mode', 'quiet hours sleep bedtime dim'],
    ['Alarm and timer tune', 'The details', 'ringtone beeps bells cuckoo fanfare sound'],
    ['Sound before it speaks up', 'The details', 'chime ding attention'],
    ['Soft voice volume', 'The details', 'whisper quiet'],
    ['Scroll the words across the chest', 'The details', 'text marquee muted'],
    ['How often timers and alarms ring again', 'The details', 'repeat ring'],
    ['Catch me up afterwards', 'The details', 'missed held back'],
    ['Show a running timer on the chest', 'The details', 'countdown'],
    ['Sunrise before an alarm', 'The details', 'wake light'],
    ['Snooze length', 'The details', 'minutes later'],
  ]),
  ...on('Phone alerts', '/phone', [
    ['Notifications on this phone or computer', 'This phone or computer', 'push notify browser mobile'],
    ['Notifications through the ntfy app', 'The ntfy app', 'push notify topic android iphone'],
    ['What goes to your phone, and when', 'What and when', 'out away always reminders alarms calendar'],
  ]),
  ...on('Remote', '/remote', [['Talk to it through your phone\'s microphone', undefined, 'speak voice mic say listen far away another room intercom'], ['Remote control for your phone', undefined, 'buttons faces gestures say home screen app'], ['Announce something to a room or to every robot', undefined, 'message tell intercom broadcast dinner is ready kitchen everyone']]),
  ...on('Virtual robot', '/virtual', [
    ['Try the robot in your browser', undefined, 'simulator emulator pretend demo test without parts before hardware preview'],
    ['Talk to the virtual robot with your microphone', 'Microphone', 'mic https secure address speak talk type certificate'],
    ['Parts of the virtual robot', 'Its parts', 'servo arms chest sensor knob speaker touch'],
    ['What the virtual robot is doing', 'What it is doing', 'log commands activity'],
    ['Rest sooner (clock and sleep without waiting)', 'Things to try', 'fast forward doze'],
  ]),
  ...on('Stats', '/stats', [
    ['Conversations over time', 'Conversations', 'chart usage how much'],
    ['What you ask for', 'What you ask for', 'top commands'],
    ['When you talk', 'When you talk', 'heat map week hours'],
    ['How fast it answers', 'How fast it answers', 'speed latency slow'],
    ['Time at your desk', 'Time at your desk', 'presence'],
    ['Switched on and awake', 'Switched on and awake', 'uptime'],
    ['Badges', 'Badges', 'achievements trophies'],
    ['Internet speed over time', 'Your internet speed', 'speed test speedtest slow line download upload ping chart isp provider'],
    ['Test the internet speed by itself', 'Your internet speed', 'automatic schedule daily speed test'],
  ]),
  ...on('Games & stories', '/play', [
    ['Start a game: twenty questions, a quiz', 'Play now', '20 questions trivia guess topics stretch'],
    ['Two robots talking to each other', undefined, 'chat conversation banter dialogue demo both'],
    ['Stories it acts out, and writing your own', 'Stories', 'bedtime funny adventure tale tell scenes'],
    ['Quiz and game scores', 'Scores', 'best round record tally'],
    ['Quiz length, AI for games, learning new things', 'How it plays', 'rounds bedtime sleep learned'],
  ]),
  ...on('Personality', '/personality', [['Choose or write a personality', undefined, 'character grumble pico replies markdown tone']]),
  ...on('Quirks & habits', '/quirks', [
    ['Liveliness and chattiness', 'A life of its own', 'calm balanced lively talkative'],
    ['Quirks: fidgets, moods, greetings, celebrations', 'Its quirks', 'peekaboo musings petting pat lonely doodles'],
    ['Hourly chime', 'Habits', 'on the hour cuckoo'],
    ['Break reminders', 'Habits', 'stretch stand up'],
    ['Water reminders', 'Habits', 'drink hydrate'],
    ['Bedtime', 'Habits', 'sleep night yawn'],
    ['Your birthday', 'Habits', 'celebrate date'],
    ['Presence sensor: dozing off, waking and saying hello', 'When somebody is there', 'radar rd-04 away greet missed walk in'],
  ]),
  ...on('Brain (AI)', '/ai', [
    ['Choose Claude, OpenAI or your own AI', 'Which AI', 'provider anthropic chatgpt gpt model'],
    ['AI key', 'Which AI', 'api key secret token'],
    ['AI model', 'Which AI', 'opus sonnet haiku gpt'],
    ['Robot\'s name and your name', 'Personality', 'owner call me'],
    ['Calls you by your name, or not in a shared room', 'Personality', 'anonymous several people office kitchen guests family'],
    ['Notes for this robot', 'Personality', 'instructions prompt persona room'],
    ['How much of the conversation it remembers', 'Personality', 'memory turns context history'],
    ['How long its answers are', 'Conversation', 'short chatty length replies'],
    ['Words it mishears', 'Conversation', 'corrections misheard names wrong word whisper'],
    ['What the AI costs, and a daily limit', 'Cost', 'tokens money price spend budget usage'],
    ['An AI on your own computer', 'Which AI', 'ollama lm studio local model own server home offline private free llama gemma qwen base url'],
    ['Try a conversation', 'Talk to it', 'test chat'],
  ]),
  ...on('Memory', '/memory', [
    ['Dates it brings up', 'Dates it brings up', 'birthday anniversary remind reminder week before day before'],
    ['Facts by category', 'Things it knows', 'people work plans likes home dates sort group'],
    ['Things it knows about you', 'Things it knows', 'facts remember remembers told learned'],
    ['Diary', 'Diary', 'yesterday conversations journal notes'],
    ['Learn as we chat, or only when asked', 'What it keeps', 'privacy picks up learns diary days'],
    ['Forget everything', 'Forget', 'wipe erase delete memory privacy'],
  ]),
  ...on('Things to say', '/commands', [
    ['The list of voice commands', undefined, 'cheat sheet print phrases what can i say'],
    ['Teach it your own commands', 'Your own', 'custom phrase webhook smart home'],
    ['One phrase that does several things', 'Your own', 'routine scene good night morning steps macro automation'],
    ['Run a command at a set time', 'Your own', 'schedule routine every day weekdays automatic'],
    ['What it didn\'t understand', 'What it didn\'t understand', 'failed phrases misheard unknown missed unclear'],
  ]),
  ...on('Face & chest', '/studio', [
    ['Copy a look to another robot', undefined, 'same settings duplicate clone share robots'],
    ['Always wear the look I chose, or let the day change it', 'Let the day change its look', 'dress up birthday cake star sparkle eyes mood default normal habit override stop'],
    ['Face theme', 'Face theme', 'eyes classic soft sparkle scanner pixel style'],
    ['Eye colour', 'Colours', 'color'],
    ['Screen background colour', 'Colours', 'color black'],
    ['Body colour', 'Colours', 'shell filament printed'],
    ['Eye size, spacing and roundness', 'Fine-tune the eyes', 'bigger smaller wider closer apart square round corners sliders shape'],
    ['Expressions', 'Expressions', 'faces moods happy sad angry'],
    ['Resting face', 'Expressions', 'idle neutral'],
    ['Blinking', 'Expressions', 'blink eyes'],
    ['Doze off when left alone', 'Expressions', 'sleep after minutes zzz'],
    ['Glance around', 'Expressions', 'look around eyes wander'],
    ['Steady eyes', 'Expressions', 'robotic plain basic simple eyes shape lean breathe old style'],
    ['Reactions', 'Coming alive', 'react wave giggle shrug yawn startle nod shake eyes animation lively'],
    ['Mouth moves when it talks', 'Coming alive', 'lip sync talking mouth speech timing'],
    ['Arms move while it talks', 'Coming alive', 'servo gesture talking hands'],
    ['Seasonal looks', 'Coming alive', 'christmas snow halloween valentine new year birthday festive holiday'],
    ['While the AI is thinking', 'Expressions', 'neural network animation'],
    ['Power-on show and chime', 'Power-on show', 'startup boot hello sound'],
    ['Clock faces', 'Clock or weather while resting', 'analog digital watch time skeleton flip arcade peekaboo'],
    ['Make your own clock face', 'Clock or weather while resting', 'design custom dial hands numbers roman build watch'],
    ['Weather face', 'Clock or weather while resting', 'sky temperature'],
    ['24-hour time, seconds and date', 'Clock or weather while resting', '12 hour am pm'],
    ['Time zone', 'Clock or weather while resting', 'timezone clock wrong hour'],
    ['Save a whole look', 'Whole looks', 'preset outfit style work evening theme keep switch change scene'],
    ['Change its look at a time of day', 'Whole looks', 'schedule automatic evening night morning weekend'],
    ['Put your logo or a photo on its face', 'A picture on its face', 'image company brand upload png jpeg screen'],
    ['Show drawings with its answers', 'Drawings with its answers', 'dice die coin rock paper scissors eight ball guess number days sunrise sunset moon water quiz score alarm picture screen'],
    ['Show timers and the stopwatch on its face', 'Timers and the stopwatch', 'timer stopwatch countdown focus ticking running breathe count screen'],
    ['Show the song on its face', 'What\'s playing', 'music now playing title artist album spotify radio progress ring'],
    ['Chest animations', 'Chest', 'led matrix heartbeat drawings 8x8'],
    ['Kind of LED matrix', 'Chest', 'max7219 ws2812 neopixel colour'],
    ['Chest turned or mirrored', 'Chest', 'matrix led rotate rotated orientation upside down sideways flip zig-zag wrong way'],
    ['Chest resting animation', 'Chest', 'idle heartbeat'],
    ['Draw your own chest animation', 'Draw your own', 'pixel editor custom'],
  ]),
  ...on('Voice', '/voice', [
    ['Hearing: Whisper model and language', 'Hearing', 'speech to text stt accent understand listen'],
    ['The longest it listens', 'Hearing', 'record seconds maximum length cut off limit'],
    ['How long a pause before it answers', 'Hearing', 'silence wait cuts in interrupts too quick finished thinking patience delay'],
    ['Sounds when it starts and stops listening', 'Listening tones', 'tone beep signal listening heard nothing walkie talkie radio cancel ready earcon'],
    ['Speaking: voice, speed and volume', 'Speaking', 'piper tts text to speech'],
    ['Robot voice effects', 'Make it sound like a robot', 'pitch warble metallic droid cute tin can retro glitch preset'],
    ['Chirps and beeps', 'Make it sound like a robot', 'r2d2 sounds'],
    ['How it says names', 'Names and words', 'pronounce pronunciation wrong my name say it like spelling phonetic ipa afrikaans'],
    ['Compare voices one after another', 'Shortlist', 'star favourite favorite shortlist audition'],
    ['Keep a voice with its effects', 'Shortlist', 'save preset name favourite favorite'],
    ['Upload your own voice', 'Your own voices', 'custom piper onnx'],
    ['Voices on the server', 'Choose a voice', 'pick change installed'],
  ]),
  ...on('Voice library', '/voices', [
    ['Download more voices', 'Piper\'s collection', 'language accent english afrikaans hugging face browse marketplace catalogue new voice'],
    ['Listen to a voice before downloading it', 'Piper\'s collection', 'sample preview hear try'],
    ['Voice licences', 'Piper\'s collection', 'license free commercial model card dataset who made'],
    ['Downloaded voices and disk space', 'On this server', 'remove delete installed storage room free'],
    ['Which voices came from where', 'On this server', 'manage sort tabs piper hugging face uploaded mine source'],
    ['Star voices to compare', 'Shortlist', 'favourite favorite compare'],
    ['Community voices from Hugging Face', 'Voices other people made', 'custom character accent search unofficial third party australian'],
  ]),
  ...on('Mic & speaker', '/mic', [
    ['Microphone level and loudness', 'Microphone', 'too quiet loud sensitive gain mic_shift record hear me meter'],
    ['Try the speaker', 'Speaker', 'sound volume test tone hear silent'],
  ]),
  ...on('Buttons', '/buttons', [
    ['What each touch button does', 'What they do', 'tap double triple long press hold action configure left center right base ttp223'],
    ['Tap to talk', 'What they do', 'push to talk button instead of wake word'],
    ['How fast to tap, how long to hold', 'Your fingers', 'speed double tap gap long press time'],
    ['Fitting the touch buttons', 'Fitting them', 'pins wiring ttp223 gpio boot'],
  ]),
  ...on('Wake word', '/wake', [
    ['Choose the wake word', 'Which word?', 'hey jarvis alexa name call hotword'],
    ['It woke up for nothing', 'When it woke up', 'false wake that wasn\'t me trigger log history suggest sensitivity'],
    ['Wake word sensitivity', 'How it listens', 'false triggers misses'],
    ['Start a conversation', 'How it listens', 'keep listening conversation follow-up questions chat mode'],
    ['Tone when it hears the wake word', 'How it listens', 'sound beep'],
    ['Robots listening now', 'Robots listening now', 'microphone stream'],
  ]),
  ...on('Away from home', '/away', [
    ['Take the robot to the office', 'The away address', 'away remote outside internet travel demo office tailscale funnel tunnel proxy public address'],
    ['Is it at home or away?', 'Right now', 'connected connection status where'],
    ['Try the away address from home', 'Right now', 'test rehearsal'],
    ['Encrypt the robot\'s connection', 'Encrypt at home too', 'encryption https tls ssl secure certificate privacy'],
    ['Wake word while away', 'The away address', 'mobile data hotspot stream'],
    ['Tailscale Funnel setup', 'Set it up with Tailscale Funnel', 'guide steps command port 8098 twingate hotspot 2.4 GHz'],
  ]),
  ...on('Demo mode', '/demo', [
    ['Start or end a demo', 'Start a demo', 'demo mode show off office colleagues presentation audience guests switch'],
    ['Ready to demo? The check before you leave', 'Ready to demo?', 'checklist readiness rehearse rehearsal test before office hotspot away'],
    ['Teach it your phone\'s hotspot', 'Ready to demo?', 'wifi network tethering iphone android 2.4 ghz'],
    ['The show it plays by itself', 'The show', 'routine party piece performance acts dance faces chest lights preview play'],
    ['Words on its face and chest in the show', 'The show', 'greeting hello message goodbye scroll text'],
    ['Keep calendar, reminders and memories private', 'What stays private', 'privacy private hide secret guests audience calendar reminders lists memory messages'],
    ['Stay awake and full brightness in a demo', 'Looking its best', 'bright sleep doze clock office'],
    ['When the hotspot is slow or drops', 'If the connection lets you down', 'offline no wifi connection lost slow hotspot plan b button'],
    ['What to do on the day', 'On the day', 'steps guide power bank tailscale phone'],
  ]),
  ...on('Smart home', '/smart-home', [
    ['Connect Home Assistant', undefined, 'hass token address lights smart home devices homeassistant link'],
    ['Switch lights and plugs by voice', undefined, 'lamp dim colour scene fan blinds heating turn on off hue zigbee'],
    ['Which devices your robots may use', undefined, 'lock garage door gate alarm allow safety permission'],
    ['The AI knows your devices', 'With the AI', 'privacy names sent smart home'],
  ]),
  ...on('Weather & calendar', '/integrations', [
    ['Weather for where you are now', 'Weather', 'location gps use where i am'],
    ['Weather: your place and units', 'Weather', 'location city town celsius fahrenheit forecast'],
    ['Calendar feeds', 'Calendar', 'ical ics google outlook apple link'],
    ['Morning briefing', 'What it does with them', 'good morning day ahead order weekend parts'],
    ['Headlines from news sites', 'What it does with them', 'news rss feed briefing'],
    ['Reminders follow you', 'What it does with them', 'presence sensor robot sees room'],
    ['Meeting nudges', 'What it does with them', 'before meeting starts'],
    ['Rain, wind, sun and temperature warnings', 'What it does with them', 'umbrella hot freezing gusts storm uv index sunscreen'],
    ['Focus and break length', 'What it does with them', 'pomodoro minutes'],
    ['Where new calendar events go', 'Adding to your calendar', 'caldav own calendar subscribe feed icloud fastmail nextcloud find pick'],
    ['Let another system make it speak', 'Other systems', 'home assistant notify api webhook doorbell script curl'],
    ['Tell another system when something happens', 'Tell another system', 'webhook node-red ntfy home assistant presence arrive leave'],
  ]),
  ...on('Music', '/music', [
    ['Spotify by voice', 'Spotify by voice', 'connect premium playlists client id remote control'],
    ['Spotify on the robot\'s own speaker', 'Spotify on the robot\'s speaker', 'connect device soloist key play cast'],
    ['Radio stations and your own files', 'Radio and your own files', 'stream mp3 somafm upload songs'],
    ['Find a radio station', 'Radio and your own files', 'search internet radio add stream'],
    ['Add songs from your computer', 'Radio and your own files', 'drag drop upload mp3 flac folder album'],
    ['Rain, sea, fan and white noise', 'Sleep and focus sounds', 'sleeping noise waves concentrate relax'],
    ['Stop the music after a while', 'Sleep and focus sounds', 'sleep timer off'],
    ['Wake up with music', 'Radio and your own files', 'alarm'],
  ]),
  ...on('Add a robot', '/robots/add', [['Pair a new robot', undefined, 'code connect discover new']]),
  ...on('Build & flash', '/firmware', [
    ['Choose your board', 'Your board', 'pico esp32 firebeetle'],
    ['Robot name and Wi-Fi', 'Name and Wi-Fi', 'ssid password network server address'],
    ['Which parts are fitted', 'What\'s fitted', 'microphone speaker servos touch presence knob matrix'],
    ['Wiring and pins', 'Wiring', 'gpio connect diagram pinout picture wire color colour rotate turn usb'],
    ['Set up a board from the browser', 'Put it on the board', 'usb cable flash install micropython without thonny chrome edge plug in new'],
    ['Download the firmware', 'Download', 'zip files micropython'],
    ['Step by step: setting up the board', 'Step by step', 'thonny install flash copy guide instructions'],
  ]),
  ...on('USB cable', '/cable', [
    ['See what a robot is doing over the cable', 'What it is doing', 'usb serial console shell log messages thonny start up boot fault error connect'],
    ['Everything the robot prints', 'Its own words', 'log output text traceback error'],
    ['Check every part with questions', 'Check its parts', 'check-up checkup wires fault dark silent'],
    ['Run a board test from the browser', 'Board tests', 'swapped wires pins test without thonny'],
    ['Update a robot over the cable', 'Put the newest program on', 'old firmware usb repair files'],
  ]),
  ...on('Help', '/help', [
    ['When something doesn\'t work', undefined, 'troubleshooting problem fault broken fix dark screen no sound stuck'],
    ['Board tests for Thonny', 'Board tests', 'test wiring swapped wires pins screen matrix speaker microphone servo'],
    ['The server checks itself', 'The server checks itself', 'doctor services speech port'],
  ]),
  ...on('Diagnostics', '/diagnostics', [
    ['Wi-Fi signal, memory, storage and temperature', 'Over time', 'health rssi charts'],
    ['What went wrong', 'What went wrong', 'errors crash reports log problems'],
    ['Files on the robot', 'Files on the robot', 'error.log config read'],
    ['Server log', 'This server', 'logs journal'],
  ]),
  ...on('Earlier settings', '/changes', [
    ['Undo a change to the settings', undefined, 'go back previous earlier restore history revert mistake what did i change old value'],
  ]),
  ...on('System', '/about', [
    ['Services', 'Services', 'speech whisper piper running status'],
    ['Updates for the server and robots', 'Staying up to date', 'firmware version new release auto update'],
    ['Weekly recap, badges and crash announcements', 'Staying up to date', 'monday'],
    ['Commands to run on the server', 'On the server itself', 'terminal update rollback logs proxmox'],
    ['Check-up', 'Check-up', 'health everything ok test'],
    ['Backup and restore', 'Backup', 'export import download save'],
    ['Put back one part of a backup', 'Backup', 'restore only lists reminders settings selective'],
    ['Copy backups to a NAS or a cloud', 'Backups somewhere else', 'network drive smb samba webdav nextcloud koofr synology offsite usb disk external'],
    ['Guest links', 'Guest links', 'housemate colleague visitor share access remote only invite'],
    ['Clear history', 'Backup', 'delete conversations forget'],
    ['Portal password', 'Portal password', 'login lock security sign in'],
    ['What\'s new', 'What\'s new', 'changes release notes versions'],
  ]),
]

/** Lower case, no accents or punctuation: how the search compares words. */
export function plain(text: string): string {
  return text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()
}

/** The id a heading gets on its page, so a link can point at it: "What's fitted" -> "whats-fitted". */
export function sectionId(heading: string): string {
  return heading.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48)
}

/**
 * How well `text` answers `query` (0 = not at all). Every word typed has to be found; words that
 * start a word of the title count most, then anywhere in the title, then the other words. A slip of
 * one letter is forgiven on words of five letters or more. `loose` is the second try when nothing
 * had every word: one word found is enough then.
 */
export function score(query: string, title: string, words = '', loose = false): number {
  const q = plain(query).split(' ').filter(Boolean)
  if (!q.length) return 0
  const t = plain(title)
  const tw = t.split(' ')
  const w = plain(words).split(' ')
  let total = 0
  for (const part of q) {
    let best = 0
    if (tw.some((x) => x === part)) best = 10
    else if (tw.some((x) => x.startsWith(part))) best = 8
    else if (t.includes(part)) best = 5
    else if (w.some((x) => x.startsWith(part))) best = 4
    else if (part.length >= 5 && [...tw, ...w].some((x) => near(part, x.slice(0, part.length + 1)))) best = 2
    if (!best && !loose) return 0
    total += best
  }
  if (loose) return total / q.length / 2
  if (t.startsWith(plain(query))) total += 6
  return total / q.length
}

/** True when the two words are one edit apart (a letter swapped, missing or extra). */
function near(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false
  let i = 0
  let j = 0
  let edits = 0
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++
      j++
      continue
    }
    if (++edits > 1) return false
    if (a.length > b.length) i++
    else if (b.length > a.length) j++
    else {
      i++
      j++
    }
  }
  return edits + (a.length - i) + (b.length - j) <= 1
}
