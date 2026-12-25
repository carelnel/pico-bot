import type { RobotSummary } from '~~/shared/protocol'
import { clockPalette } from '~~/shared/clock'
import { seasonFor } from '~~/shared/seasons'
import { faceLook } from '~~/shared/settings'

/**
 * What a robot on a desk is showing right now, as the props for its picture (RobotPreview). One
 * place for it, so a robot's card on the home page, the remote and its own page cannot disagree
 * with each other, or with the robot: the face it is dressed up in today, a seasonal look, the
 * clock or weather face while it rests, its mouth while it talks, its own kind of chest lights.
 */
export function useRobotView() {
  const { settings } = useSettings()
  const { today } = useToday()
  const { live: weather } = useWeather()

  function view(r: RobotSummary) {
    const face = settings.value?.face
    const clock = settings.value?.clock
    const s = r.state ?? {}
    const caps = r.capabilities ?? {}
    const dressed = today.value?.robots.find((x) => x.id === r.id)?.dressed
    const look = faceLook(face, dressed ? { ...r.overrides, faceTheme: dressed.theme } : r.overrides)
    const rescue = r.online && s.mode === 'rescue'
    const now = new Date()
    const clockKey = (r.overrides.clockFace as string) || clock?.face
    return {
      look,
      shell: (r.overrides.shell as string) ?? face?.shell,
      mono: (caps.matrix ?? settings.value?.chest.driver) === 'max7219',
      offline: !r.online,
      expression: s.expression && !['neural', 'text', 'clock'].includes(s.expression) ? s.expression : (r.overrides.idleExpression as string) || face?.idleExpression || 'neutral',
      thinking: s.mode === 'thinking' || s.expression === 'neural',
      chest: s.chest || (r.overrides.idleAnimation as string) || settings.value?.chest.idleAnimation || 'heartbeat',
      speaking: r.online && s.mode === 'speaking',
      hearing: r.online && s.mode === 'listening',
      talkingMouth: face?.talkingMouth,
      talkWithArms: Boolean(caps.servos) && settings.value?.motion.talkWithArms,
      // Seasonal looks are drawn by the robot itself, so only by firmware that knows how.
      season: caps.life && face ? seasonFor(face.seasonal, now.getMonth() + 1, now.getDate()) : null,
      clock: !rescue && r.online && s.expression === 'clock' && clock && clockKey ? { face: clockKey, colors: clockPalette(clockKey, clock.matchFace, look), options: clock, timeZone: clock.timeZone, weather: weather.value } : null,
      text: rescue ? ['RESCUE', 'MODE'] : null,
    }
  }
  return { view }
}
