// Guest links: the Remote page, and nothing else, for somebody who doesn't have the portal's password.

export interface GuestLink {
  id: string
  /** Who it is for: "Housemate", "Office". */
  name: string
  /** Which robots; empty for all of them, new ones too. */
  robots: string[]
  /** May ask it about the owner's calendar, reminders, lists and memories. */
  day: boolean
  /** May use the owner's own commands (which can call other systems in the house), and the lights and devices in Home Assistant. */
  own: boolean
  /** When the link stops working (ISO), or '' for never. */
  until: string
  createdAt: string
  lastUsed: string | null
}

/** How long a link lasts, in days. */
export const guestSpans = [
  { days: 1, label: 'A day' },
  { days: 7, label: 'A week' },
  { days: 30, label: 'A month' },
  { days: 0, label: 'Until I remove it' },
] as const

/** Commands of the robot a guest can give: everything on the Remote page, and nothing that restarts, updates or rewires it. */
export const guestCommands = ['expression', 'react', 'eyes', 'chest', 'matrix', 'say', 'gesture', 'text', 'sleep', 'clock'] as const

/** Things to say to it that are never for a guest, whatever the link allows. ("Repeat that" would give away what the owner was just told; a look changes the robot's settings, and the pictures are the owner's own.) */
export const guestNever = ['repeat', 'guard_start', 'guard_stop', 'update_self', 'speedtest', 'look_wear', 'look_own', 'picture_show']
