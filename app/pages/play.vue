<script setup lang="ts">
import { BookOpen, Brain, Dumbbell, HelpCircle, LoaderCircle, Pause, Pencil, Play, Plus, Square, Trash2, Trophy } from '@lucide/vue'
import type { Settings } from '~~/shared/settings'
import { storyKinds } from '~~/shared/stories'
import type { StoryKind } from '~~/shared/stories'
import { clone } from '~/lib/utils'

interface PlayRobot { id: string; name: string; online: boolean; room: string | null; chat: { with: string; withName: string; title: string; line: number; lines: number } | null; game: string | null; show: { kind: string; title: string; step: number; steps: number } | null; paused: { title: string; kind: string; left: number } | null }
interface PlayStory { id: string; title: string; kind: StoryKind; own: boolean; scenes: number; seconds: number; text?: string; first: string }
interface PlayData {
  ai: boolean
  search: boolean
  robots: PlayRobot[]
  tally: { quizAsked: number; quizRight: number; quizRounds: number; robotGuessed: number; robotStumped: number; youGuessed: number; youGaveUp: number; stories: number; stretches: number }
  quiz: { today: { right: number; total: number }; best: { key: string; label: string; right: number; of: number; day: string }[]; topics: { key: string; label: string }[] }
  twenty: { knows: number; learned: string[] }
  stories: PlayStory[]
}

// What is on this page is shared; the robot picked at the top is who plays.
const { settings, robotId, save } = useSettings({ hold: true })
const data = ref<PlayData | null>(null)
const load = async () => (data.value = (await $fetch<PlayData>('/api/play', { query: robotId.value ? { robot: robotId.value } : {} }).catch(() => null)) ?? data.value)
usePoll(load, 3000)

// The settings on this page.
const play = ref<Settings['play'] | null>(null)
watch(settings, (s) => s && !play.value && (play.value = clone(s.play)), { immediate: true })
const changed = computed(() => settings.value && play.value && JSON.stringify(settings.value.play) !== JSON.stringify(play.value))
const saveAll = async () => Boolean(play.value && (await save('play', play.value)))
const undo = () => settings.value && (play.value = clone(settings.value.play))

const robot = computed(() => data.value?.robots.find((r) => r.id === robotId.value) ?? null)
const busy = ref('')
async function start(what: 'story' | 'stretch' | 'game' | 'resume' | 'stop', more: { id?: string; text?: string } = {}, toast = 'Sent. Watch your robot.') {
  if (!robotId.value) return
  busy.value = `${what}:${more.id ?? more.text ?? ''}`
  const r = await api(`/api/robots/${robotId.value}/play`, { method: 'POST', body: { what, ...more } })
  busy.value = ''
  if (r) useToast().good(toast)
  load()
}
const gameNames: Record<string, string> = { quiz: 'a quiz', guess: 'guess the number', riddle: 'a riddle', twenty_guess: 'twenty questions (it is guessing)', twenty_think: 'twenty questions (you are guessing)' }
const doing = computed(() => {
  const r = robot.value
  if (!r) return ''
  if (r.chat) return `Chatting with ${r.chat.withName}`
  if (r.show) return r.show.kind === 'story' ? `Telling “${r.show.title}”, part ${Math.max(1, r.show.step)} of ${r.show.steps}` : `Leading a stretch, step ${Math.max(1, r.show.step)} of ${r.show.steps}`
  if (r.game) return `Playing ${gameNames[r.game] ?? 'a game'}`
  if (r.paused) return `Stopped part way through “${r.paused.title}”`
  return ''
})

const games = computed(() => [
  { key: 'twenty_guess', title: 'Twenty questions', text: 'You think of something; it asks yes-or-no questions until it knows.', say: 'Let\'s play twenty questions', icon: HelpCircle },
  { key: 'twenty_think', title: 'Twenty questions, swapped', text: 'It thinks of something and you ask the questions. Ask for a hint if you are stuck.', say: 'You think of something', icon: Brain },
  { key: 'quiz', title: `A quiz round of ${play.value?.quizRound ?? 5}`, text: 'A mix of everything. Answer A, B or C, or just say the answer.', say: 'Quiz me', icon: Trophy },
])
const topic = ref('')
const quizOn = () => start('game', { text: topic.value.trim() ? `quiz me on ${topic.value.trim()}` : 'quiz me' }, 'Asked. Answer it out loud.')

const percent = (right: number, of: number) => (of ? Math.round((right / of) * 100) : 0)
const minutes = (seconds: number) => (seconds < 55 ? 'under a minute' : `about ${Math.max(1, Math.round(seconds / 60))} min`)
const kindLabel = (k: string) => storyKinds.find((x) => x.key === k)?.label ?? k
const showKind = ref<'all' | StoryKind | 'own'>('all')
const kinds = computed(() => [{ value: 'all' as const, label: 'All' }, ...storyKinds.map((k) => ({ value: k.key, label: k.label })), ...(data.value?.stories.some((s) => s.own) ? [{ value: 'own' as const, label: 'Yours' }] : [])])
const shownStories = computed(() => (data.value?.stories ?? []).filter((s) => showKind.value === 'all' || (showKind.value === 'own' ? s.own : s.kind === showKind.value)))

// Writing a story of your own.
const blank = () => ({ id: '', title: '', kind: 'funny' as StoryKind, text: '' })
const draft = ref(blank())
const writing = ref(false)
const example = '[happy] Once there was a stapler who loved its job.\n[sad droop] One day it ran out of staples.\n[excited cheer star] Then someone refilled it, and it stapled happily ever after.'
function edit(s?: PlayStory) {
  draft.value = s ? { id: s.id, title: s.title, kind: s.kind, text: s.text ?? '' } : blank()
  writing.value = true
  nextTick(() => document.getElementById('story-title')?.focus())
}
const draftLines = computed(() => draft.value.text.split(/\r?\n/).filter((l) => l.trim()).length)
async function keep() {
  const r = await api<{ story: { title: string; scenes: number }; cut: number; most: number }>('/api/play/stories', { method: 'POST', body: { ...draft.value, id: draft.value.id || undefined } })
  if (!r) return
  useToast().good(r.cut ? `Saved the first ${r.most} scenes of “${r.story.title}”. The rest was left out.` : `Saved “${r.story.title}”.`)
  writing.value = false
  showKind.value = 'own'
  load()
}
async function removeStory(s: PlayStory) {
  if (!(await confirmIt({ title: `Delete “${s.title}”?`, text: 'This story of yours is gone for good.', yes: 'Delete', danger: true }))) return
  await api(`/api/play/stories/${s.id}`, { method: 'DELETE' })
  load()
}
async function forget(name: string) {
  await api('/api/play/forget', { method: 'POST', body: { name } })
  load()
}
</script>

<template>
  <div v-if="data && play">
    <PageHeader eyebrow="Everyday" title="Games & stories" subtitle="Twenty questions, a quiz, stories it acts out with its face and arms, and a stretch for your break. Start one here, or just ask it out loud.">
      <SaveBar :changed="changed" :save="saveAll" :undo="undo" />
    </PageHeader>

    <EmptyState v-if="!data.robots.length" title="No robot to play with yet">
      Pair a robot first. Everything on this page also works by voice: “let's play twenty questions”, “tell me a story”.
      <template #action><Button as-child><NuxtLink to="/robots/add">Add a robot</NuxtLink></Button></template>
    </EmptyState>

    <template v-else>
      <!-- Play now -->
      <Card class="mb-6 gap-5 px-6">
        <div class="flex flex-wrap items-center gap-3">
          <span class="flex size-10 items-center justify-center rounded-2xl bg-primary/15 text-primary"><Play class="size-5" /></span>
          <div class="min-w-0 flex-1">
            <h2 class="text-lg font-extrabold">Play now</h2>
            <p class="text-sm text-muted-foreground">{{ doing || (robot?.online ? 'It asks out loud and listens for your answer.' : `${robot?.name ?? 'It'} is switched off or out of reach.`) }}</p>
          </div>
          <Button v-if="robot?.paused && !robot.show" variant="outline" size="sm" class="rounded-full" @click="start('resume', {}, 'Carrying on.')"><Play /> Carry on</Button>
          <Button v-if="robot?.show || robot?.game || robot?.chat" variant="outline" size="sm" class="rounded-full" @click="start('stop', {}, robot?.show || robot?.chat ? 'It stops after this sentence.' : 'Game over.')"><Square /> Stop</Button>
        </div>
        <div class="grid gap-3 md:grid-cols-3">
          <div v-for="g in games" :key="g.key" class="flex flex-col gap-2 rounded-2xl border bg-background/40 p-4">
            <p class="flex items-center gap-2 font-bold"><component :is="g.icon" class="size-4 text-primary" /> {{ g.title }}</p>
            <p class="flex-1 text-xs text-pretty text-muted-foreground">{{ g.text }}</p>
            <div class="flex items-center justify-between gap-2">
              <span class="truncate text-xs text-muted-foreground">“{{ g.say }}”</span>
              <Button size="sm" class="rounded-full" :disabled="!robot?.online || busy === `game:${g.say}`" @click="start('game', { text: g.say }, 'Asked. Answer it out loud.')">
                <LoaderCircle v-if="busy === `game:${g.say}`" class="animate-spin" /><Play v-else /> Start
              </Button>
            </div>
          </div>
        </div>
        <div class="flex flex-wrap items-end gap-3 rounded-2xl bg-muted/50 p-4">
          <Field label="A quiz on one topic" :hint="data.ai ? 'Pick one, or type any subject: the AI writes the questions.' : 'These are the topics it knows by itself. With an AI set up, any subject works.'" class="min-w-56 flex-1">
            <div class="flex flex-wrap gap-1.5">
              <button v-for="t in data.quiz.topics" :key="t.key" type="button" class="rounded-full border px-3 py-1.5 text-xs font-bold transition-colors sm:py-1" :class="topic.toLowerCase() === t.label.toLowerCase() ? 'border-primary bg-primary/10' : 'bg-background/40 hover:border-primary/50'" @click="topic = t.label">{{ t.label }}</button>
            </div>
            <Input v-if="data.ai" v-model="topic" maxlength="60" placeholder="Formula One, dinosaurs, the eighties…" aria-label="Quiz topic" class="mt-2 max-w-sm" @keydown.enter="quizOn" />
          </Field>
          <Button class="rounded-full" :disabled="!robot?.online || busy.startsWith('game:quiz me')" @click="quizOn"><Trophy /> Quiz me{{ topic.trim() ? ` on ${topic.trim()}` : '' }}</Button>
        </div>
        <div class="flex flex-wrap items-center gap-3 rounded-2xl bg-muted/50 p-4">
          <Dumbbell class="size-5 shrink-0 text-primary" />
          <div class="min-w-48 flex-1">
            <p class="text-sm font-bold">A stretch at your desk</p>
            <p class="text-xs text-muted-foreground">About a minute. It shows each move with its arms and waits while you hold it. “Let's stretch” does the same.</p>
          </div>
          <Button variant="outline" size="sm" class="rounded-full" :disabled="!robot?.online || busy === 'stretch:'" @click="start('stretch')"><Play /> Lead a stretch</Button>
        </div>
      </Card>

      <BanterCard v-if="robot" :robot="robot" :robots="data.robots" :ai="data.ai" @changed="load" />

      <div class="grid gap-6 xl:grid-cols-5">
        <!-- Stories -->
        <Card class="gap-4 px-6 xl:col-span-3">
          <div class="flex flex-wrap items-center gap-3">
            <span class="flex size-10 items-center justify-center rounded-2xl bg-primary/15 text-primary"><BookOpen class="size-5" /></span>
            <div class="min-w-48 flex-1">
              <h2 class="text-lg font-extrabold">Stories</h2>
              <p class="text-sm text-muted-foreground">Each scene has its own face, and now and then its arms and a drawing on its chest.{{ data.ai ? ' Ask for “a story about…” anything and it makes one up.' : '' }}</p>
            </div>
            <Button variant="outline" size="sm" class="rounded-full" @click="edit()"><Plus /> Write your own</Button>
          </div>
          <Segmented v-model="showKind" :options="kinds" size="sm" aria-label="Which stories" />
          <ul class="grid gap-2 sm:grid-cols-2">
            <li v-for="s in shownStories" :key="s.id" class="flex flex-col gap-2 rounded-xl border bg-background/40 p-3">
              <div class="flex items-start gap-2">
                <p class="min-w-0 flex-1 text-sm font-bold">{{ s.title }}</p>
                <Badge :tone="s.own ? 'good' : 'neutral'">{{ s.own ? 'yours' : kindLabel(s.kind) }}</Badge>
              </div>
              <p class="line-clamp-2 flex-1 text-xs text-muted-foreground">{{ s.first }}</p>
              <div class="flex items-center gap-1.5">
                <span class="flex-1 text-[11px] text-muted-foreground">{{ s.scenes }} scenes, {{ minutes(s.seconds) }}</span>
                <Button v-if="s.own" size="icon" variant="ghost" class="size-7" :aria-label="`Edit ${s.title}`" @click="edit(s)"><Pencil /></Button>
                <Button v-if="s.own" size="icon" variant="ghost" class="size-7" :aria-label="`Delete ${s.title}`" @click="removeStory(s)"><Trash2 /></Button>
                <Button size="sm" variant="outline" class="h-7 rounded-full px-2.5 text-xs" :disabled="!robot?.online || busy === `story:${s.id}`" @click="start('story', { id: s.id })">
                  <LoaderCircle v-if="busy === `story:${s.id}`" class="size-3 animate-spin" /><Play v-else class="size-3" /> Tell it
                </Button>
              </div>
            </li>
          </ul>

          <div v-if="writing" class="space-y-4 rounded-2xl bg-muted/50 p-4">
            <h3 class="font-extrabold">{{ draft.id ? 'Change your story' : 'Write your own story' }}</h3>
            <div class="grid gap-4 sm:grid-cols-[1fr_auto]">
              <Field label="Title" for="story-title"><Input id="story-title" v-model="draft.title" maxlength="80" placeholder="The Loyal Stapler" /></Field>
              <Field label="Kind"><Segmented v-model="draft.kind" :options="storyKinds.map((k) => ({ value: k.key, label: k.label }))" size="sm" /></Field>
            </div>
            <Field label="The story, one scene per line" hint="Start a line with its look in square brackets: a face, then if you like an arm movement and a chest drawing. Leave the brackets out and it keeps a straight face.">
              <Textarea v-model="draft.text" rows="8" class="font-mono text-xs" :placeholder="example" />
            </Field>
            <p class="text-xs text-pretty text-muted-foreground">
              Faces: happy, sad, excited, surprised, scared, sleepy, thinking, love, wink, angry, dizzy, bored, confused. Arms: wave, flap, cheer, dance, droop. Chest: star, rain, storm, sun, night, heartbeat, rocket, music, sparkle, firework, flower, cake and the rest of its drawings.
              <span v-if="draftLines > 14" class="font-semibold text-foreground">That is {{ draftLines }} lines: only the first 14 are kept.</span>
            </p>
            <div class="flex flex-wrap gap-2">
              <Button :disabled="!draft.title.trim() || !draft.text.trim()" @click="keep">Save the story</Button>
              <Button variant="ghost" @click="writing = false">Cancel</Button>
            </div>
          </div>
        </Card>

        <div class="space-y-6 xl:col-span-2">
          <!-- Scores -->
          <Card class="gap-4 px-6">
            <div class="flex items-center gap-3">
              <span class="flex size-10 items-center justify-center rounded-2xl bg-primary/15 text-primary"><Trophy class="size-5" /></span>
              <div>
                <h2 class="text-lg font-extrabold">Scores</h2>
                <p class="text-sm text-muted-foreground">With all your robots, since you started playing.</p>
              </div>
            </div>
            <div class="grid grid-cols-3 gap-3 text-center">
              <div class="rounded-2xl bg-background/40 p-3"><p class="text-xl font-extrabold tabular-nums">{{ data.quiz.today.right }}/{{ data.quiz.today.total }}</p><p class="text-[11px] text-muted-foreground">quiz today</p></div>
              <div class="rounded-2xl bg-background/40 p-3"><p class="text-xl font-extrabold tabular-nums">{{ percent(data.tally.quizRight, data.tally.quizAsked) }}%</p><p class="text-[11px] text-muted-foreground">right of {{ data.tally.quizAsked }} asked</p></div>
              <div class="rounded-2xl bg-background/40 p-3"><p class="text-xl font-extrabold tabular-nums">{{ data.tally.stories }}</p><p class="text-[11px] text-muted-foreground">{{ data.tally.stories === 1 ? 'story told' : 'stories told' }}</p></div>
            </div>
            <div>
              <p class="mb-1.5 text-sm font-bold">Twenty questions</p>
              <div class="grid grid-cols-2 gap-3 text-center">
                <div class="rounded-2xl bg-background/40 p-3"><p class="text-lg font-extrabold tabular-nums">{{ data.tally.robotGuessed }} : {{ data.tally.robotStumped }}</p><p class="text-[11px] text-muted-foreground">it guessed yours : you stumped it</p></div>
                <div class="rounded-2xl bg-background/40 p-3"><p class="text-lg font-extrabold tabular-nums">{{ data.tally.youGuessed }} : {{ data.tally.youGaveUp }}</p><p class="text-[11px] text-muted-foreground">you guessed its : you gave up</p></div>
              </div>
            </div>
            <div v-if="data.quiz.best.length">
              <p class="mb-1.5 text-sm font-bold">Best quiz rounds</p>
              <ul class="space-y-1.5">
                <li v-for="b in data.quiz.best.slice(0, 6)" :key="b.key" class="flex items-center gap-3 text-sm">
                  <span class="w-28 truncate">{{ b.label }}</span>
                  <span class="h-2 flex-1 overflow-hidden rounded-full bg-muted"><span class="block h-full rounded-full bg-primary" :style="{ width: `${percent(b.right, b.of)}%` }" /></span>
                  <span class="w-12 text-right font-mono text-xs tabular-nums">{{ b.right }}/{{ b.of }}</span>
                </li>
              </ul>
            </div>
            <p v-else class="text-xs text-muted-foreground">Finish a quiz round and your best score for each topic shows up here.</p>
          </Card>

          <!-- How it plays -->
          <Card class="gap-5 px-6">
            <div class="flex items-center gap-3">
              <span class="flex size-10 items-center justify-center rounded-2xl bg-primary/15 text-primary"><Pause class="size-5" /></span>
              <div>
                <h2 class="flex flex-wrap items-center gap-2 text-lg font-extrabold">How it plays <SharedMark /></h2>
                <p class="text-sm text-muted-foreground">Everything here works without an AI.</p>
              </div>
            </div>
            <Field :label="`A quiz round is ${play.quizRound} questions`"><input v-model.number="play.quizRound" type="range" min="3" max="10" step="1" class="w-full" aria-label="Questions in a quiz round" /></Field>
            <Field label="Use the AI for games" :hint="data.ai ? 'Quizzes on any subject, new stories about anything, and twenty questions about things it has no list of. Each costs a little, like any answer from the AI.' : 'With Claude or OpenAI set up under Brain (AI): quizzes on any subject, new stories, and twenty questions about anything.'" inline><Switch v-model="play.useAi" aria-label="Use the AI for games" /></Field>
            <Field label="Goes to sleep after a bedtime story" hint="Says “sleep well” and closes its eyes." inline><Switch v-model="play.bedtimeSleep" aria-label="Sleep after a bedtime story" /></Field>
            <Field label="Learns from games it loses" :hint="`When it can't guess your thing in twenty questions it asks what it was, and knows it next time. It starts out knowing ${data.twenty.knows} things.`" inline><Switch v-model="play.learnThings" aria-label="Learn new things from twenty questions" /></Field>
            <div v-if="data.twenty.learned.length">
              <p class="mb-1.5 text-sm font-bold">What it has learned from you</p>
              <div class="flex flex-wrap gap-1.5">
                <span v-for="name in data.twenty.learned" :key="name" class="inline-flex items-center gap-1 rounded-full border bg-background/40 py-0.5 pr-1 pl-3 text-xs font-semibold">
                  {{ name }}
                  <button type="button" class="rounded-full p-1 text-muted-foreground hover:text-foreground" :aria-label="`Forget ${name}`" @click="forget(name)"><Trash2 class="size-3" /></button>
                </span>
              </div>
            </div>
          </Card>
        </div>
      </div>
    </template>
  </div>
  <PageLoading v-else />
</template>
