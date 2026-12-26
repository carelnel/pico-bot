<script setup lang="ts">
import { boardName } from '~~/shared/boards'
import { Check, Cpu, Plug, Radar, ScanFace } from '@lucide/vue'
import type { RobotSummary } from '~~/shared/protocol'
import { ago } from '~/lib/time'

interface Discovery {
  pending: RobotSummary[]
  heard: { id: string; name?: string; board?: string; ip: string; at: string }[]
}
const found = ref<Discovery>({ pending: [], heard: [] })
const codes = reactive<Record<string, string>>({})
const names = reactive<Record<string, string>>({})
/** Whose settings a new robot starts with; '' for the usual ones. */
const likes = reactive<Record<string, string>>({})
const { robots, refresh: refreshRobots } = useRobots()
const { load: loadSettings } = useSettings()
const pairing = ref<string | null>(null)
usePoll(async () => {
  const d = await $fetch<Discovery>('/api/discovery').catch(() => null)
  if (d) found.value = d
}, 2000)

async function pair(robot: RobotSummary) {
  pairing.value = robot.id
  const done = await api<RobotSummary>(`/api/discovery/${robot.id}`, { method: 'POST', body: { code: codes[robot.id] ?? '', name: names[robot.id] || robot.name, ...(likes[robot.id] ? { copyFrom: likes[robot.id] } : {}) } })
  pairing.value = null
  if (done) {
    await Promise.all([loadSettings(), refreshRobots()])
    useToast().good(`${done.name} is paired! Say hello 👋`)
    await navigateTo(`/robots/${done.id}`)
  }
}

const steps = [
  { icon: Cpu, title: 'Flash the firmware', text: 'On Build & flash, plug the board in and press "Set up the board": everything it needs goes on, your Wi-Fi included.' },
  { icon: Plug, title: 'Switch it on', text: 'The robot joins your Wi-Fi and says hello to this server. Its chest shows the Wi-Fi animation while it connects.' },
  { icon: ScanFace, title: 'Type the code', text: 'A 4-digit code appears on its face. Type it in below: that proves it\'s the robot in front of you.' },
]
</script>

<template>
  <div>
    <PageHeader title="Add a robot" subtitle="New robots appear here by themselves as soon as they're switched on." />

    <div class="mb-10 grid gap-4 md:grid-cols-3">
      <Card v-for="(s, i) in steps" :key="i" class="gap-3 px-5 py-5">
        <div class="flex items-center gap-3">
          <span class="flex size-10 items-center justify-center rounded-2xl bg-primary/15 text-primary"><component :is="s.icon" class="size-5" /></span>
          <span class="text-xs font-bold text-muted-foreground">STEP {{ i + 1 }}</span>
        </div>
        <h2 class="font-extrabold" data-no-section>{{ s.title }}</h2>
        <p class="text-sm text-muted-foreground">{{ s.text }}</p>
        <NuxtLink v-if="i === 0" to="/firmware" class="text-sm font-bold text-primary">Go to Build & flash →</NuxtLink>
      </Card>
    </div>

    <h2 class="mb-4 flex items-center gap-2 text-xl font-extrabold" data-no-section>
      <span class="relative flex size-3"><span class="absolute inline-flex size-full animate-ping rounded-full bg-primary opacity-60" /><span class="relative inline-flex size-3 rounded-full bg-primary" /></span>
      Looking for robots…
    </h2>

    <div v-if="found.pending.length" class="grid gap-5 md:grid-cols-2">
      <Card v-for="r in found.pending" :key="r.id" class="gap-5 px-6">
        <div class="flex items-center gap-5">
          <RobotPreview :size="110" :text="['PAIR', '••••']" chest="notification" />
          <div class="min-w-0 space-y-1">
            <h2 class="text-lg font-extrabold" data-no-section>{{ r.name }}</h2>
            <p class="text-sm text-muted-foreground">{{ boardName(r.board) ?? 'Unknown board' }} · {{ r.ip ?? 'no address' }}</p>
            <p class="text-xs text-muted-foreground">Said hello {{ ago(r.lastSeen) }}</p>
            <p v-if="r.again" class="text-xs font-semibold text-foreground">You already have this robot. Pair it again only if it was reset and is showing this code on its own face.</p>
          </div>
        </div>
        <form class="space-y-3" @submit.prevent="pair(r)">
          <Field label="Code on its face" hint="Four digits, shown big on the round screen.">
            <Input
              v-model="codes[r.id]"
              inputmode="numeric"
              maxlength="4"
              placeholder="0000"
              autocomplete="off"
              class="h-14 text-center font-mono text-3xl tracking-[0.6em]"
            />
          </Field>
          <Field label="Give it a name">
            <Input v-model="names[r.id]" :placeholder="r.name" maxlength="40" />
          </Field>
          <Field v-if="robots?.length" label="Start with" hint="Its face, voice, wake word and the rest. You can change everything afterwards, for this robot alone.">
            <Select v-model="likes[r.id]" aria-label="Whose settings it starts with">
              <option :value="undefined">The usual settings</option>
              <option v-for="o in robots" :key="o.id" :value="o.id">The settings of {{ o.name }}</option>
            </Select>
          </Field>
          <Button type="submit" size="lg" class="w-full rounded-xl" :disabled="(codes[r.id] ?? '').length !== 4 || pairing === r.id">
            <Check /> Pair this robot
          </Button>
        </form>
      </Card>
    </div>
    <Card v-else class="items-center px-6 py-10 text-center">
      <Radar class="size-12 animate-pulse text-primary" />
      <p class="font-bold">No robot waiting to be paired yet.</p>
      <p class="max-w-md text-sm text-muted-foreground">Switch your robot on (or press its reset button). It can take up to half a minute to join the Wi-Fi.</p>
      <p class="max-w-md text-sm text-muted-foreground">Still nothing? Plug it into this computer: the <NuxtLink to="/cable" class="font-semibold text-primary">USB cable</NuxtLink> page shows what it is doing and what holds it up.</p>
    </Card>

    <div v-if="found.heard.length" class="mt-8">
      <h3 class="mb-3 font-extrabold">Heard on the network, but not reaching this server</h3>
      <p class="mb-3 text-sm text-muted-foreground">These robots are calling out, which means the server address in their config.py doesn't answer. This server has told them its address; give them a minute, or re-download their firmware.</p>
      <div class="space-y-2">
        <div v-for="h in found.heard" :key="h.id" class="flex items-center justify-between rounded-xl border bg-card px-4 py-3 text-sm">
          <span class="font-semibold">{{ h.name ?? h.id }}</span>
          <span class="text-muted-foreground">{{ h.ip }} · {{ ago(h.at) }}</span>
        </div>
      </div>
    </div>
  </div>
</template>
