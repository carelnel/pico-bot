import { knownEvents, allLocalEvents } from '../utils/calendar'
import { focusFor } from '../utils/day'
import { isRinging, recentNotifications, soundNow } from '../utils/notify'
import { quirkStatus } from '../utils/quirks'
import { allLists, isOwnList } from '../utils/lists'
import { listItems, memories, pastReminders, pendingReminders } from '../utils/reminders'
import { listRobots } from '../utils/robots'
import { getSettings, settingsFor, timeZone } from '../utils/settings'
import { upcomingDates, withNext } from '../utils/dates'
import { robotWeatherNow } from '../utils/weather'
import { demoFor } from '../utils/demo'
import { guestOf, mayUse } from '../utils/guests'
import { demoSwitchedOn } from '../../shared/demo'

// Everything the Today page and the quick controls show, in one go: what's coming up, the lists,
// what the robot was told to remember, what it told you lately, and how each robot is doing.
export default defineEventHandler((event) => {
  const settings = getSettings()
  const guest = guestOf(event)
  const robots = listRobots('paired').filter((r) => !guest || mayUse(guest, r.id))
  // A guest gets what the picture of the robot needs, and nothing of the owner's day.
  if (guest) {
    return {
      now: new Date().toISOString(), timeZone: timeZone() ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
      reminders: [], past: [], lists: { shopping: [], todo: [] }, memories: [], events: [], ownEvents: 0, notifications: [], weather: robotWeatherNow(),
      robots: robots.map((r) => {
        const { dressed } = quirkStatus(r)
        return { id: r.id, name: r.name, online: r.online, ringing: isRinging(r.id), dressed: dressed && { theme: dressed.theme, why: '' }, sound: soundNow(settingsFor(r.id)) }
      }),
    }
  }
  return {
    // A demo is on (the switch, or a robot away from home): the portal tucks your own things away too.
    demo: { on: demoSwitchedOn(settings.demo), until: settings.demo.until, away: robots.filter((r) => r.online && demoFor(r, settings).why === 'away').map((r) => r.name) },
    now: new Date().toISOString(),
    timeZone: timeZone() ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
    reminders: pendingReminders(),
    past: pastReminders(12),
    lists: Object.fromEntries(allLists().map((l) => [l.id, listItems(l.id, true)])),
    listNames: allLists().map((l) => ({ ...l, own: isOwnList(l.id) })),
    memories: memories(),
    // The dates in its memory that are coming up, for beside the reminders: with the switch that is also on the Memory page.
    dates: upcomingDates().map((d) => withNext(d.fact)),
    events: knownEvents().slice(0, 30),
    ownEvents: allLocalEvents().length,
    notifications: recentNotifications(30),
    weather: robotWeatherNow(),
    robots: robots.map((r) => ({ id: r.id, name: r.name, online: r.online, firmware: r.firmware, ringing: isRinging(r.id), focus: focusFor(r.id), present: r.state.present ?? null, sound: soundNow(settingsFor(r.id)), ...quirkStatus(r) })),
  }
})
