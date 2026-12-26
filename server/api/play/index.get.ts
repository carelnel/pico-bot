import { quizTopics } from '../../../shared/quiz'
import { storySeconds, writeScenes } from '../../../shared/stories'
import { things } from '../../../shared/twenty'
import { banterFor } from '../../utils/banter'
import { canSearch } from '../../utils/ai'
import { focusFor } from '../../utils/day'
import { activeGame, bestRounds, learnedThings, playTally, quizScore } from '../../utils/games'
import { pausedShow, showFor } from '../../utils/perform'
import { allStories, playAi } from '../../utils/play'
import { listRobots } from '../../utils/robots'
import { settingsFor } from '../../utils/settings'

// Everything the Games & stories page shows: what each robot is up to, the scores, the stories.
export default defineEventHandler((event) => {
  // Which AI there is to play with is the robot's own choice (?robot=).
  const robot = getQuery(event).robot ? String(getQuery(event).robot) : null
  const best = Object.entries(bestRounds())
    .map(([key, round]) => ({ key, label: key === 'all' ? 'A mix' : quizTopics.find((t) => t.key === key)?.label ?? key.replace(/^own:/, '').replace(/^./, (c) => c.toUpperCase()), ...round }))
    .sort((a, b) => b.right / b.of - a.right / a.of || b.of - a.of)
  return {
    ai: playAi(robot),
    search: canSearch(settingsFor(robot)),
    robots: listRobots('paired').map((r) => ({ id: r.id, name: r.name, online: r.online, game: activeGame(r.id)?.kind ?? null, show: showFor(r.id), chat: banterFor(r.id), room: r.room ?? null, paused: pausedShow(r.id), focus: focusFor(r.id) })),
    tally: playTally(),
    quiz: { today: quizScore(), best, topics: quizTopics.map((t) => ({ key: t.key, label: t.label })) },
    twenty: { knows: things.length, learned: learnedThings().map((t) => t.name) },
    stories: allStories().map((s) => ({ id: s.id, title: s.title, kind: s.kind, own: Boolean(s.own), scenes: s.scenes.length, seconds: storySeconds(s), text: s.own ? writeScenes(s.scenes) : undefined, first: s.scenes[0]?.say ?? '' })),
  }
})
