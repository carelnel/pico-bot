import { VOICE_KEY, libraryJson, wanted } from '../../../utils/voiceLibrary'

// What the people who made a voice wrote about it: the recordings, their licence, the training.
export default defineEventHandler((event) => libraryJson(`/card?key=${encodeURIComponent(wanted(getQuery(event).key, VOICE_KEY, 'a voice name'))}`))
