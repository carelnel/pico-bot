import { removeHabit } from '../../utils/habits'

export default defineEventHandler((event) => ({ ok: removeHabit(String(getRouterParam(event, 'id'))) }))
