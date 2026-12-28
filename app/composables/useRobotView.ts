import type { RobotSummary } from '~~/shared/protocol'
import { clockPalette } from '~~/shared/clock'
import { seasonWorn } from '~~/shared/seasons'
import { faceLook } from '~~/shared/settings'

/** What it says in `expression` when the screen holds something else than a face. */
const noFace = ['neural', 'text', 'clock', 'picture', 'playing', 'ticker']

/** The face a robot says it has, '' when its screen shows something else. */
export const faceShown = (s: RobotSummary['state']) => (s.expression && !noFace.includes(s.expression) ? s.expression : '')

/** The picture, the timer or the song that is on its face, as props for its picture (RobotPreview). */
export const panelShown = (r: RobotSummary) => ({
  picture: r.online && r.state.expression === 'picture' ? r.state.picture || null : null,
  song: r.online && r.state.expression === 'playing' && r.song ? { card: r.song, began: r.song.began } : null,
  ticker: r.online && r.state.expression === 'ticker' && r.ticker ? r.ticker : null,
})

/**
 * What a robot on a desk is showing right now, as the props for its picture (RobotPreview). One
 * place for it, so a robot's card on the home page, the remote and its own page cannot disagree
 * with each other, or with the robot: the face it is dressed up in today, a seasonal look, the
 * clock or weather face while it rests, its mouth while it talks, its own kind of chest lights.
 */
export function useRobotView() {
  const { today } = useToday()
  const { live: weather } = useWeather()

  function view(r: RobotSummary) {
    const own = settingsOf(r.id)
    const face = own?.face
    const clock = own?.clock
    const s = r.state ?? {}
    const caps = r.capabilities ?? {}
    const worn = today.value?.robots.find((x) => x.id === r.id)?.worn
    const look = faceLook(face, worn?.theme)
    const rescue = r.online && s.mode === 'rescue'
    const now = new Date()
    return {
      look,
      shell: face?.shell,
      mono: (caps.matrix ?? own?.chest.driver) === 'max7219',
      offline: !r.online,
      expression: faceShown(s) || worn?.expression || face?.idleExpression || 'neutral',
      thinking: s.mode === 'thinking' || s.expression === 'neural',
      chestWeatherTemp: own?.chest.weatherTemp,
      chest: s.chest || worn?.chest || own?.chest.idleAnimation || 'heartbeat',
      speaking: r.online && s.mode === 'speaking',
      hearing: r.online && s.mode === 'listening',
      talkingMouth: face?.talkingMouth,
      talkWithArms: Boolean(caps.servos) && own?.motion.talkWithArms,
      // Seasonal looks are drawn by the robot itself, so only by firmware that knows how.
      season: caps.life && face ? worn?.season ?? seasonWorn(face, now.getMonth() + 1, now.getDate()) : null,
      clock: !rescue && r.online && s.expression === 'clock' && clock ? { face: clock.face, colors: clockPalette(clock.face, clock.matchFace, look, clock.own), options: clock, timeZone: clock.timeZone, weather: weather.value } : null,
      ...panelShown(r),
      text: rescue ? ['RESCUE', 'MODE'] : null,
    }
  }
  return { view }
}
