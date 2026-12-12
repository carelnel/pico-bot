import { speechJson } from '../../../utils/speech'

// Downloads a Piper voice onto the server (tens of MB, from Hugging Face).
export default defineEventHandler((event) => speechJson(`/tts/voices/${encodeURIComponent(getRouterParam(event, 'key')!)}`, { method: 'POST' }))
