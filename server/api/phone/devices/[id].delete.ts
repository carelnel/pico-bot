import { removeDevice } from '../../../utils/phone'

export default defineEventHandler((event) => ({ ok: removeDevice(getRouterParam(event, 'id') ?? '') }))
