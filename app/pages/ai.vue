<script setup lang="ts">
import { clone } from '~/lib/utils'
import { House, LoaderCircle, Play, Plus, Power, Search, Send, Sparkles, Trash2, Volume2 } from '@lucide/vue'
import { money } from '~~/shared/cost'
import type { LocalCheck } from '~~/shared/models'
import type { Settings } from '~~/shared/settings'
import type { Personality } from '~~/shared/personality'
import type { SpokenWord } from '~~/shared/pronounce'
import { readAs, tidyWords, wordFor } from '~~/shared/pronounce'
import { defaultPersona, faceLook } from '~~/shared/settings'

const { settings, robotId, load, save } = useSettings({ hold: true })
const ai = ref<Settings['ai'] | null>(null)
watch(
  settings,
  (s) => {
    if (!s || ai.value) return
    ai.value = clone(s.ai)
    // 0.1 kept its built-in character here; the personality files do that job now.
    if (ai.value.persona === defaultPersona) ai.value.persona = ''
  },
  { immediate: true },
)
// How it talks and listens, and what the AI may cost: the "chat" settings, saved with the same button.
const talk = ref<Settings['chat'] | null>(null)
watch(settings, (s) => { if (s && !talk.value) talk.value = clone(s.chat) }, { immediate: true })
const talkChanged = computed(() => Boolean(settings.value && talk.value && JSON.stringify(settings.value.chat) !== JSON.stringify(talk.value)))
const limitOn = computed({ get: () => (talk.value?.dailyCents ?? 0) > 0, set: (on: boolean) => { if (talk.value) talk.value.dailyCents = on ? 50 : 0 } })
const onScreen = [{ value: 'off' as const, label: 'Never' }, { value: 'facts' as const, label: 'Facts about itself' }, { value: 'answers' as const, label: 'Figures too' }]
const lengths = [{ value: 'short' as const, label: 'Short' }, { value: 'normal' as const, label: 'Normal' }, { value: 'chatty' as const, label: 'Chatty' }]
const openaiModels = [
  { id: 'gpt-6.1-terra', label: 'GPT-6.1 Terra', note: 'Quick, good value' },
  { id: 'gpt-6-luna', label: 'GPT-6 Luna', note: 'Fastest, cheapest' },
  { id: 'gpt-6.2-sol', label: 'GPT-6.2 Sol', note: 'Smarter' },
  { id: 'gpt-6.3-astra', label: 'GPT-6.3 Astra', note: 'Smartest' },
]

// How the owner's name sounds: the entry for it in the Voice page's list of names and words.
const nameSay = ref('')
const nameEntry = computed(() => wordFor(settings.value?.voice.words ?? [], settings.value?.ai.ownerName ?? ''))
const resetNameSay = () => { nameSay.value = nameEntry.value?.say ?? '' }
let nameSeen = false
watch(settings, (s) => {
  if (!s || nameSeen) return
  nameSeen = true
  resetNameSay()
}, { immediate: true })
/** Read as another language or as exact sounds: set on the Voice page, and kept while the box is left alone. */
const nameWay = computed(() => (nameEntry.value && nameEntry.value.read !== 'voice' && nameSay.value.trim() === nameEntry.value.say ? readAs.find((r) => r.value === nameEntry.value!.read)?.label : ''))
/** The list as it will be saved: the name's entry follows the name, and goes when the box is emptied. */
const words = computed<SpokenWord[]>(() => {
  const list = settings.value?.voice.words ?? []
  const word = ai.value?.ownerName.trim() ?? ''
  const mine: SpokenWord = { word, say: nameSay.value.trim(), read: nameWay.value ? nameEntry.value!.read : 'voice' }
  const next = list.filter((w) => w !== nameEntry.value && w !== wordFor(list, word))
  // A name that is in the list already, under which nothing was typed here, stays as it is.
  const other = wordFor(list, word)
  if (other && other !== nameEntry.value && !mine.say) return list
  return tidyWords([mine, ...next])
})
const sorted = (list: SpokenWord[]) => JSON.stringify([...list].sort((a, b) => a.word.localeCompare(b.word)))
const wordsChanged = computed(() => Boolean(settings.value && ai.value && sorted(settings.value.voice.words) !== sorted(words.value)))
const hearing = ref(false)
let nameAudio: HTMLAudioElement | null = null
async function hearName() {
  hearing.value = true
  try {
    const name = ai.value!.ownerName.trim()
    const v = settings.value!.voice
    const brought = v.personalityVoice ? personalities.value.find((p) => p.id === ai.value!.personality)?.voice : ''
    const blob = await $fetch<Blob>('/api/speech/say', { method: 'POST', body: { text: `Hello ${name}. Is that how you say ${name}?`, voice: brought || v.ttsVoice, speaker: brought ? 0 : v.speaker, speed: v.speed, effects: null, words: words.value }, responseType: 'blob' })
    nameAudio?.pause()
    nameAudio = new Audio(URL.createObjectURL(blob))
    nameAudio.volume = v.volume / 100
    await nameAudio.play()
  } catch (error) {
    useToast().bad(errorText(error))
  }
  hearing.value = false
}

// What the AI has cost.
interface DayUse { day: string; calls: number; cents: number; input: number; output: number; cached: number; unpriced: number; searches?: number }
const usage = ref<{ days: DayUse[]; today: DayUse; priced: boolean } | null>(null)
const loadUsage = async () => (usage.value = (await $fetch<typeof usage.value>('/api/ai/usage', { query: robotId.value ? { robot: robotId.value } : {} }).catch(() => null)) ?? usage.value)
onMounted(loadUsage)
const weekCents = computed(() => (usage.value?.days ?? []).slice(0, 7).reduce((n, d) => n + d.cents, 0))
const busiest = computed(() => Math.max(0.01, ...(usage.value?.days ?? []).map((d) => d.cents)))

const personalities = ref<Personality[]>([])
onMounted(async () => (personalities.value = (await api<Personality[]>('/api/personalities')) ?? []))
const keySet = computed(() => settings.value?.secretsSet ?? {})
const changed = computed(() => settings.value && ai.value && (JSON.stringify({ ...settings.value.ai, anthropicKey: '', openaiKey: '', localKey: '' }) !== JSON.stringify(ai.value) || !!ai.value.anthropicKey || !!ai.value.openaiKey || !!ai.value.localKey))
async function saveAi() {
  if (!ai.value) return false
  if (talkChanged.value && talk.value && !(await save('chat', talk.value, true))) return false
  if (wordsChanged.value && !(await save('voice', { words: words.value }, true))) return false
  const s = await save('ai', ai.value)
  if (s) void useRobots().refresh() // its name may have changed
  if (s && ai.value) {
    ai.value.anthropicKey = ''
    ai.value.openaiKey = ''
    ai.value.localKey = ''
  }
  return Boolean(s)
}
function undo() {
  if (!settings.value) return
  ai.value = clone(settings.value.ai)
  if (ai.value.persona === defaultPersona) ai.value.persona = ''
  talk.value = clone(settings.value.chat)
  resetNameSay()
}

// An AI server of your own: looked for where Ollama and LM Studio usually are.
const ownFound = ref<{ url: string; name: string; models: number }[] | null>(null)
const findingOwn = ref(false)
async function findOwn() {
  findingOwn.value = true
  ownFound.value = (await api<NonNullable<typeof ownFound.value>>('/api/ai/servers')) ?? null
  findingOwn.value = false
}
const checking = ref(false)
const checked = ref<LocalCheck | null>(null)
async function checkOwn() {
  if (!ai.value) return
  checking.value = true
  checked.value = null
  const { localUrl: url, localModel: model, localKey: key } = ai.value
  checked.value = (await api<LocalCheck>('/api/ai/check', { method: 'POST', body: { url, model, ...(key ? { key } : {}), ...(robotId.value ? { robot: robotId.value } : {}) } })) ?? null
  checking.value = false
}
watch(() => [ai.value?.localUrl, ai.value?.localModel], () => (checked.value = null))
/** A robot stops waiting after half a minute, and people do long before. */
const pace = computed(() => {
  const s = (checked.value?.firstMs ?? 0) / 1000
  if (s < 3) return 'Quick enough for a real conversation.'
  if (s < 10) return 'It works, with a pause before every answer. A smaller model, or a computer with a graphics card, is quicker.'
  return 'Too slow to talk to. Pick a smaller model, or run it on a computer with a graphics card.'
})

const providers = [
  { value: 'anthropic' as const, label: 'Claude', by: 'Anthropic', note: 'Warm, clever conversation. Needs an API key from console.anthropic.com.' },
  { value: 'openai' as const, label: 'ChatGPT', by: 'OpenAI', note: 'Needs an API key from platform.openai.com.' },
  { value: 'local' as const, label: 'Your own', by: 'Ollama, LM Studio and others', note: 'Runs on a computer at home. Free, private, and no key.' },
  { value: 'none' as const, label: 'Off', by: 'No AI', note: 'The robot still shows faces and runs your commands.' },
]
const claudeModels = [
  { id: 'claude-opus-5-6', label: 'Claude Opus 5.6', note: 'Smartest' },
  { id: 'claude-sonnet-5-6', label: 'Claude Sonnet 5.6', note: 'Fast and capable' },
  { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5', note: 'Fastest, cheapest' },
]

// Chat with the robot's brain, and watch the preview react.
interface Turn { me: string; reply?: { say: string; expression: string; chest: string; gesture: string; ms: number; source?: string; command?: string; personality?: string; via?: string; problem?: string; ai?: { model: string; via: string; cents: number | null; firstMs: number } } }
const chat = ref<Turn[]>([])
const message = ref('')
const thinking = ref(false)
const chatBox = useTemplateRef<HTMLElement>('chatBox')
const { onScroll: onChatScroll, toEnd: chatToEnd } = useChatScroll(chatBox, () => [chat.value.length, chat.value.at(-1)?.reply, thinking.value])
const speakReplies = ref(false)
const look = reactive({ expression: 'neutral', chest: 'heartbeat', gesture: null as string | null })
async function ask() {
  const text = message.value.trim()
  if (!text) return
  if (changed.value || talkChanged.value) await saveAi()
  message.value = ''
  const turn: Turn = { me: text }
  chat.value.push(turn)
  chatToEnd()
  thinking.value = true
  look.chest = 'thinking'
  const r = await api<Turn['reply']>('/api/ai/test', { method: 'POST', body: { message: text, ...(robotId.value ? { robot: robotId.value } : {}) } })
  thinking.value = false
  if (!r) {
    chat.value.pop()
    Object.assign(look, { expression: 'sad', chest: 'warning' })
    return
  }
  turn.reply = r
  if (r.ai) loadUsage()
  if (r.command === 'switch' && r.personality && ai.value) {
    ai.value.personality = r.personality
    void load()
  }
  chat.value = [...chat.value]
  Object.assign(look, { expression: r.expression, chest: 'speaking', gesture: null })
  nextTick(() => (look.gesture = r.gesture))
  setTimeout(() => (look.chest = r.chest === 'speaking' ? 'heartbeat' : r.chest), Math.min(6000, 800 + r.say.length * 50))
  if (speakReplies.value) {
    const blob = await $fetch<Blob>('/api/speech/say', { method: 'POST', body: { text: r.say }, responseType: 'blob' }).catch(() => null)
    if (blob) new Audio(URL.createObjectURL(blob)).play()
  }
}
</script>

<template>
  <div v-if="ai">
    <PageHeader title="Brain (AI)" subtitle="With an AI it can chat about anything. The robot sends what it heard to an AI, which answers with words, a face, a chest animation and a little gesture.">
      <SaveBar :changed="Boolean(changed) || talkChanged || wordsChanged" :save="saveAi" :undo="undo" />
    </PageHeader>

    <div class="grid gap-6 xl:grid-cols-[1fr_minmax(0,460px)]">
      <div class="min-w-0 space-y-6">
        <Card class="gap-5 px-6">
          <h2 class="text-lg font-extrabold">Which AI</h2>
          <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-2 2xl:grid-cols-4">
            <button
              v-for="p in providers"
              :key="p.value"
              type="button"
              class="flex flex-col items-start rounded-2xl border p-4 text-left transition-all hover:-translate-y-0.5"
              :class="ai.provider === p.value ? 'border-primary bg-primary/10 ring-2 ring-primary/25' : 'bg-background/40 hover:border-primary/50'"
              @click="ai.provider = p.value"
            >
              <component :is="p.value === 'none' ? Power : p.value === 'local' ? House : Sparkles" class="mb-2 size-6 text-primary" />
              <p class="font-extrabold">{{ p.label }}</p>
              <p class="text-xs font-semibold text-muted-foreground">{{ p.by }}</p>
              <p class="mt-2 text-xs text-muted-foreground">{{ p.note }}</p>
            </button>
          </div>

          <template v-if="ai.provider === 'anthropic'">
            <Field label="Model">
              <div class="grid gap-2 sm:grid-cols-3">
                <button
                  v-for="m in claudeModels"
                  :key="m.id"
                  type="button"
                  class="rounded-xl border px-3 py-2 text-left"
                  :class="ai.anthropicModel === m.id ? 'border-primary bg-primary/10' : 'hover:border-primary/50'"
                  @click="ai.anthropicModel = m.id"
                >
                  <p class="text-sm font-bold">{{ m.label }}</p>
                  <p class="text-xs text-muted-foreground">{{ m.note }}</p>
                </button>
              </div>
              <ModelSelect v-model="ai.anthropicModel" provider="anthropic" :key-saved="keySet['ai.anthropicKey']" class="mt-2" />
            </Field>
            <Field label="Claude API key" shared :hint="keySet['ai.anthropicKey'] ? 'A key is saved. Type a new one to replace it.' : 'Create one at console.anthropic.com → API keys. Stored on your server only.'">
              <SecretInput v-model="ai.anthropicKey" :placeholder="keySet['ai.anthropicKey'] ? '•••••••••••• (saved)' : 'sk-ant-…'" />
            </Field>
          </template>
          <template v-else-if="ai.provider === 'openai'">
            <Field label="Model">
              <div class="mb-2 grid gap-2 sm:grid-cols-4">
                <button
                  v-for="m in openaiModels"
                  :key="m.id"
                  type="button"
                  class="rounded-xl border px-3 py-2 text-left"
                  :class="ai.openaiModel === m.id ? 'border-primary bg-primary/10' : 'hover:border-primary/50'"
                  @click="ai.openaiModel = m.id"
                >
                  <p class="text-sm font-bold">{{ m.label }}</p>
                  <p class="text-xs text-muted-foreground">{{ m.note }}</p>
                </button>
              </div>
              <ModelSelect v-model="ai.openaiModel" provider="openai" :key-saved="keySet['ai.openaiKey']" />
            </Field>
            <Field label="OpenAI API key" shared :hint="keySet['ai.openaiKey'] ? 'A key is saved. Type a new one to replace it.' : 'Create one at platform.openai.com → API keys. Stored on your server only.'">
              <SecretInput v-model="ai.openaiKey" :placeholder="keySet['ai.openaiKey'] ? '•••••••••••• (saved)' : 'sk-…'" />
            </Field>
          </template>
          <template v-else-if="ai.provider === 'local'">
            <Field label="Where it runs" shared hint="The address of the computer, with the port. Ollama uses 11434, LM Studio 1234. Anything that works like OpenAI's API is fine too.">
              <div class="flex gap-2">
                <Input v-model="ai.localUrl" maxlength="300" placeholder="http://192.168.1.20:11434" aria-label="Address of your own AI" class="flex-1" />
                <Button type="button" variant="secondary" :disabled="findingOwn" @click="findOwn"><LoaderCircle v-if="findingOwn" class="animate-spin" /><Search v-else /> Look for it</Button>
              </div>
              <ul v-if="ownFound?.length" class="mt-2 divide-y overflow-hidden rounded-xl border" aria-label="AI servers found">
                <li v-for="o in ownFound" :key="o.url"><button type="button" class="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-accent" @click="(ai.localUrl = o.url), (ownFound = null)"><span><b>{{ o.name }}</b> at {{ o.url }}</span><span class="shrink-0 text-xs text-muted-foreground">{{ o.models }} model{{ o.models === 1 ? '' : 's' }}</span></button></li>
              </ul>
              <p v-else-if="ownFound" class="mt-2 text-xs text-pretty text-muted-foreground" role="status">Nothing answered on this server or on the computer you are using. If it runs elsewhere, type its address. Ollama and LM Studio only answer other computers after you allow that in their settings: in Ollama it is “Expose Ollama to the network”, in LM Studio “Serve on Local Network”.</p>
            </Field>
            <Field v-if="ai.localUrl.trim()" label="Model" hint="Bigger models are better company and slower. Around 4 to 12 GB is a good size for a graphics card; the very small ones muddle things up.">
              <ModelSelect v-model="ai.localModel" provider="local" :own="ai.localUrl.trim()" :key-saved="keySet['ai.localKey']" />
            </Field>
            <Field v-if="ai.localUrl.trim()" label="Key (rarely needed)" shared :hint="keySet['ai.localKey'] ? 'A key is saved. Type a new one to replace it.' : 'Only if you set one on that server. Ollama and LM Studio have none.'">
              <SecretInput v-model="ai.localKey" :placeholder="keySet['ai.localKey'] ? '•••••••••••• (saved)' : ''" />
            </Field>
            <div v-if="ai.localUrl.trim() && ai.localModel.trim()" class="space-y-2">
              <Button type="button" variant="secondary" :disabled="checking" @click="checkOwn"><LoaderCircle v-if="checking" class="animate-spin" /><Play v-else /> Try it</Button>
              <p v-if="checking" class="text-xs text-muted-foreground" role="status">Asking it something, the way the robot would. The first time it also has to load the model, which can take a minute.</p>
              <div v-else-if="checked" class="space-y-1 rounded-xl border bg-background/40 p-3 text-sm" role="status">
                <template v-if="checked.ok">
                  <p>“{{ checked.say }}”</p>
                  <p class="font-semibold">Starts talking after {{ (checked.firstMs / 1000).toFixed(1) }} seconds. <span class="font-normal text-muted-foreground">{{ pace }}</span></p>
                  <p v-if="!checked.form" class="text-xs text-muted-foreground">This model doesn't keep to the form that carries its face and gestures, so it will talk with a straight face. Another model may do better.</p>
                </template>
                <p v-else class="text-destructive">{{ checked.problem }}</p>
              </div>
            </div>
          </template>
          <Field v-if="talk && ai.provider !== 'none'" :label="ai.provider === 'local' ? 'If it isn\'t answering, try Claude or OpenAI' : 'If it can\'t be reached, try another AI'" shared :hint="ai.provider === 'local' ? 'Only when one of them has a key saved. Off: what you say to it never leaves your home.' : 'Only one that is set up: another with a key saved, or your own.'" inline><Switch v-model="talk.useOtherAi" /></Field>
        </Card>

        <Card v-if="talk" class="gap-5 px-6">
          <h2 class="text-lg font-extrabold">Conversation</h2>
          <Field label="How much it says" hint="For answers from the AI. Built-in commands stay as short as they are.">
            <Segmented v-model="talk.replyLength" :options="lengths" />
          </Field>
          <Field label="Starts talking at the first sentence" hint="It speaks while the AI is still writing the rest, so you wait less. Off: it waits for the whole answer." inline><Switch v-model="talk.sentenceBySentence" /></Field>
          <Field label="May ask you things back" hint="Off: it answers and leaves it there." inline><Switch v-model="talk.askBack" /></Field>
          <Field label="Listens again after a question" hint="When it asks something (or a game is on), the microphone opens by itself for your answer." inline><Switch v-model="talk.listenAfterQuestion" /></Field>
          <Field :label="`In a conversation it waits ${talk.answerSeconds} s for you`" hint="A double tap on the talk button, its wake word or “let's talk” starts a conversation: it listens again after every answer. Say nothing for this long, or “that's all”, and it is over.">
            <input v-model.number="talk.answerSeconds" type="range" min="4" max="20" class="w-full" aria-label="Seconds it waits for you in a conversation" />
          </Field>
          <Field label="Looks things up on the web" :hint="ai.provider === 'local' ? 'Not with your own AI: only Claude and OpenAI can search.' : 'For today\'s news, scores, prices and opening hours it says “let me check”, searches, and tells you what it found. Each search costs about a cent on top of the answer.'" inline><Switch v-model="talk.webSearch" :disabled="ai.provider === 'none' || ai.provider === 'local'" aria-label="Looks things up on the web" /></Field>
          <Field label="Shows text on its face" hint="Its eyes make way for big letters while it says the same thing, and come back by themselves a few seconds later. Ordinary conversation never has text. “Facts about itself”: its version, its address, its Wi-Fi and where the portal is, when you ask for them. “Figures too”: also when the answer is one number, like the height of a mountain or a sum.">
            <Segmented v-model="talk.onScreen" :options="onScreen" />
          </Field>

          <div>
            <p class="flex flex-wrap items-center gap-2 text-sm font-bold">Words it keeps mishearing <SharedMark /></p>
            <p class="mb-2 text-xs text-muted-foreground">Names and odd words the microphone gets wrong. "When you hear this, I said that." It already copes with most slips by itself.</p>
            <div v-for="(c, i) in talk.corrections" :key="i" class="mb-2 flex items-center gap-2">
              <Input v-model="c.heard" maxlength="60" placeholder="it hears: dune" aria-label="What it hears" />
              <span class="text-xs text-muted-foreground">means</span>
              <Input v-model="c.meant" maxlength="60" placeholder="I said: Toon" aria-label="What you said" />
              <Button size="icon" variant="ghost" aria-label="Remove" @click="talk.corrections.splice(i, 1)"><Trash2 /></Button>
            </div>
            <Button variant="outline" size="sm" :disabled="talk.corrections.length >= 80 || talk.corrections.some((c) => !c.heard || !c.meant)" @click="talk.corrections.push({ heard: '', meant: '' })"><Plus /> Add a word</Button>
          </div>
          <NuxtLink to="/memory" class="text-xs font-semibold text-primary">What it remembers about you, and its diary</NuxtLink>
        </Card>

        <Card v-if="talk && ai.provider !== 'none'" class="gap-5 px-6">
          <h2 class="flex flex-wrap items-center gap-2 text-lg font-extrabold">Cost <SharedMark /></h2>
          <div v-if="usage" class="grid gap-3 sm:grid-cols-3">
            <div class="rounded-2xl bg-background/40 p-4"><p class="text-xs font-semibold text-muted-foreground">Today</p><p class="text-xl font-extrabold">{{ money(usage.today.cents) }}</p><p class="text-xs text-muted-foreground">{{ usage.today.calls }} {{ usage.today.calls === 1 ? 'answer' : 'answers' }}<template v-if="usage.today.searches">, {{ usage.today.searches }} web {{ usage.today.searches === 1 ? 'search' : 'searches' }}</template></p></div>
            <div class="rounded-2xl bg-background/40 p-4"><p class="text-xs font-semibold text-muted-foreground">Last 7 days</p><p class="text-xl font-extrabold">{{ money(weekCents) }}</p><p class="text-xs text-muted-foreground">worked out from tokens</p></div>
            <div class="rounded-2xl bg-background/40 p-4">
              <p class="mb-2 text-xs font-semibold text-muted-foreground">Two weeks</p>
              <div class="flex h-10 items-end gap-0.5" aria-hidden="true">
                <div v-for="d in [...usage.days].reverse()" :key="d.day" class="flex-1 rounded-sm bg-primary/70" :style="{ height: `${Math.max(4, (d.cents / busiest) * 100)}%`, opacity: d.cents ? 1 : 0.25 }" :title="`${d.day}: ${money(d.cents)}`" />
              </div>
            </div>
          </div>
          <p v-if="usage && !usage.priced" class="text-xs text-muted-foreground">This model's price isn't known here, so its answers are counted but not costed.</p>
          <p v-if="ai.provider === 'local'" class="text-xs text-muted-foreground">Your own AI costs nothing, and the limit below doesn't stop it. What is counted here comes from Claude or OpenAI.</p>
          <p class="text-xs text-muted-foreground">An estimate from the tokens each answer used, at list prices in US dollars. Your bill from the AI company is what counts. Built-in commands never cost anything.</p>
          <Field label="Daily spending limit" hint="Off: no limit." inline><Switch v-model="limitOn" /></Field>
          <template v-if="limitOn">
            <Field :label="`At most ${money(talk.dailyCents)} a day`">
              <input v-model.number="talk.dailyCents" type="range" min="5" max="500" step="5" class="w-full" />
            </Field>
            <Field label="At the limit" hint="Built-in commands carry on either way.">
              <Segmented v-model="talk.atLimit" :options="[{ value: 'cheaper', label: 'Carry on with the cheapest model' }, { value: 'stop', label: 'No AI until tomorrow' }]" />
            </Field>
          </template>
          <Field label="Small jobs use the cheapest model" hint="The diary is written by the cheapest model instead of the one you chat with." inline>
            <Switch :model-value="talk.helperModel === 'cheapest'" @update:model-value="(v: boolean) => (talk!.helperModel = v ? 'cheapest' : 'same')" />
          </Field>
        </Card>

        <Card class="gap-5 px-6">
          <h2 class="text-lg font-extrabold">Personality</h2>
          <div class="grid gap-5 sm:grid-cols-2">
            <Field label="Robot's name" hint="What it calls itself, here and out loud."><Input v-model="ai.robotName" maxlength="40" /></Field>
            <Field label="Your name" shared hint="So it can greet you."><Input v-model="ai.ownerName" maxlength="60" placeholder="e.g. Siobhan" /></Field>
          </div>
          <Field v-if="ai.ownerName.trim()" label="How it sounds" shared hint="Only if it says your name wrong. Keep the real spelling above, and write here how it sounds.">
            <div class="flex items-center gap-3">
              <Input v-model="nameSay" maxlength="100" :placeholder="nameWay || 'e.g. Shivawn'" />
              <Button class="rounded-full" size="icon" :disabled="hearing" aria-label="Hear your name" @click="hearName"><LoaderCircle v-if="hearing" class="animate-spin" /><Play v-else /></Button>
            </div>
            <NuxtLink to="/voice#names-and-words" class="mt-1 inline-block text-xs font-semibold text-primary">Other names, or more ways to say one</NuxtLink>
          </Field>
          <Field label="Calls you by your name" :hint="ai.callByName ? 'It takes whoever is talking for you. Switch this off for a robot in a room where other people talk to it too.' : 'For a shared room: anybody may be talking, so it calls nobody by your name and takes nobody for you.'" inline>
            <Switch v-model="ai.callByName" />
          </Field>
          <Field label="Who is it?" hint="Each personality has its own way of talking, quirks and replies to the voice commands.">
            <Select v-model="ai.personality">
              <option v-for="p in personalities" :key="p.id" :value="p.id">{{ p.name }}: {{ p.tagline }}</option>
            </Select>
            <NuxtLink to="/personality" class="mt-1 inline-block text-xs font-semibold text-primary">Meet the personalities, or write your own</NuxtLink>
          </Field>
          <Field label="Notes for this robot" hint="Things it should know whichever personality it has: where it stands, about you, words to avoid.">
            <Textarea v-model="ai.persona" rows="3" placeholder="e.g. You live in the kitchen and keep an eye on the kettle. The cat is called Biscuit." />
          </Field>
          <Field :label="ai.rememberTurns ? `Remembers the last ${ai.rememberTurns} exchanges` : 'Forgets after every answer'" hint="More memory means more natural chats, and a little more cost per answer.">
            <input v-model.number="ai.rememberTurns" type="range" min="0" max="30" class="w-full" />
          </Field>
          <Field label="Knows the weather" hint="Set your place on Weather & calendar." inline><Switch v-model="ai.useWeather" /></Field>
          <Field label="Knows your calendar" hint="Only what's coming up in the next days." inline><Switch v-model="ai.useCalendar" /></Field>
        </Card>
      </div>

      <!-- Chat test -->
      <div class="xl:sticky xl:top-8 xl:self-start">
        <Card class="gap-4 px-5">
          <div class="flex items-center justify-between">
            <h2 class="text-lg font-extrabold">Talk to it</h2>
            <label class="flex items-center gap-2 text-xs font-semibold text-muted-foreground"><Volume2 class="size-4" /> Speak replies <Switch v-model="speakReplies" /></label>
          </div>
          <div class="flex justify-center">
            <RobotPreview :size="170" :expression="look.expression" :chest="look.chest" :gesture="look.gesture" :thinking="thinking && settings?.face.thinkingStyle === 'neural'" :look="faceLook(settings?.face)" :shell="settings?.face.shell" :mono="settings?.chest.driver === 'max7219'" />
          </div>
          <div ref="chatBox" class="max-h-80 min-h-32 space-y-3 overflow-y-auto rounded-2xl bg-background/40 p-3" @scroll.passive="onChatScroll">
            <p v-if="!chat.length" class="py-8 text-center text-sm text-muted-foreground">Ask something, like "What's the weather tomorrow?" or "Tell me a joke".</p>
            <template v-for="(t, i) in chat" :key="i">
              <div class="flex justify-end"><p class="max-w-[85%] rounded-2xl rounded-br-md bg-primary px-3.5 py-2 text-sm text-primary-foreground">{{ t.me }}</p></div>
              <div v-if="t.reply" class="space-y-1">
                <p class="max-w-[85%] rounded-2xl rounded-bl-md bg-muted px-3.5 py-2 text-sm">{{ t.reply.say }}</p>
                <p class="text-[11px] text-muted-foreground"><span v-if="t.reply.source === 'command'" class="font-semibold text-primary">built-in command{{ t.reply.via === 'respelled' || t.reply.via === 'sound' ? ' (worked out from a mishearing)' : t.reply.via === 'follow-up' ? ' (follow-up)' : '' }} · </span>{{ t.reply.expression }} face · {{ t.reply.chest }} chest · {{ t.reply.gesture }} · {{ (t.reply.ms / 1000).toFixed(1) }} s<span v-if="t.reply.ai"> · {{ t.reply.ai.model }}{{ t.reply.ai.via === 'other' ? ' (the other AI stepped in)' : t.reply.ai.via === 'cheaper' ? ' (over the daily limit)' : '' }}<template v-if="t.reply.ai.cents !== null"> · {{ money(t.reply.ai.cents) }}</template></span></p>
                <p v-if="t.reply.problem" class="text-[11px] font-semibold text-destructive">{{ t.reply.problem }}</p>
              </div>
            </template>
            <div v-if="thinking" class="flex items-center gap-2 text-sm text-muted-foreground"><LoaderCircle class="size-4 animate-spin" /> Thinking…</div>
          </div>
          <form class="flex gap-2" @submit.prevent="ask">
            <Input v-model="message" placeholder="Say something…" :disabled="thinking" />
            <Button type="submit" :disabled="thinking || !message.trim()" aria-label="Send"><Send /></Button>
          </form>
        </Card>
      </div>
    </div>
  </div>
  <PageLoading v-else />
</template>
