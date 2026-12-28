// Talking to a robot through this phone's (or computer's) microphone, from the Remote page. The
// recording goes up a piece at a time, and each answer says whether the server has heard the end of
// the sentence. The robot gives the answer itself; nothing is played here.
import { BrowserSound } from '~/lib/virtual/sound'

export type TalkStage = 'idle' | 'opening' | 'listening' | 'thinking'
export interface PhoneAnswer { heard: string; say: string }

/** The server ends a recording sooner than this (its longest is two minutes); only a page that lost it gets here. */
const LONGEST_S = 125
/** A fifth of a second of sound per piece. */
const PIECE = 3200

export function usePhoneTalk(robotId: Ref<string | null>) {
  const stage = ref<TalkStage>('idle')
  const level = ref(0)
  let sound: BrowserSound | null = null
  let stopping = false
  let cancelled = false
  let gone = false

  /** Records until the speaker stops, and answers what was heard and said. Undefined when it was cancelled or went wrong (which it has said). */
  async function talk(): Promise<PhoneAnswer | undefined> {
    const id = robotId.value
    if (!id || stage.value !== 'idle') return
    stage.value = 'opening'
    stopping = cancelled = false
    sound ??= new BrowserSound()
    // Some phones only open the microphone's sound from the tap itself, not from a moment after it.
    sound.unlock()
    const name = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('')
    let waiting: Int16Array[] = []
    let waitingSize = 0
    let first = true
    let failed: unknown = null
    let sending: Promise<void> | null = null

    const send = async () => {
      const body = new Int16Array(waitingSize)
      let at = 0
      for (const p of waiting) {
        body.set(p, at)
        at += p.length
      }
      waiting = []
      waitingSize = 0
      const headers: Record<string, string> = { 'content-type': 'application/octet-stream', 'x-talk': name }
      if (first) headers['x-first'] = '1'
      first = false
      try {
        const { end } = await $fetch<{ end: boolean }>(`/api/robots/${id}/listen`, { method: 'POST', headers, body: body.buffer as ArrayBuffer })
        if (end) stopping = true
      } catch (error) {
        failed = error
      }
      sending = null
    }

    try {
      await sound.record(LONGEST_S, () => !stopping && !cancelled && !failed, (l) => (level.value = l), (samples) => {
        waiting.push(samples)
        waitingSize += samples.length
        if (!sending && waitingSize >= PIECE) sending = send()
      }, () => {
        if (stage.value === 'opening') stage.value = 'listening'
        return 0
      })
    } catch (error) {
      if (!gone) useToast().bad((error as Error).message)
      stage.value = 'idle'
      return
    } finally {
      level.value = 0
    }
    stage.value = 'thinking'
    try {
      if (sending) await sending
      if (!failed && !cancelled && waitingSize) await send()
      // Not a word was sent: there is nothing to answer, or to take back.
      if (first) return cancelled ? undefined : { heard: '', say: '' }
      if (failed) {
        if (!gone) useToast().bad(errorText(failed))
        return
      }
      const answer = await api<PhoneAnswer>(`/api/robots/${id}/heard`, { method: 'POST', body: { talk: name, cancel: cancelled } })
      return cancelled ? undefined : answer
    } finally {
      stage.value = 'idle'
    }
  }

  onBeforeUnmount(() => {
    gone = true
    cancelled = true
  })

  return {
    stage,
    level,
    talk,
    /** "I'm done": what was said so far is the question. */
    finish: () => { stopping = true },
    /** "Never mind": nothing is asked. */
    cancel: () => { cancelled = true },
    /** What this browser lets the page do with a microphone. */
    mic: () => (sound ??= new BrowserSound()).mic(),
  }
}
