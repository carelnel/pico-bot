import type { CustomChestAnimation } from '~~/shared/chest'
import type { ShowScore, ShowStep } from '~~/shared/demo'
import { actMs } from '~~/shared/demo'
import { framesToRows, hexToFrames } from '~~/shared/marquee'

/**
 * Plays the show in the browser, step by step, the way firmware/show.py plays it on the robot:
 * the same score, the same timings. What it returns goes straight into <RobotPreview>.
 */
export function useShowPlayer() {
  const look = reactive({
    expression: 'happy',
    chest: 'heartbeat',
    thinking: false,
    text: null as string[] | null,
    /** null: the eyes. '': its own clock face. Otherwise that clock face. */
    clock: null as string | null,
    /** A picture, by its id: the logo. */
    picture: '',
    custom: [] as CustomChestAnimation[],
  })
  const gesture = ref<string | null>(null)
  const playing = ref(false)
  /** Which act is on, and how far the whole thing is (0 to 1). */
  const act = ref('')
  const progress = ref(0)
  /** A short tune, for the page to play if it likes. */
  const onTune = ref<((notes: number[]) => void) | null>(null)

  let timer: ReturnType<typeof setTimeout> | undefined
  let run = 0
  let scrolls = 0

  function apply(step: ShowStep) {
    const [op] = step
    if (op === 'f') Object.assign(look, { expression: step[1], thinking: false, text: null, clock: null, picture: '' })
    else if (op === 'p') Object.assign(look, { picture: step[1], thinking: false, text: null, clock: null })
    else if (op === 'c') look.chest = step[1]
    else if (op === 'm') {
      // Scrolling words: shown as a drawn animation of the moment, like the frames the robot is sent.
      const key = `custom-show${++scrolls}`
      look.custom = [{ key, label: 'Message', color: '#ff5a4d', frameMs: step[2], frames: framesToRows(hexToFrames(step[1])) }]
      look.chest = key
    } else if (op === 'g') {
      gesture.value = null
      nextTick(() => (gesture.value = step[1]))
    } else if (op === 't') Object.assign(look, { text: step.slice(1) as string[], thinking: false, clock: null, picture: '' })
    else if (op === 'n') Object.assign(look, { thinking: Boolean(step[1]), text: null, clock: null, picture: '' })
    else if (op === 'k') Object.assign(look, { clock: step[1], thinking: false, text: null, picture: '' })
    else if (op === 'b') onTune.value?.(step.slice(1) as number[])
  }

  function reset() {
    Object.assign(look, { expression: 'happy', chest: 'heartbeat', thinking: false, text: null, clock: null, picture: '', custom: [] })
    gesture.value = 'center'
    act.value = ''
    progress.value = 0
  }

  function stop() {
    run++
    clearTimeout(timer)
    playing.value = false
    reset()
  }

  function play(score: ShowScore) {
    stop()
    const mine = run
    const total = score.reduce((sum, a) => sum + actMs(a), 0) || 1
    let passed = 0
    const steps = score.flatMap((a) => a.s.map((s) => ({ act: a.k, s })))
    let i = 0
    playing.value = true
    const next = () => {
      if (mine !== run) return
      while (i < steps.length) {
        const { act: k, s } = steps[i++]!
        act.value = k
        if (s[0] === 'w') {
          passed += s[1]
          const upTo = passed / total
          timer = setTimeout(() => {
            progress.value = upTo
            next()
          }, s[1])
          return
        }
        apply(s)
      }
      playing.value = false
      reset()
    }
    next()
  }

  onBeforeUnmount(stop)
  return { look, gesture, playing, act, progress, play, stop, onTune }
}
