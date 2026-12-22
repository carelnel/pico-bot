import { ownCalendarIcs } from '../../utils/calendar'

// The robot's own calendar as a feed: subscribe to this address in Google Calendar, Apple Calendar
// or Outlook and what you tell the robot shows up there too.
export default defineEventHandler((event) => {
  setHeader(event, 'content-type', 'text/calendar; charset=utf-8')
  setHeader(event, 'cache-control', 'no-cache')
  return ownCalendarIcs()
})
