import { speechJson } from '../../../utils/speech'

// Downloads a built-in openWakeWord model now (otherwise it downloads the first time it's used).
export default defineEventHandler(async (event) => speechJson(`/wake/models/${encodeURIComponent(getRouterParam(event, 'key')!)}`, { method: 'POST' }))
