import { allLocalEvents } from '../../../utils/calendar'

// The robot's own calendar: what you asked it to put in ("add lunch with Sam on Friday at one").
export default defineEventHandler(() => allLocalEvents().map((e) => ({ id: e.id, title: e.title, start: e.start_at, end: e.end_at, allDay: Boolean(e.all_day), location: e.location, source: e.source })))
