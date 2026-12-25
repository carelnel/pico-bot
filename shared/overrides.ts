// Before 0.16 a robot shared every setting with the others, apart from a handful of exceptions kept
// in one JSON object on its row. This turns those into the settings a robot has of its own now, so
// that after the update every robot looks, sounds and behaves as it did.
import { effectPreset } from './effects'
import { faceTheme, retiredThemes } from './face'
import type { RobotSettings } from './robotSettings'
import { defaultSettings } from './settings'

export function fromOverrides(raw: unknown, saved: Record<string, Record<string, unknown>> = {}): RobotSettings {
  const o = { ...(raw && typeof raw === 'object' ? raw : {}) } as Record<string, unknown>
  const text = (key: string) => (typeof o[key] === 'string' && o[key] ? (o[key] as string) : undefined)
  const out: Record<string, Record<string, unknown>> = {}
  const set = (section: string, values: Record<string, unknown>) => (out[section] = { ...out[section], ...values })
  const quirksOff: Record<string, boolean> = {}

  const theme = text('faceTheme')
  if (theme && !retiredThemes.includes(theme)) {
    set('face', { theme })
    // Its own theme brought that theme's colours, unless it was the shared one all the same.
    if (theme !== (saved.face?.theme ?? defaultSettings.face.theme)) {
      const t = faceTheme(theme)
      set('face', { eyeColor: t.eyeColor, backgroundColor: t.backgroundColor, accentColor: t.accentColor })
    }
    // What was set by hand beat the party face, the mood on its face and the day on its chest.
    quirksOff.dressUp = false
  }
  for (const key of ['eyeColor', 'backgroundColor', 'shell', 'idleExpression']) if (text(key)) set('face', { [key]: text(key) })
  if (text('idleExpression')) quirksOff.moodFace = false
  if (text('idleAnimation')) {
    set('chest', { idleAnimation: text('idleAnimation') })
    if (text('idleAnimation') === 'heartbeat') quirksOff.dayChest = false
  }
  if (text('clockFace')) set('clock', { face: text('clockFace') })
  if (text('ttsVoice')) set('voice', { ttsVoice: text('ttsVoice'), personalityVoice: false })
  if (typeof o.speaker === 'number') set('voice', { speaker: o.speaker })
  const preset = effectPreset(text('voiceEffects'))
  if (preset) set('voice', { effects: preset.effects, personalityEffects: false })
  if (text('personality')) set('ai', { personality: text('personality') })
  // Its notes came on top of the shared ones.
  if (text('persona')) set('ai', { persona: [saved.ai?.persona, text('persona')].filter(Boolean).join('\n').slice(0, 4000) })
  if (Object.keys(quirksOff).length) set('quirks', { on: { ...((saved.quirks?.on as Record<string, boolean>) ?? {}), ...quirksOff } })
  return out as RobotSettings
}
