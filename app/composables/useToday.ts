import type { Settings } from '~~/shared/settings'
import type { Fact } from '~/lib/facts'

export interface TodayReminder { id: number; robotId: string | null; kind: 'reminder' | 'alarm' | 'timer'; text: string; dueAt: string; repeat: string; seconds: number | null; status: string; source: string; createdAt: string; firedAt: string | null }
export interface TodayItem { id: number; list: string; text: string; done: boolean; createdAt: string }
export interface TodayEvent { calendar: string; title: string; start: string; end: string; allDay: boolean; location?: string; localId?: number }
export interface TodayNote { id: number; robotId: string | null; kind: string; text: string; delivery: string; createdAt: string; deliveredAt: string | null }
export interface Worn { theme: string | null; expression: string | null; chest: string | null; season: string | null; why: string }
export interface TodayRobot {
  id: string
  name: string
  online: boolean
  firmware: string | null
  ringing: boolean
  /** With a presence sensor: whether somebody is there. null without one. */
  present: boolean | null
  focus: { phase: 'focus' | 'break'; endsAt: string; seconds: number; round?: number; rounds?: number; pausedLeft?: number } | null
  mood: { key: string; label: string; why: string; emoji: string; expression: string }
  days: number
  special: string | null
  /** Today's own occasion ("birthday_owner"), for the looks that go with it. */
  occasion: string | null
  /** What it wears at rest right now instead of what was chosen (only when the day may change its look), and why. */
  worn: Worn | null
  nextFidgetIn: number | null
  /** Its own sound mode and mute, and whether its night mode is on. */
  sound: { mode: Settings['sound']['mode']; night: boolean; muted: boolean; until: string }
}
export interface Today {
  /** A demo is on: by the switch, or because these robots are away from home. */
  demo?: { on: boolean; until: string; away: string[] }
  now: string
  timeZone: string
  reminders: TodayReminder[]
  past: TodayReminder[]
  /** What is on each list, by the list's id. The first two are always there. */
  lists: { shopping: TodayItem[]; todo: TodayItem[]; [own: string]: TodayItem[] }
  listNames: { id: string; name: string; own: boolean }[]
  memories: { id: number; text: string; createdAt: string }[]
  /** What is coming up from its memory, nearest first. */
  dates: Fact[]
  events: TodayEvent[]
  ownEvents: number
  notifications: TodayNote[]
  weather: { icon: string; temp: number; unit: string; hi: number | null; lo: number | null } | null
  robots: TodayRobot[]
}

const today = ref<Today | null>(null)
/** During a demo the portal hides your own things until you ask to see them (for this visit only). */
export const demoReveal = ref(false)
/** False once the server has failed to answer twice in a row: the portal says so instead of showing stale things as current. */
const reachable = ref(true)
let misses = 0
/** A request could not get through at all (not an error answer): say so at once. */
export function serverSilent() {
  reachable.value = false
}

/** What is going on right now: reminders, lists, the sound mode and each robot's state. Shared by every page. */
export function useToday() {
  async function refresh() {
    const t = await $fetch<Today>('/api/today', { timeout: 7000 }).catch(() => null)
    if (t) {
      today.value = t
      misses = 0
      reachable.value = true
    } else if (++misses >= 2) reachable.value = false
    return t
  }
  return { today, refresh, reachable }
}
