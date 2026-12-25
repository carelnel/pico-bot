import { warmSpeech } from '../utils/speech'

// Has Whisper and the voice in memory before the first question, and after a change on the Voice page.
export default defineNitroPlugin((nitro) => {
  if (process.env.PICO_BOT_WARM_SPEECH === 'off') return
  const first = setTimeout(() => void warmSpeech(), 4000)
  const timer = setInterval(() => void warmSpeech(), 60_000)
  first.unref()
  timer.unref()
  nitro.hooks.hook('close', () => {
    clearTimeout(first)
    clearInterval(timer)
  })
})
