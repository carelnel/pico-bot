<script setup lang="ts">
import { clone } from '~/lib/utils'
import { LoaderCircle, Power, Send, Sparkles, Volume2 } from '@lucide/vue'
import type { Settings } from '~~/shared/settings'
import type { Personality } from '~~/shared/personality'
import { defaultPersona, faceLook } from '~~/shared/settings'

const { settings, save } = useSettings()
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
const personalities = ref<Personality[]>([])
onMounted(async () => (personalities.value = (await api<Personality[]>('/api/personalities')) ?? []))
const keySet = computed(() => settings.value?.secretsSet ?? {})
const changed = computed(() => settings.value && ai.value && (JSON.stringify({ ...settings.value.ai, anthropicKey: '', openaiKey: '' }) !== JSON.stringify(ai.value) || !!ai.value.anthropicKey || !!ai.value.openaiKey))
async function saveAi() {
  if (!ai.value) return false
  const s = await save('ai', ai.value)
  if (s && ai.value) {
    ai.value.anthropicKey = ''
    ai.value.openaiKey = ''
  }
  return Boolean(s)
}
function undo() {
  if (!settings.value) return
  ai.value = clone(settings.value.ai)
  if (ai.value.persona === defaultPersona) ai.value.persona = ''
}

const providers = [
  { value: 'anthropic' as const, label: 'Claude', by: 'Anthropic', note: 'Warm, clever conversation. Needs an API key from console.anthropic.com.' },
  { value: 'openai' as const, label: 'ChatGPT', by: 'OpenAI', note: 'Needs an API key from platform.openai.com.' },
  { value: 'none' as const, label: 'Off', by: 'No AI', note: 'The robot still shows faces and runs your commands.' },
]
const claudeModels = [
  { id: 'claude-opus-5-6', label: 'Claude Opus 5.6', note: 'Smartest' },
  { id: 'claude-sonnet-5-6', label: 'Claude Sonnet 5.6', note: 'Fast and capable' },
  { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5', note: 'Fastest, cheapest' },
]

// Chat with the robot's brain, and watch the preview react.
interface Turn { me: string; reply?: { say: string; expression: string; chest: string; gesture: string; ms: number; source?: string; command?: string; personality?: string } }
const chat = ref<Turn[]>([])
const message = ref('')
const thinking = ref(false)
const speakReplies = ref(false)
const look = reactive({ expression: 'neutral', chest: 'heartbeat', gesture: null as string | null })
async function ask() {
  const text = message.value.trim()
  if (!text) return
  if (changed.value) await saveAi()
  message.value = ''
  const turn: Turn = { me: text }
  chat.value.push(turn)
  thinking.value = true
  look.chest = 'thinking'
  const r = await api<Turn['reply']>('/api/ai/test', { method: 'POST', body: { message: text } })
  thinking.value = false
  if (!r) {
    chat.value.pop()
    Object.assign(look, { expression: 'sad', chest: 'warning' })
    return
  }
  turn.reply = r
  if (r.command === 'switch' && r.personality && ai.value) ai.value.personality = r.personality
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
      <SaveBar :changed="changed" :save="saveAi" :undo="undo" />
    </PageHeader>

    <div class="grid gap-6 xl:grid-cols-[1fr_minmax(0,460px)]">
      <div class="min-w-0 space-y-6">
        <Card class="gap-5 px-6">
          <h2 class="text-lg font-extrabold">Which AI</h2>
          <div class="grid gap-3 sm:grid-cols-3">
            <button
              v-for="p in providers"
              :key="p.value"
              type="button"
              class="rounded-2xl border p-4 text-left transition-all hover:-translate-y-0.5"
              :class="ai.provider === p.value ? 'border-primary bg-primary/10 ring-2 ring-primary/25' : 'bg-background/40 hover:border-primary/50'"
              @click="ai.provider = p.value"
            >
              <component :is="p.value === 'none' ? Power : Sparkles" class="mb-2 size-6 text-primary" />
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
            </Field>
            <Field label="Claude API key" :hint="keySet['ai.anthropicKey'] ? 'A key is saved. Type a new one to replace it.' : 'Create one at console.anthropic.com → API keys. Stored on your server only.'">
              <SecretInput v-model="ai.anthropicKey" :placeholder="keySet['ai.anthropicKey'] ? '•••••••••••• (saved)' : 'sk-ant-…'" />
            </Field>
          </template>
          <template v-else-if="ai.provider === 'openai'">
            <Field label="Model" hint="Any chat model name from your OpenAI account.">
              <Input v-model="ai.openaiModel" placeholder="gpt-5-mini" />
            </Field>
            <Field label="OpenAI API key" :hint="keySet['ai.openaiKey'] ? 'A key is saved. Type a new one to replace it.' : 'Create one at platform.openai.com → API keys. Stored on your server only.'">
              <SecretInput v-model="ai.openaiKey" :placeholder="keySet['ai.openaiKey'] ? '•••••••••••• (saved)' : 'sk-…'" />
            </Field>
          </template>
        </Card>

        <Card class="gap-5 px-6">
          <h2 class="text-lg font-extrabold">Personality</h2>
          <div class="grid gap-5 sm:grid-cols-2">
            <Field label="Robot's name" hint="What it calls itself."><Input v-model="ai.robotName" maxlength="40" /></Field>
            <Field label="Your name" hint="So it can greet you."><Input v-model="ai.ownerName" maxlength="60" placeholder="e.g. Carel" /></Field>
          </div>
          <Field label="Who is it?" hint="Each personality has its own way of talking, quirks and replies to the voice commands.">
            <Select v-model="ai.personality">
              <option v-for="p in personalities" :key="p.id" :value="p.id">{{ p.name }}: {{ p.tagline }}</option>
            </Select>
            <NuxtLink to="/personality" class="mt-1 inline-block text-xs font-semibold text-primary">Meet the personalities, or write your own</NuxtLink>
          </Field>
          <Field label="Notes for every personality" hint="Things it should know whoever it is: about you, your home, your pets, words to avoid.">
            <Textarea v-model="ai.persona" rows="3" placeholder="e.g. I work from home and drink too much coffee. The cat is called Biscuit." />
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
          <div class="max-h-80 min-h-32 space-y-3 overflow-y-auto rounded-2xl bg-background/40 p-3">
            <p v-if="!chat.length" class="py-8 text-center text-sm text-muted-foreground">Ask something, like "What's the weather tomorrow?" or "Tell me a joke".</p>
            <template v-for="(t, i) in chat" :key="i">
              <div class="flex justify-end"><p class="max-w-[85%] rounded-2xl rounded-br-md bg-primary px-3.5 py-2 text-sm text-primary-foreground">{{ t.me }}</p></div>
              <div v-if="t.reply" class="space-y-1">
                <p class="max-w-[85%] rounded-2xl rounded-bl-md bg-muted px-3.5 py-2 text-sm">{{ t.reply.say }}</p>
                <p class="text-[11px] text-muted-foreground"><span v-if="t.reply.source === 'command'" class="font-semibold text-primary">built-in command · </span>{{ t.reply.expression }} face · {{ t.reply.chest }} chest · {{ t.reply.gesture }} · {{ (t.reply.ms / 1000).toFixed(1) }} s</p>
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
