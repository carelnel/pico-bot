import { cancelReminder } from '../../utils/reminders'

export default defineEventHandler((event) => ({ ok: cancelReminder(Number(getRouterParam(event, 'id'))) }))
