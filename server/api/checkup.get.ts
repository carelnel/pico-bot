import { FIRMWARE_VERSION } from '../utils/firmware'
import { hasFfmpeg, spotifyConnected } from '../utils/music'
import { speakerStatus } from '../utils/soloist'
import { copiesState } from '../utils/copies'
import { aiReady } from '../utils/ai'
import { aiModels } from '../utils/aiModels'
import { sameModel } from '../utils/localAi'
import { passwordSet } from '../utils/auth'
import { listRobots } from '../utils/robots'
import { getSettings, settingsFor } from '../utils/settings'
import { speechStatus } from '../utils/speech'
import { getWeather } from '../utils/weather'
import { listReports, signalWords } from '../utils/diagnostics'
import { aiName } from '../../shared/models'
import { compareVersions, knownRelease, updateState } from '../utils/updates'

interface Check { key: string; label: string; state: 'good' | 'warn' | 'bad' | 'off'; detail: string; to?: string; setup?: boolean }

// One look at whether everything is working, with a link to where each thing is fixed. The home
// page uses the `setup` ones as its "finish setting up" list.
export default defineEventHandler(async (): Promise<{ checks: Check[]; version: string }> => {
  const settings = getSettings()
  const checks: Check[] = []
  // The virtual robot is for trying things out: it is not "a robot" for this list, and is never behind or out of reach.
  const robots = listRobots('paired').filter((r) => !r.virtual)
  const online = robots.filter((r) => r.online)
  checks.push(!robots.length
    ? { key: 'robot', label: 'A robot', state: 'bad', detail: 'None paired yet.', to: '/robots/add', setup: true }
    : { key: 'robot', label: robots.length === 1 ? robots[0]!.name : `${robots.length} robots`, state: online.length ? 'good' : 'warn', detail: online.length ? `${online.length === robots.length ? 'Online' : `${online.length} of ${robots.length} online`}.` : 'Paired, but not online right now.', to: '/', setup: true })
  const old = robots.filter((r) => updateState(r) === 'wifi' || updateState(r) === 'cable')
  if (robots.length) {
    checks.push(old.length
      ? { key: 'firmware', label: 'Robot software', state: 'warn', detail: `${old.map((r) => `${r.name} runs ${r.firmware}`).join(', ')}; the newest is ${FIRMWARE_VERSION}.`, to: `/robots/${old[0]!.id}` }
      : { key: 'firmware', label: 'Robot software', state: 'good', detail: `Up to date (${FIRMWARE_VERSION}).` })
  }

  for (const r of online) {
    const signal = signalWords(r.state.rssi)
    if (signal.state === 'bad') checks.push({ key: `wifi-${r.id}`, label: `${r.name}'s Wi-Fi`, state: 'warn', detail: `Weak signal (${r.state.rssi} dBm): speech may stutter. Move it or the router closer.`, to: '/diagnostics' })
  }
  const troubles = listReports(50).filter((r) => r.level !== 'info' && Date.now() - Date.parse(r.createdAt) < 86400_000)
  checks.push(troubles.length
    ? { key: 'problems', label: 'Problems', state: troubles.some((r) => r.level === 'crash' || r.level === 'error') ? 'bad' : 'warn', detail: `${troubles.length} in the last day. The newest: ${troubles[0]!.title}`, to: '/diagnostics' }
    : { key: 'problems', label: 'Problems', state: 'good', detail: 'None in the last day.', to: '/diagnostics' })
  const release = knownRelease()
  const version = useRuntimeConfig().public.version as string
  if (release && compareVersions(release.version, version) > 0) checks.push({ key: 'server', label: 'Server version', state: 'warn', detail: `${release.version} is out; this is ${version}.`, to: '/about' })

  const copies = copiesState()
  if (copies.place) {
    checks.push(copies.error
      ? { key: 'copies', label: 'Backups somewhere else', state: 'warn', detail: copies.error, to: '/about#backups-somewhere-else' }
      : { key: 'copies', label: 'Backups somewhere else', state: 'good', detail: 'The newest one arrived.', to: '/about#backups-somewhere-else' })
  }

  const speech = await speechStatus()
  const detail = (speech.detail ?? {}) as { voicesInstalled?: string[]; wakeWord?: boolean }
  checks.push(speech.ok
    ? { key: 'speech', label: 'Speech service', state: 'good', detail: 'Running.' }
    : { key: 'speech', label: 'Speech service', state: 'bad', detail: 'Not answering, so the robot can\'t talk or listen. On the server: pico-bot status.', to: '/about' })
  if (speech.ok) {
    const voices = detail.voicesInstalled ?? []
    checks.push(voices.length
      ? { key: 'voice', label: 'A voice', state: 'good', detail: `${voices.length} installed.`, to: '/voice', setup: true }
      : { key: 'voice', label: 'A voice', state: 'bad', detail: 'No voice is installed yet.', to: '/voice', setup: true })
  }

  // Each robot has its own brain and wake word. (With no robot yet: what the first one starts with.)
  const each = robots.length ? robots.map((r) => ({ name: r.name, ...settingsFor(r.id) })) : [{ name: '', ...settingsFor(null) }]
  const names = (some: typeof each) => some.length === each.length ? '' : some.map((s) => s.name).join(' and ')
  const thinking = each.filter((s) => s.ai.provider !== 'none')
  const lacking = thinking.filter((s) => !aiReady(s))
  const brains = [...new Set(thinking.map((s) => aiName(s.ai.provider)))].join(' and ').replace(/^./, (c) => c.toUpperCase())
  // An AI of your own can be switched off, or have lost its model.
  const own = thinking.filter((s) => s.ai.provider === 'local' && aiReady(s))
  const has = own.length ? await aiModels('local', settings.ai.localUrl) : null
  const gone = own.filter((s) => has?.live && !has.models.some((m) => sameModel(m.id, s.ai.localModel)))
  const ownProblem = has && !has.live ? `Your own AI at ${settings.ai.localUrl} can't be used: ${has.problem}` : gone.length ? `Your own AI doesn't have the model ${gone[0]!.ai.localModel}. Download it there, or pick another.` : ''
  checks.push(!thinking.length
    ? { key: 'ai', label: 'Brain (AI)', state: 'off', detail: 'Switched off: it answers the built-in commands only.', to: '/ai', setup: true }
    : ownProblem
      ? { key: 'ai', label: 'Brain (AI)', state: 'bad', detail: ownProblem, to: '/ai', setup: true }
    : !lacking.length
      ? { key: 'ai', label: 'Brain (AI)', state: 'good', detail: `${brains}, ready to answer${names(thinking) ? `, for ${names(thinking)}` : ''}.`, to: '/ai', setup: true }
      : { key: 'ai', label: 'Brain (AI)', state: 'bad', detail: `The AI${names(lacking) ? ` ${names(lacking)} uses` : ''} ${lacking.some((s) => s.ai.provider !== 'local') ? 'has no key yet' : 'needs an address and a model'}, so it can only answer the built-in commands.`, to: '/ai', setup: true })

  if (!settings.weather.enabled || settings.weather.latitude === null) {
    checks.push({ key: 'weather', label: 'Weather', state: 'off', detail: 'No place chosen yet.', to: '/integrations', setup: true })
  } else {
    const report = await getWeather().catch(() => null)
    checks.push(report
      ? { key: 'weather', label: 'Weather', state: 'good', detail: `Working for ${settings.weather.place}.`, to: '/integrations', setup: true }
      : { key: 'weather', label: 'Weather', state: 'warn', detail: 'The forecast isn\'t arriving. Is the server online?', to: '/integrations', setup: true })
  }

  const waking = each.filter((s) => s.wake.enabled)
  const unheard = detail.wakeWord === false && waking.some((s) => s.wake.engine !== 'whisper')
  checks.push(waking.length
    ? { key: 'wake', label: 'Wake word', state: unheard ? 'warn' : 'good', detail: unheard ? 'Switched on, but the listener isn\'t loaded on the server.' : `Switched on${names(waking) ? ` for ${names(waking)}` : ''}.`, to: '/wake', setup: true }
    : { key: 'wake', label: 'Wake word', state: 'off', detail: 'Off: you press the talk button (or hold its head) to speak.', to: '/wake', setup: true })

  const music = settings.music
  const connected = spotifyConnected()
  checks.push({ key: 'ffmpeg', label: 'Music on its own speaker', state: hasFfmpeg() ? 'good' : 'warn', detail: hasFfmpeg() ? `ffmpeg is installed; ${music.stations.length} radio station${music.stations.length === 1 ? '' : 's'}.` : 'Needs ffmpeg on the server: apt install ffmpeg (the installer adds it on the next update).', to: '/music' })
  checks.push({ key: 'spotify', label: 'Spotify by voice', state: connected ? 'good' : 'off', detail: connected ? 'Connected.' : 'Not connected.', to: '/music', setup: true })
  const speaker = speakerStatus()
  if (speaker.on) {
    const wrong = ['problem', 'packages', 'key'].includes(speaker.state)
    checks.push({ key: 'spotify-speaker', label: 'Spotify on the robot\'s speaker', state: wrong ? 'warn' : 'good', detail: speaker.problem ?? (wrong ? 'The set-up isn\'t finished.' : speaker.state === 'waiting' ? `Pick ${speaker.name} in the Spotify app once.` : speaker.state === 'ready' ? `${speaker.name} is in the Spotify app.` : 'Starting.'), to: '/music' })
  }
  checks.push({ key: 'password', label: 'Portal password', state: passwordSet() ? 'good' : 'off', detail: passwordSet() ? 'Set.' : 'None: anyone on your network can open the portal. Fine at home.', to: '/about' })
  return { checks, version: useRuntimeConfig().public.version as string }
})
