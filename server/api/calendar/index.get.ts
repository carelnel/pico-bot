import { upcomingEvents } from '../../utils/calendar'

export default defineEventHandler((event) => upcomingEvents(getQuery(event).refresh === '1'))
