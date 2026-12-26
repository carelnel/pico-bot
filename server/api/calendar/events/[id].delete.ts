import { allLocalEvents, changeEvent } from '../../../utils/calendar'

// Takes something out of the robot's own calendar, and out of the CalDAV calendar if it was written there.
export default defineEventHandler(async (event) => {
  const row = allLocalEvents().find((e) => e.id === Number(getRouterParam(event, 'id')))
  if (!row) return { ok: true, result: 'ok' }
  const result = await changeEvent({ calendar: '', title: row.title, start: row.start_at, end: row.end_at, allDay: Boolean(row.all_day), localId: row.id }, null)
  return { ok: true, result }
})
