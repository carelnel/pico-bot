import { AudioLines, BellRing, BookHeart, Bot, CalendarCheck, CalendarDays, ChartColumn, CloudSun, Cpu, Gamepad2, History, House, Info, LibraryBig, LifeBuoy, Lightbulb, MessageSquareQuote, Mic, MicVocal, MonitorPlay, Music, Palette, PartyPopper, Plane, Plus, Pointer, Presentation, Puzzle, Smartphone, Smile, Sparkles, Stethoscope, Usb } from '@lucide/vue'
import type { Component } from 'vue'
import type { RobotSection } from '~~/shared/robotSettings'

export interface NavItem {
  to: string
  label: string
  /** A shorter name for the phone's tab bar. */
  short?: string
  icon: Component
  /** One line on what is there, for the phone menu and the search. */
  about: string
  /** The page is about one robot at a time: it names that robot at the top, and is opened afresh for another. */
  perRobot?: boolean
  /** What "copy to another robot" takes along from this page: whole sections, or only these values of them. */
  copies?: { sections: RobotSection[]; keys?: string[] }
}
/** Pages that belong together, folded behind one line of the menu. */
export interface NavFolder {
  key: string
  label: string
  icon: Component
  items: NavItem[]
}
export type NavEntry = NavItem | NavFolder
export interface NavGroup {
  key: 'everyday' | 'robot' | 'shared' | 'setup'
  label: string
  entries: NavEntry[]
}

// The pages, grouped by what you came to do: things for every day, the settings of one robot (the
// one named above them in the menu), what all robots share, and setting up. Pages that
// belong together share one line that folds open, so the whole menu fits on a screen: put a new page
// in the folder it belongs to rather than on a line of its own. The sidebar, the phone menu and the
// search all read this.
export const navGroups: NavGroup[] = [
  {
    key: 'everyday',
    label: 'Everyday',
    entries: [
      { to: '/', label: 'My robots', short: 'Robots', icon: House, about: 'Every robot, and how each one is doing' },
      { to: '/today', label: 'Today', icon: CalendarCheck, about: 'Timers, reminders, calendar, lists and notes' },
      { to: '/remote', label: 'Remote', icon: Gamepad2, about: 'Talk to it and play with it from your phone', perRobot: true },
      { to: '/play', label: 'Games & stories', short: 'Play', icon: Puzzle, about: 'Twenty questions, a quiz, stories it acts out, a stretch', perRobot: true },
      { to: '/music', label: 'Music', icon: Music, about: 'Spotify, radio stations and your own files' },
    ],
  },
  {
    key: 'robot',
    label: 'Robot settings',
    entries: [
      { to: '/studio', label: 'Face & chest', short: 'Look', icon: Palette, about: 'Eyes, colours, clock faces and chest drawings', perRobot: true, copies: { sections: ['face', 'chest', 'clock', 'startup', 'motion'] } },
      {
        key: 'voice',
        label: 'Voice & hearing',
        icon: Mic,
        items: [
          { to: '/voice', label: 'Voice', icon: Mic, about: 'How it hears, speaks and how robotic it sounds', perRobot: true, copies: { sections: ['voice'] } },
          { to: '/wake', label: 'Wake word', icon: AudioLines, about: 'Call it by name instead of pressing a button', perRobot: true, copies: { sections: ['wake'] } },
          { to: '/mic', label: 'Mic & speaker', short: 'Mic', icon: MicVocal, about: 'How loud it hears you: a live level, a recording, the right setting', perRobot: true },
          { to: '/voices', label: 'Voice library', short: 'Voices', icon: LibraryBig, about: 'Browse, hear and download voices from Hugging Face' },
        ],
      },
      {
        key: 'character',
        label: 'Personality & brain',
        icon: Smile,
        items: [
          { to: '/personality', label: 'Personality', icon: Smile, about: 'Who it is and how it talks', perRobot: true, copies: { sections: ['ai'], keys: ['personality'] } },
          { to: '/ai', label: 'Brain (AI)', icon: Sparkles, about: 'Claude, OpenAI or your own, for real conversation', perRobot: true, copies: { sections: ['ai', 'chat'] } },
          { to: '/quirks', label: 'Quirks & habits', icon: PartyPopper, about: 'Fidgets, moods, greetings and little routines', perRobot: true, copies: { sections: ['quirks', 'presence'] } },
        ],
      },
      {
        key: 'sound',
        label: 'Sound & buttons',
        icon: BellRing,
        items: [
          { to: '/sound', label: 'Sound & alerts', short: 'Sound', icon: BellRing, about: 'Volume, brightness, mute and what it tells you', perRobot: true, copies: { sections: ['sound', 'day'] } },
          { to: '/buttons', label: 'Buttons', icon: Pointer, about: 'What a tap, double tap, triple tap or long press on its base does', perRobot: true, copies: { sections: ['buttons'] } },
        ],
      },
    ],
  },
  {
    key: 'shared',
    label: 'Shared by all robots',
    entries: [
      { to: '/commands', label: 'Things to say', icon: MessageSquareQuote, about: 'Everything they answer, and your own commands' },
      {
        key: 'memory',
        label: 'Memory & stats',
        icon: BookHeart,
        items: [
          { to: '/memory', label: 'Memory', icon: BookHeart, about: 'What they know about you, and the diary' },
          { to: '/stats', label: 'Stats', icon: ChartColumn, about: 'How much you two get up to, and badges' },
        ],
      },
      {
        key: 'calendar',
        label: 'Home & calendar',
        icon: CalendarDays,
        items: [
          { to: '/smart-home', label: 'Smart home', icon: Lightbulb, about: 'Lights, plugs and more by voice, through Home Assistant' },
          { to: '/integrations', label: 'Weather & calendar', icon: CloudSun, about: 'Your place, your calendars and other systems' },
          { to: '/phone', label: 'Phone alerts', short: 'Phone', icon: Smartphone, about: 'Reminders on your phone when you are out' },
        ],
      },
      {
        key: 'away',
        label: 'Away & demo',
        icon: Plane,
        items: [
          { to: '/away', label: 'Away from home', short: 'Away', icon: Plane, about: 'Take one to the office: an away address, and encryption' },
          { to: '/demo', label: 'Demo mode', short: 'Demo', icon: Presentation, about: 'Show it off: the show, what stays private, ready to go?' },
        ],
      },
    ],
  },
  {
    key: 'setup',
    label: 'Setup',
    entries: [
      {
        key: 'robots',
        label: 'Set up a robot',
        icon: Cpu,
        items: [
          { to: '/robots/add', label: 'Add a robot', icon: Plus, about: 'Pair a robot that has just been switched on' },
          { to: '/firmware', label: 'Build & flash', icon: Cpu, about: 'Wiring, and the files to copy onto the board' },
          { to: '/virtual', label: 'Virtual robot', short: 'Virtual', icon: MonitorPlay, about: 'A robot in your browser: try everything before the parts arrive' },
        ],
      },
      {
        key: 'help',
        label: 'Help & repair',
        icon: LifeBuoy,
        items: [
          { to: '/help', label: 'Help', icon: LifeBuoy, about: 'What to check when something doesn\'t work' },
          { to: '/diagnostics', label: 'Diagnostics', icon: Stethoscope, about: 'Health over time, problems and its files', perRobot: true },
          { to: '/changes', label: 'Earlier settings', short: 'Changes', icon: History, about: 'What you changed and when, with a way back' },
          { to: '/cable', label: 'USB cable', short: 'Cable', icon: Usb, about: 'What a robot says over the cable, and what it means' },
        ],
      },
      { to: '/about', label: 'System', icon: Info, about: 'Updates, check-up, backup and password' },
    ],
  },
]
export const isFolder = (entry: NavEntry): entry is NavFolder => 'items' in entry
export const navFolders = navGroups.flatMap((g) => g.entries.filter(isFolder))
export const navItems = navGroups.flatMap((g) => g.entries.flatMap((e) => (isFolder(e) ? e.items : [e])))
/** The settings that are one robot's own, as its overview lists them. */
export const robotSettingsPages = navItems.filter((n) => n.perRobot && !['/remote', '/play'].includes(n.to))
/** The five pages on the phone's tab bar; the rest are behind "More". */
export const tabBar = ['/', '/today', '/remote', '/sound'].map((to) => navItems.find((n) => n.to === to)!)

/** The robot's own page: first in its group in the menu, whichever robot that is. */
export const ownPage = (robotId: string): NavItem => ({ to: `/robots/${robotId}`, label: 'Overview', icon: Bot, about: 'What it is doing, its parts, Wi-Fi and history' })

export function isActivePath(path: string, to: string): boolean {
  if (to === '/') return path === '/'
  return path === to || path.startsWith(`${to}/`)
}
export const itemFor = (path: string): NavItem | undefined => navItems.find((n) => isActivePath(path, n.to))
export const perRobot = (path: string): boolean => Boolean(itemFor(path)?.perRobot)
export const folderFor = (path: string): NavFolder | undefined => navFolders.find((f) => f.items.some((n) => isActivePath(path, n.to)))
