<script setup lang="ts">
import { Check, ChevronDown, CircleHelp, Copy, Download, FlaskConical, Search, Stethoscope, Terminal } from '@lucide/vue'
import type { Board } from '~~/shared/boards'
import { helpGroups, helpItems } from '~~/shared/help'

// Starts from what you see ("the screen stays dark") and ends in a fix, or in a small test program
// that finds the fix. The tests come with this board's pins already filled in.
interface FilledTest { file: string; title: string; about: string; needs: string; source: string }
interface Meta { boards: Board[] }

const query = ref('')
const open = ref<string | null>(null)
const shown = computed(() => {
  const words = query.value.toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return helpItems
  return helpItems.filter((i) => {
    const text = `${i.symptom} ${i.likely} ${i.steps.join(' ')} ${i.group}`.toLowerCase()
    return words.every((w) => text.includes(w))
  })
})
const groups = computed(() => helpGroups.map((g) => ({ name: g, items: shown.value.filter((i) => i.group === g) })).filter((g) => g.items.length))

// The board tests, for the board (and the pins) last chosen on Build & flash.
const meta = ref<Meta | null>(null)
const boardKey = ref('firebeetle2_s3')
const pins = ref<Record<string, number>>({})
const tests = ref<FilledTest[]>([])
const picked = ref('01_board')
const test = computed(() => tests.value.find((t) => t.file === picked.value))
const testNumber = (file: string) => Number(file.slice(0, 2))
const params = computed(() => new URLSearchParams({ board: boardKey.value, pins: JSON.stringify(pins.value) }).toString())
async function loadTests() {
  tests.value = (await api<FilledTest[]>(`/api/boardtests?${params.value}`)) ?? []
}
onMounted(async () => {
  try {
    const saved = JSON.parse(localStorage.getItem('pico-bot-firmware') ?? '{}') as { board?: string; pins?: Record<string, number> }
    if (saved.board) boardKey.value = saved.board
    if (saved.pins) pins.value = saved.pins
  } catch {
    // Nothing saved yet: the recommended board's standard pins.
  }
  meta.value = await $fetch<Meta>('/api/firmware/meta').catch(() => null)
  await loadTests()
  const hash = decodeURIComponent(location.hash.slice(1))
  if (helpItems.some((i) => i.id === hash)) {
    open.value = hash
    await nextTick()
    document.getElementById(hash)?.scrollIntoView({ block: 'start' })
  }
})
watch(boardKey, () => {
  pins.value = {}
  void loadTests()
})
const boardOptions = computed(() => (meta.value?.boards ?? []).map((b) => ({ value: b.key as string, label: b.short })))
const ownPins = computed(() => Object.keys(pins.value).length > 0)

const copied = ref(false)
async function copy() {
  if (!test.value) return
  await navigator.clipboard.writeText(test.value.source)
  copied.value = true
  setTimeout(() => (copied.value = false), 1500)
}
function download() {
  if (!test.value) return
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([test.value.source], { type: 'text/x-python' }))
  a.download = `${test.value.file}.py`
  a.click()
}
async function showTest(file: string) {
  picked.value = file
  await nextTick()
  document.getElementById('board-tests')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}
</script>

<template>
  <div>
    <PageHeader eyebrow="Help" title="When something doesn't work" subtitle="Start from what you see. Each answer lists what to check, most likely first, and many end in a small test that finds the fault for you." />

    <div class="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <!-- What you see -->
      <div class="min-w-0 space-y-6">
        <div class="relative">
          <Search class="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-muted-foreground" />
          <Input v-model="query" type="search" placeholder="What do you see? Try: dark, no sound, wi-fi, update…" class="h-12 rounded-2xl pl-12 text-base" aria-label="Search the help" />
        </div>

        <p v-if="!groups.length" class="rounded-2xl border px-5 py-6 text-sm text-muted-foreground">
          Nothing here matches "{{ query }}". Try a single word, or run board test 1 on the right: it says what the board itself thinks is wrong.
        </p>

        <section v-for="g in groups" :key="g.name" class="space-y-2">
          <h2 class="px-1 text-xs font-bold tracking-widest text-muted-foreground uppercase">{{ g.name }}</h2>
          <Card class="gap-0 divide-y overflow-hidden p-0">
            <div v-for="i in g.items" :id="i.id" :key="i.id" class="scroll-mt-24">
              <button type="button" class="flex w-full items-center gap-3 px-5 py-3.5 text-left transition-colors hover:bg-accent/50" :aria-expanded="open === i.id" @click="open = open === i.id ? null : i.id">
                <CircleHelp class="size-5 shrink-0 text-primary" />
                <RichText class="min-w-0 flex-1 font-semibold" :text="i.symptom" />
                <ChevronDown class="size-4 shrink-0 text-muted-foreground transition-transform" :class="open === i.id && 'rotate-180'" />
              </button>
              <div v-if="open === i.id" class="space-y-3 px-5 pb-5 pl-13 text-sm">
                <p v-if="i.likely" class="rounded-xl bg-primary/10 px-3 py-2"><b>Most likely:</b> <RichText :text="i.likely" /></p>
                <ol class="list-decimal space-y-2 pl-5 text-muted-foreground">
                  <li v-for="(s, n) in i.steps" :key="n"><RichText :text="s" /></li>
                </ol>
                <Button v-if="i.test" size="sm" variant="outline" class="rounded-xl" @click="showTest(i.test)"><FlaskConical /> Open board test {{ testNumber(i.test) }}</Button>
              </div>
            </div>
          </Card>
        </section>

        <Card class="gap-3 px-6">
          <h2 class="flex items-center gap-2 text-lg font-extrabold"><Stethoscope class="size-5 text-primary" /> The server checks itself</h2>
          <p class="text-sm text-muted-foreground">On the server, as root, one command checks the services, the port, the firewall, the disk, the speech models and the internet connection, and says what to do about each thing it finds:</p>
          <pre class="overflow-x-auto rounded-xl bg-[#0d1117] p-4 font-mono text-sm text-[#7ee787]">pico-bot doctor</pre>
          <p class="text-sm text-muted-foreground">Inside the portal, the <NuxtLink to="/about" class="font-semibold text-primary">System</NuxtLink> page has a check-up of the settings, and <NuxtLink to="/diagnostics" class="font-semibold text-primary">Diagnostics</NuxtLink> shows what each robot reported about itself.</p>
        </Card>
      </div>

      <!-- Board tests -->
      <div id="board-tests" class="min-w-0 scroll-mt-24 space-y-6 xl:sticky xl:top-8 xl:self-start">
        <Card class="gap-5 px-6">
          <div class="flex flex-wrap items-start justify-between gap-3">
            <div class="flex items-center gap-3">
              <span class="flex size-10 items-center justify-center rounded-2xl bg-primary/15 text-primary"><FlaskConical class="size-5" /></span>
              <div>
                <h2 class="text-lg font-extrabold">Board tests</h2>
                <p class="text-sm text-muted-foreground">Ten small programs. Each tries one part and says what is wrong in plain words.</p>
              </div>
            </div>
            <Button as-child variant="outline" size="sm" class="rounded-xl"><a :href="`/api/boardtests/zip?${params}`"><Download /> All ten</a></Button>
          </div>

          <div class="space-y-2">
            <Segmented v-if="boardOptions.length" v-model="boardKey" :options="boardOptions" size="sm" />
            <p class="text-xs text-muted-foreground">
              <template v-if="ownPins">Filled in with the pins you typed on <NuxtLink to="/firmware" class="font-semibold text-primary">Build &amp; flash</NuxtLink>.</template>
              <template v-else>Filled in with this board's standard pins.</template>
              When the robot's files are on the board, a test uses the pins in its <code class="font-mono">config.py</code> instead.
            </p>
          </div>

          <div class="grid gap-2 sm:grid-cols-2">
            <button
              v-for="t in tests"
              :key="t.file"
              type="button"
              class="flex items-start gap-3 rounded-xl border px-3 py-2.5 text-left text-sm transition-all"
              :class="picked === t.file ? 'border-primary bg-primary/10 ring-2 ring-primary/25' : 'bg-background/40 hover:border-primary/50'"
              @click="picked = t.file"
            >
              <span class="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/15 text-xs font-bold text-primary">{{ testNumber(t.file) }}</span>
              <span class="font-semibold">{{ t.title }}</span>
            </button>
          </div>

          <div v-if="test" class="space-y-3">
            <div class="rounded-2xl bg-muted/50 px-4 py-3 text-sm">
              <p class="font-bold">Test {{ testNumber(test.file) }}: {{ test.title }}</p>
              <p class="mt-1 text-muted-foreground">{{ test.about }}</p>
              <p class="mt-1 text-muted-foreground"><b class="text-foreground">You:</b> {{ test.needs }}</p>
            </div>
            <ol class="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
              <li>Plug the robot into your computer and open Thonny. Press the red <b class="text-foreground">Stop</b> button.</li>
              <li><b class="text-foreground">File → New</b>, paste the test, and press the green <b class="text-foreground">Run</b> button (F5). If Thonny asks where to save, choose <i>This computer</i>.</li>
              <li>Read and answer in the <b class="text-foreground">Shell</b> at the bottom. The last lines, after RESULT, say what to do.</li>
            </ol>
            <div class="flex flex-wrap gap-2">
              <Button class="rounded-xl" @click="copy"><Check v-if="copied" /><Copy v-else /> {{ copied ? 'Copied' : 'Copy the test' }}</Button>
              <Button variant="outline" class="rounded-xl" @click="download"><Download /> {{ test.file }}.py</Button>
            </div>
            <details class="rounded-xl border">
              <summary class="flex cursor-pointer items-center gap-2 px-4 py-2.5 text-sm font-semibold"><Terminal class="size-4 text-primary" /> Look at the program</summary>
              <pre class="max-h-[26rem] overflow-auto rounded-b-xl bg-[#0d1117] p-4 font-mono text-[11px] leading-relaxed text-[#c9d1d9]">{{ test.source }}</pre>
            </details>
            <p class="text-xs text-muted-foreground">Nothing is saved on the board, and the robot's own files are not touched. Afterwards, unplug the robot and plug it into its power again, or type <code class="font-mono">import main</code> in the Shell.</p>
          </div>
        </Card>
      </div>
    </div>
  </div>
</template>
