// What changed, in words for the person who owns the robot. The newest version comes first; the
// home page shows it once after an update, the System page keeps the whole list.

export interface Release { version: string; title: string; items: { what: string; to?: string }[]; note?: string }

export const releases: Release[] = [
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
