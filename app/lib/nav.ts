import { AudioLines, BellRing, BookHeart, LibraryBig, LifeBuoy, CalendarCheck, ChartColumn, CloudSun, Cpu, Gamepad2, House, Info, MessageSquareQuote, Mic, MonitorPlay, Music, Palette, PartyPopper, Plane, Plus, Pointer, Presentation, Puzzle, Smile, Sparkles, Stethoscope } from '@lucide/vue'
import type { Component } from 'vue'

export interface NavItem {
  to: string
  label: string
  /** A shorter name for the phone's tab bar. */
  short?: string
  icon: Component
  /** One line on what is there, for the phone menu and the search. */
  about: string
}

// The pages, grouped by what you came to do. The sidebar, the phone menu and the search all read this.
export const navGroups: { label: string; items: NavItem[] }[] = [
  {
    label: 'Everyday',
    items: [
      { to: '/', label: 'My robots', short: 'Robots', icon: House, about: 'Every robot, and how each one is doing' },
      { to: '/today', label: 'Today', icon: CalendarCheck, about: 'Timers, reminders, calendar, lists and notes' },
      { to: '/sound', label: 'Sound & alerts', short: 'Sound', icon: BellRing, about: 'Volume, brightness, mute and what it tells you' },
      { to: '/remote', label: 'Remote', icon: Gamepad2, about: 'Talk to it and play with it from your phone' },
      { to: '/play', label: 'Games & stories', short: 'Play', icon: Puzzle, about: 'Twenty questions, a quiz, stories it acts out, a stretch' },
      { to: '/virtual', label: 'Virtual robot', short: 'Virtual', icon: MonitorPlay, about: 'A robot in your browser: try everything before the parts arrive' },
      { to: '/stats', label: 'Stats', icon: ChartColumn, about: 'How much you two get up to, and badges' },
    ],
  },
  {
    label: 'Character',
    items: [
      { to: '/personality', label: 'Personality', icon: Smile, about: 'Who it is and how it talks' },
      { to: '/quirks', label: 'Quirks & habits', icon: PartyPopper, about: 'Fidgets, moods, greetings and little routines' },
      { to: '/ai', label: 'Brain (AI)', icon: Sparkles, about: 'Claude or OpenAI, for real conversation' },
      { to: '/memory', label: 'Memory', icon: BookHeart, about: 'What it knows about you, and its diary' },
      { to: '/buttons', label: 'Buttons', icon: Pointer, about: 'What a tap, double tap, triple tap or long press on its base does' },
      { to: '/commands', label: 'Things to say', icon: MessageSquareQuote, about: 'Everything it answers, and your own commands' },
    ],
  },
  {
    label: 'Look & sound',
    items: [
      { to: '/studio', label: 'Face & chest', short: 'Look', icon: Palette, about: 'Eyes, colours, clock faces and chest drawings' },
      { to: '/voice', label: 'Voice', icon: Mic, about: 'How it hears, speaks and how robotic it sounds' },
      { to: '/voices', label: 'Voice library', short: 'Voices', icon: LibraryBig, about: 'Browse, hear and download voices from Hugging Face' },
      { to: '/wake', label: 'Wake word', icon: AudioLines, about: 'Call it by name instead of pressing a button' },
    ],
  },
  {
    label: 'Connections',
    items: [
      { to: '/integrations', label: 'Weather & calendar', icon: CloudSun, about: 'Your place, your calendars and other systems' },
      { to: '/music', label: 'Music', icon: Music, about: 'Spotify, radio stations and your own files' },
      { to: '/away', label: 'Away from home', short: 'Away', icon: Plane, about: 'Take it to the office: an away address, and encryption' },
      { to: '/demo', label: 'Demo mode', short: 'Demo', icon: Presentation, about: 'Show it off: the show, what stays private, ready to go?' },
    ],
  },
  {
    label: 'Setup',
    items: [
      { to: '/robots/add', label: 'Add a robot', icon: Plus, about: 'Pair a robot that has just been switched on' },
      { to: '/firmware', label: 'Build & flash', icon: Cpu, about: 'Wiring, and the files to copy onto the board' },
      { to: '/diagnostics', label: 'Diagnostics', icon: Stethoscope, about: 'Health over time, problems and its files' },
      { to: '/help', label: 'Help', icon: LifeBuoy, about: 'What to check when something doesn\'t work' },
      { to: '/about', label: 'System', icon: Info, about: 'Updates, check-up, backup and password' },
    ],
  },
]
export const navItems = navGroups.flatMap((g) => g.items)
/** The five pages on the phone's tab bar; the rest are behind "More". */
export const tabBar = ['/', '/today', '/remote', '/sound'].map((to) => navItems.find((n) => n.to === to)!)

export function isActivePath(path: string, to: string): boolean {
  if (to === '/') return path === '/' || (path.startsWith('/robots/') && path !== '/robots/add')
  return path === to || path.startsWith(`${to}/`)
}
