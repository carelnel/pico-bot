import { speechJson } from '../../utils/speech'

// Piper's whole voice catalogue (language, accent, quality, speakers), and which are on this server.
export default defineEventHandler(() => speechJson('/tts/voices'))
