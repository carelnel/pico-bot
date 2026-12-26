// The one virtual robot of this browser tab. It lives outside the pages, so it keeps running while
// you move around the portal (change its eyes on Face & chest and watch it change), and stops when
// the tab is closed, like unplugging a robot.
import type { ButtonKey } from '~~/shared/buttons'
import type { RobotSummary } from '~~/shared/protocol'
import { faceLook } from '~~/shared/settings'
import { blankView, defaultParts, VirtualRobot, type Credentials, type VirtualParts } from '~/lib/virtual/engine'
import { BrowserSound, steadySleep } from '~/lib/virtual/sound'

export interface SecureStatus { allowed: boolean; wanted: boolean; open: boolean; port: number; problem: string | null; fingerprint: string | null }
interface Status { robot: RobotSummary | null; firmware: string; secure: SecureStatus }

const ON_KEY = 'pico-bot-virtual-on'
const PARTS_KEY = 'pico-bot-virtual-parts'

const view = reactive(blankView())
const parts = reactive<VirtualParts>({ ...defaultParts })
const quick = ref(false)
const status = ref<Status | null>(null)
const starting = ref(false)
/** What the browser lets this page do with a microphone. */
const mic = ref<'ok' | 'insecure' | 'denied' | 'none'>('none')
/** The browser holds sound back until something is clicked (after a reload). */
const soundLocked = ref(false)
/** Hidden from the corner of the other pages (it keeps running). */
const tuckedAway = ref(false)

let robot: VirtualRobot | null = null
let sound: BrowserSound | null = null
let watching = false

function engine(): VirtualRobot {
  if (robot) return robot
  sound = new BrowserSound()
  const steady = steadySleep()
  robot = new VirtualRobot({ base: '', fetch: (input, init) => fetch(input, init), sleep: steady.sleep, sound }, view)
  try {
    Object.assign(parts, { ...defaultParts, ...(JSON.parse(localStorage.getItem(PARTS_KEY) ?? '{}') as Partial<VirtualParts>) })
  } catch { /* the defaults, then */ }
  robot.parts = { ...parts }
  if (!watching) {
    watching = true
    setInterval(() => {
      mic.value = sound?.mic() ?? 'none'
      soundLocked.value = view.power !== 'off' && Boolean(sound?.locked)
    }, 500)
    // Any click or key gives the browser its reason to let sound through.
    const unlock = () => view.power !== 'off' && sound?.unlock()
    window.addEventListener('pointerdown', unlock)
    window.addEventListener('keydown', unlock)
    // Taken over by another window, or removed: it stays off here until switched on again.
    watch(() => view.link, (link) => (link === 'elsewhere' || link === 'removed') && localStorage.removeItem(ON_KEY))
  }
  mic.value = sound.mic()
  return robot
}

async function refresh(): Promise<Status | null> {
  const s = await $fetch<Status>('/api/virtual').catch(() => null)
  if (s) status.value = s
  return s
}

/** Switches the robot on in this tab: the power-on show, then it is online for the portal like any robot. */
async function switchOn(show = true): Promise<boolean> {
  if (starting.value) return false
  starting.value = true
  try {
    const r = engine()
    // Called from a click, this is what lets the browser play its chime and voice.
    if (show) sound?.unlock()
    const me = await api<Credentials & { robot: RobotSummary }>('/api/virtual', { method: 'POST' })
    if (!me) return false
    if (status.value) status.value.robot = me.robot
    else void refresh()
    // It is a robot of its own, with its own settings (made with it, the first time).
    if (!settingsOf(me.id)?.robots[me.id]) await useSettings().load()
    const settings = settingsOf(me.id)
    localStorage.setItem(ON_KEY, '1')
    tuckedAway.value = false
    r.quick = quick.value
    void r.start(
      { id: me.id, secret: me.secret, session: me.session, firmware: me.firmware },
      { show: show && settings?.startup.enabled !== false, chime: settings?.sound.muted ? 'off' : settings?.startup.chime, volume: settings?.voice.volume, look: settings ? { ...faceLook(settings.face) } : null },
    )
    return true
  } finally {
    starting.value = false
  }
}

function switchOff() {
  robot?.stop()
  view.link = 'ok'
  localStorage.removeItem(ON_KEY)
}

/** After a reload: a robot that was on comes back on (without sound until something is clicked). */
function resume() {
  if (!import.meta.client || view.power !== 'off' || localStorage.getItem(ON_KEY) !== '1') return
  void switchOn(true)
}

function setParts(next: Partial<VirtualParts>) {
  Object.assign(parts, next)
  localStorage.setItem(PARTS_KEY, JSON.stringify(parts))
  void engine().setParts({ ...parts })
}

watch(quick, (q) => robot && (robot.quick = q))

async function setSecure(on: boolean): Promise<SecureStatus | undefined> {
  const s = await api<SecureStatus>('/api/virtual/secure', { method: 'PUT', body: { on } })
  if (s && status.value) status.value.secure = s
  return s
}

/** Asks the browser for the microphone now (it shows its own question), so the first "talk" isn't lost to it. */
async function askForMic(): Promise<boolean> {
  engine()
  try {
    const close = await sound!.listen(() => {})
    close()
    mic.value = sound!.mic()
    return true
  } catch (error) {
    mic.value = sound!.mic()
    useToast().bad((error as Error).message)
    return false
  }
}

export function useVirtualRobot() {
  return {
    view,
    parts,
    quick,
    status,
    starting,
    mic,
    soundLocked,
    tuckedAway,
    on: computed(() => view.power !== 'off'),
    refresh,
    switchOn,
    switchOff,
    resume,
    setParts,
    setSecure,
    askForMic,
    pat: () => engine().pat(),
    hold: () => engine().hold(),
    talkDown: () => engine().talkDown(),
    talkUp: () => engine().talkUp(),
    talkClick: () => engine().talkClick(),
    conversation: () => engine().conversation(),
    endListening: () => engine().endListening(),
    type: (text: string) => engine().type(text),
    setPresent: (present: boolean) => engine().setPresent(present),
    buttonDown: (name: ButtonKey) => engine().buttonDown(name),
    buttonUp: (name: ButtonKey) => engine().buttonUp(name),
    knob: (what: number | 'press' | 'hold') => engine().knob(what),
  }
}
