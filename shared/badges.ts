// Little milestones, worked out from the counts. The Stats page shows them; the robot can cheer
// when a new one is earned.
export interface Totals {
  sum: Record<string, number>
  streak: number
  longest: number
  days: number
  best: { day: string; talks: number }
  night: number
  early: number
}

export interface Badge {
  key: string
  title: string
  how: string
  goal: number
  value: (t: Totals) => number
}

const n = (metric: string) => (t: Totals) => t.sum[metric] ?? 0

export const badgeList: Badge[] = [
  { key: 'first_words', title: 'First words', how: 'Your first conversation', goal: 1, value: n('talks') },
  { key: 'chatterbox', title: 'Chatterbox', how: '100 conversations', goal: 100, value: n('talks') },
  { key: 'old_friends', title: 'Old friends', how: '1,000 conversations', goal: 1000, value: n('talks') },
  { key: 'week_streak', title: 'Seven in a row', how: 'Talked seven days in a row', goal: 7, value: (t) => t.longest },
  { key: 'month_streak', title: 'Thirty in a row', how: 'Talked thirty days in a row', goal: 30, value: (t) => t.longest },
  { key: 'busy_day', title: 'Busy day', how: '25 conversations in one day', goal: 25, value: (t) => t.best.talks },
  { key: 'night_owl', title: 'Night owl', how: '10 conversations after midnight', goal: 10, value: (t) => t.night },
  { key: 'early_bird', title: 'Early bird', how: '10 conversations before seven', goal: 10, value: (t) => t.early },
  { key: 'head_patter', title: 'Head patter', how: '50 pats on the head', goal: 50, value: n('pats') },
  { key: 'timekeeper', title: 'Timekeeper', how: '25 timers', goal: 25, value: n('timers') },
  { key: 'never_forgets', title: 'Never forgets', how: '25 reminders', goal: 25, value: n('reminders') },
  { key: 'dj', title: 'DJ', how: 'Ten hours of music', goal: 36000, value: n('music_s') },
  { key: 'desk_mates', title: 'Desk mates', how: '100 hours at the desk together', goal: 360000, value: n('present_s') },
  { key: 'stretchy', title: 'Stretchy', how: 'Took 20 breaks it suggested', goal: 20, value: n('breaks') },
  { key: 'storyteller', title: 'Storyteller', how: 'It has said 10,000 words', goal: 10000, value: n('words') },
  { key: 'steady', title: 'Steady', how: 'A week switched on without a restart', goal: 604800, value: n('longest_up') },
]

export const earned = (b: Badge, t: Totals) => b.value(t) >= b.goal
