<script setup lang="ts">
import { Bot, CornerDownLeft, MessageSquareQuote, Monitor, Moon, Search, SlidersHorizontal, Sun, Volume2, VolumeX } from '@lucide/vue'
import { DialogContent, DialogDescription, DialogOverlay, DialogPortal, DialogRoot, DialogTitle } from 'reka-ui'
import type { Component } from 'vue'
import { folderFor, navItems } from '~/lib/nav'
import { plain, score, searchEntries, sectionId } from '~/lib/search'
import { voiceCommands } from '~~/shared/commands'
import { soundModes } from '~~/shared/settings'

/**
 * One box that finds anything in the portal: a page, a single setting (it takes you to the card it
 * is on and lights it up), a robot, something to say, or a quick action such as mute.
 */
interface Result {
  key: string
  group: 'Do it now' | 'Robots' | 'Pages' | 'Settings' | 'Things to say'
  title: string
  detail: string
  icon: Component
  to?: string
  run?: () => unknown
  score: number
}

const { open } = useSearch()
const { today, refresh } = useToday()
const { mode } = useTheme()
const router = useRouter()
const { robotId, name } = useCurrentRobot()
const sound = computed(() => today.value?.robots.find((r) => r.id === robotId.value)?.sound)
const query = ref('')
const cursor = ref(0)

async function setSound(body: Record<string, unknown>, done: string) {
  if (await api('/api/sound', { method: 'POST', body: { ...body, ...(robotId.value ? { robot: robotId.value } : {}) } })) {
    await Promise.all([refresh(), useSettings().load()])
    useToast().good(done)
  }
}

const actions = computed<Omit<Result, 'score'>[]>(() => {
  const muted = sound.value?.muted
  return [
    { key: 'a-mute', group: 'Do it now', title: muted ? `Unmute ${name.value}` : `Mute ${name.value}`, detail: muted ? 'It may speak again' : 'Not a sound until you unmute', icon: muted ? Volume2 : VolumeX, run: () => setSound({ muted: !muted }, muted ? `${name.value} is unmuted.` : `${name.value} is muted.`) },
    ...soundModes.filter((m) => m.key !== sound.value?.mode).map((m) => ({ key: `a-mode-${m.key}`, group: 'Do it now' as const, title: `Sound mode of ${name.value}: ${m.label}`, detail: m.blurb, icon: SlidersHorizontal, run: () => setSound({ mode: m.key }, `Sound mode: ${m.label}.`) })),
    { key: 'a-light', group: 'Do it now', title: 'Light theme', detail: 'For this device', icon: Sun, run: () => (mode.value = 'light') },
    { key: 'a-dark', group: 'Do it now', title: 'Dark theme', detail: 'For this device', icon: Moon, run: () => (mode.value = 'dark') },
    { key: 'a-auto', group: 'Do it now', title: 'Theme follows this device', detail: 'Light by day, dark by night', icon: Monitor, run: () => (mode.value = 'system') },
  ]
})
const actionWords: Record<string, string> = { 'a-mute': 'silence quiet sound off on', 'a-light': 'bright white appearance', 'a-dark': 'night black appearance', 'a-auto': 'system automatic appearance' }

const robotCorners: [title: string, to: string, words: string][] = [
  ['Wi-Fi networks and firmware update', '?tab=wifi', 'ota version new network ssid password self-test parts pins presence knob add'],
  ['What is connected: check its parts, or switch one on', '?tab=wifi', 'detect detected hardware chips devices diagnostic amplifier speaker microphone missing wiring add servo arms silent no sound'],
  ['Make it say something', '?tab=speak', 'speak talk text words'],
  ['Move its arms', '?tab=move', 'servo gesture wave flap dance'],
  ['Activity and conversations', '#activity', 'chat history commands log what it did said heard before'],
  ['Remove this robot', '#remove-this-robot', 'delete unpair forget'],
]

const results = computed<Result[]>(() => {
  const q = query.value.trim()
  if (!q) {
    // Nothing typed yet: what people most often come here for.
    return [
      ...(today.value?.robots ?? []).map((r) => ({ key: `r-${r.id}`, group: 'Robots' as const, title: r.name, detail: r.online ? `Online · feeling ${r.mood.label.toLowerCase()}` : 'Offline', icon: Bot, to: `/robots/${r.id}`, score: 1 })),
      ...actions.value.slice(0, 1).map((a) => ({ ...a, score: 1 })),
      ...navItems.map((n) => ({ key: `p-${n.to}`, group: 'Pages' as const, title: n.label, detail: n.about, icon: n.icon, to: n.to, score: 1 })),
    ]
  }
  // Every word first; when that finds nothing, anything with one of the words.
  const search = (loose: boolean) => {
    const found: Result[] = []
    for (const r of today.value?.robots ?? []) {
      const s = score(q, r.name, 'robot', loose)
      if (s) found.push({ key: `r-${r.id}`, group: 'Robots', title: r.name, detail: r.online ? 'Online' : 'Offline', icon: Bot, to: `/robots/${r.id}`, score: s + 2 })
      // The corners of a robot's own page.
      for (const [title, to, words] of robotCorners) {
        const c = score(q, title, words, loose)
        if (c) found.push({ key: `r-${r.id}-${to}`, group: 'Robots', title: `${r.name}: ${title}`, detail: 'On its overview', icon: Bot, to: `/robots/${r.id}${to}`, score: c - 0.5 })
      }
    }
    for (const a of actions.value) {
      const s = score(q, a.title, actionWords[a.key] ?? 'sound alerts', loose)
      if (s) found.push({ ...a, score: s })
    }
    for (const n of navItems) {
      const s = score(q, n.label, `${n.about} ${folderFor(n.to)?.label ?? ''}`, loose)
      if (s) found.push({ key: `p-${n.to}`, group: 'Pages', title: n.label, detail: n.about, icon: n.icon, to: n.to, score: s + 1 })
    }
    for (const e of searchEntries) {
      const s = score(q, e.title, `${e.words ?? ''} ${e.section ?? ''} ${e.page}`, loose)
      if (!s) continue
      const page = navItems.find((n) => n.to === e.to)
      found.push({ key: `s-${e.to}-${e.title}`, group: 'Settings', title: e.title, detail: (page?.perRobot && page.copies ? `${name.value} · ` : '') + (e.section && plain(e.section) !== plain(e.title) ? `${e.page} · ${e.section}` : e.page), icon: page?.icon ?? Search, to: e.section ? `${e.to}#${sectionId(e.section)}` : e.to, score: s })
    }
    for (const c of voiceCommands) {
      const s = score(q, `${c.title} ${c.examples[0]}`, `${c.examples.join(' ')} ${c.group}`, loose)
      if (s) found.push({ key: `c-${c.key}`, group: 'Things to say', title: `“${c.examples[0]}”`, detail: c.does, icon: MessageSquareQuote, to: `/commands?q=${encodeURIComponent(c.title)}`, score: s - 1 })
    }
    return found
  }
  let found = search(false)
  if (!found.length) found = search(true)
  const order: Result['group'][] = ['Robots', 'Do it now', 'Pages', 'Settings', 'Things to say']
  const limit: Record<Result['group'], number> = { 'Robots': 4, 'Do it now': 3, 'Pages': 4, 'Settings': 8, 'Things to say': 4 }
  // The group holding the best answer comes first; inside a group, best first.
  const best = (g: Result['group']) => Math.max(0, ...found.filter((f) => f.group === g).map((f) => f.score))
  return order
    .filter((g) => found.some((f) => f.group === g))
    .sort((a, b) => best(b) - best(a))
    .flatMap((g) => found.filter((f) => f.group === g).sort((a, b) => b.score - a.score).slice(0, limit[g]))
})
const grouped = computed(() => {
  const out: { label: string; items: (Result & { index: number })[] }[] = []
  results.value.forEach((r, index) => {
    const last = out[out.length - 1]
    if (last?.label === r.group) last.items.push({ ...r, index })
    else out.push({ label: r.group, items: [{ ...r, index }] })
  })
  return out
})

watch(query, () => (cursor.value = 0))
watch(open, (o) => {
  if (o) {
    query.value = ''
    cursor.value = 0
    refresh()
  }
})

const list = ref<HTMLElement>()
function move(by: number) {
  const n = results.value.length
  if (!n) return
  cursor.value = (cursor.value + by + n) % n
  nextTick(() => list.value?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest' }))
}
function choose(r: Result | undefined) {
  if (!r) return
  open.value = false
  if (r.run) r.run()
  else if (r.to) router.push(r.to)
}

// Ctrl K or ⌘K anywhere; "/" when not typing in a box.
function onKey(e: KeyboardEvent) {
  const typing = e.target instanceof HTMLElement && (e.target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName))
  if ((e.key === 'k' || e.key === 'K') && (e.metaKey || e.ctrlKey)) {
    e.preventDefault()
    open.value = !open.value
  } else if (e.key === '/' && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) {
    e.preventDefault()
    open.value = true
  }
}
onMounted(() => window.addEventListener('keydown', onKey))
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))
</script>

<template>
  <DialogRoot v-model:open="open">
    <DialogPortal>
      <DialogOverlay class="fixed inset-0 z-50 bg-black/55 backdrop-blur-[2px] data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
      <DialogContent
        class="fixed top-[10vh] left-1/2 z-50 flex max-h-[min(34rem,78vh)] w-[calc(100%-1.5rem)] max-w-xl -translate-x-1/2 flex-col overflow-hidden rounded-2xl border bg-popover text-popover-foreground shadow-2xl duration-150 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 max-sm:top-3 max-sm:max-h-[calc(100dvh-1.5rem)]"
        aria-describedby="search-help"
      >
        <DialogTitle class="sr-only">Search the portal</DialogTitle>
        <DialogDescription id="search-help" class="sr-only">Type to find a page, a setting, a robot or something to say. Arrow keys move, Enter opens.</DialogDescription>
        <div class="flex items-center gap-3 border-b px-4">
          <Search class="size-5 shrink-0 text-muted-foreground" />
          <input
            v-model="query"
            type="text"
            inputmode="search"
            enterkeyhint="go"
            autocomplete="off"
            autocapitalize="off"
            spellcheck="false"
            placeholder="Find a page, a setting, a robot…"
            class="h-14 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground"
            role="combobox"
            aria-expanded="true"
            aria-controls="search-results"
            :aria-activedescendant="results[cursor] ? `sr-${cursor}` : undefined"
            @keydown.down.prevent="move(1)"
            @keydown.up.prevent="move(-1)"
            @keydown.enter.prevent="choose(results[cursor])"
          />
          <button type="button" class="rounded-md border px-1.5 py-0.5 text-[11px] font-bold text-muted-foreground hover:text-foreground" @click="open = false">Esc</button>
        </div>
        <div id="search-results" ref="list" role="listbox" aria-label="Results" class="min-h-0 flex-1 overflow-y-auto p-2">
          <div v-if="!results.length" class="px-4 py-10 text-center">
            <p class="font-bold">Nothing called “{{ query }}”</p>
            <p class="mt-1 text-sm text-muted-foreground">Try another word for it: “loud” for volume, “colour” for the eyes, “update” for firmware.</p>
          </div>
          <div v-for="g in grouped" :key="g.label" class="mb-1">
            <p class="px-3 pt-2 pb-1 text-[11px] font-bold tracking-widest text-muted-foreground uppercase">{{ g.label }}</p>
            <button
              v-for="r in g.items"
              :id="`sr-${r.index}`"
              :key="r.key"
              type="button"
              role="option"
              :aria-selected="cursor === r.index"
              :data-active="cursor === r.index"
              class="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left outline-none"
              :class="cursor === r.index ? 'bg-primary/12' : 'hover:bg-accent/60'"
              @mousemove="cursor = r.index"
              @click="choose(r)"
            >
              <span class="flex size-8 shrink-0 items-center justify-center rounded-lg" :class="cursor === r.index ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground'"><component :is="r.icon" class="size-4" /></span>
              <span class="min-w-0 flex-1">
                <span class="block truncate text-sm font-bold">{{ r.title }}</span>
                <span class="block truncate text-xs text-muted-foreground">{{ r.detail }}</span>
              </span>
              <CornerDownLeft v-if="cursor === r.index" class="size-4 shrink-0 text-muted-foreground max-sm:hidden" />
            </button>
          </div>
        </div>
        <div class="flex items-center gap-4 border-t px-4 py-2 text-[11px] text-muted-foreground max-sm:hidden">
          <span><kbd class="rounded border px-1 font-sans font-bold">↑</kbd> <kbd class="rounded border px-1 font-sans font-bold">↓</kbd> to move</span>
          <span><kbd class="rounded border px-1 font-sans font-bold">Enter</kbd> to open</span>
          <span class="ml-auto">Open this from anywhere with <kbd class="rounded border px-1 font-sans font-bold">/</kbd> or <kbd class="rounded border px-1 font-sans font-bold">Ctrl K</kbd></span>
        </div>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>
