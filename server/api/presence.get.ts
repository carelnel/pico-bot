import { guarding } from '../utils/care'
import { presenceOf } from '../utils/quirks'
import { listRobots } from '../utils/robots'

// For other systems (Home Assistant's REST sensor): is anybody at the desk?
export default defineEventHandler(() => {
  const robots = listRobots('paired').map((r) => {
    const p = presenceOf(r)
    return { id: r.id, name: r.name, online: r.online, sensor: Boolean(p), present: p ? p.present : null, minutes: p?.minutes ?? null, guarding: Boolean(guarding(r.id)) }
  })
  return { present: robots.some((r) => r.online && r.present), robots }
})
