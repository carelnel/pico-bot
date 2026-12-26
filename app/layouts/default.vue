<script setup lang="ts">
import { BellOff, BellRing, Bot, ChevronDown, Ellipsis, Eye, EyeOff, Palette, Presentation, Plus, Search, SlidersHorizontal, Volume1, Volume2, VolumeX, WifiOff } from '@lucide/vue'
import { PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from 'reka-ui'
import type { NavEntry, NavFolder, NavGroup } from '~/lib/nav'
import { folderFor, isActivePath, isFolder, navGroups, navItems, ownPage, tabBar } from '~/lib/nav'
import { soundModes } from '~~/shared/settings'

const route = useRoute()
const { show: showSearch } = useSearch()
const isActive = (to: string) => isActivePath(route.path, to)
startSections()

// The robot the settings pages are about: named above them in the menu, and switched there.
const { robots, robot, robotId, name } = useCurrentRobot()
const { refresh: refreshRobots } = useRobots()
usePoll(refreshRobots, 8000)
const entriesOf = (group: NavGroup): NavEntry[] => (group.key === 'robot' && robotId.value ? [ownPage(robotId.value), ...group.entries] : group.entries)
// One folder is open at a time, so the menu keeps to one screen. The page you are on opens its own.
const openFolder = ref(folderFor(route.path)?.key ?? '')
const toggleFolder = (folder: NavFolder) => (openFolder.value = openFolder.value === folder.key ? '' : folder.key)
const inFolder = (folder: NavFolder) => folder.items.some((i) => isActive(i.to))
watch(() => route.path, (path) => (openFolder.value = folderFor(path)?.key ?? ''))
// A link can say whose settings it means: /voice?robot=pb-1
const { settings, load: loadSettings } = useSettings()
watch([() => route.query.robot, settings], async ([id]) => {
  if (typeof id !== 'string' || !settings.value) return
  if (settings.value.robots[id]) setCurrentRobot(id)
  const { robot: _, ...query } = route.query
  await navigateTo({ path: route.path, query, hash: route.hash }, { replace: true })
}, { immediate: true })

// Pages without a big header of their own still name themselves in the browser tab.
useHead({ titleTemplate: (t) => t || 'Pico-Bot' })

// A count on Diagnostics when something went wrong since you last looked, and a dot on System when a newer server is out.
const unseen = ref(0)
const { updates, refresh: refreshUpdates } = useUpdates()
const serverBehind = computed(() => Boolean(updates.value?.release))
usePoll(async () => {
  unseen.value = route.path === '/diagnostics' ? 0 : (await $fetch<{ unseen: number }>('/api/diagnostics/unseen').catch(() => null))?.unseen ?? unseen.value
  refreshUpdates()
}, 20_000)
const badge = (to: string) => (to === '/diagnostics' && unseen.value ? 'count' : to === '/about' && serverBehind.value ? 'dot' : '')
// A folded folder passes on the badge of what is inside.
const folderBadge = (folder: NavFolder) => (openFolder.value === folder.key ? '' : folder.items.map((i) => badge(i.to)).find(Boolean) ?? '')
const setupNeedsYou = computed(() => Boolean(unseen.value) || serverBehind.value)

// Mute, sound mode, volume and brightness: one tap away from every page.
const { today, refresh, reachable } = useToday()
// A demo is on: a banner on every page, and the pages that are all about the owner stay covered.
const demoNow = computed(() => Boolean(today.value?.demo && (today.value.demo.on || today.value.demo.away.length)))
const demoWhy = computed(() => {
  const d = today.value?.demo
  if (!d) return ''
  if (d.on) return d.until ? `Until ${new Date(d.until).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.` : 'Until you switch it off.'
  return `${d.away.join(' and ')} ${d.away.length > 1 ? 'are' : 'is'} away from home.`
})
const curtain = computed(() => demoNow.value && !demoReveal.value && ['/today', '/memory', '/changes'].includes(route.path))
watch(demoNow, (on) => !on && (demoReveal.value = false))
const reveal = (on: boolean) => (demoReveal.value = on)
usePoll(refresh, 8000)
// Back after an outage: fetch what the page could not get while it was away.
watch(reachable, (up) => up && loadSettings())
const quickOpen = ref(false)
const sound = computed(() => today.value?.robots.find((r) => r.id === robotId.value)?.sound ?? settings.value?.sound)
const soundIcon = computed(() => {
  const s = sound.value
  if (s?.muted) return VolumeX
  return { normal: Volume2, soft: Volume1, visual: Eye, dnd: BellOff }[s?.mode ?? 'normal']
})
const soundLabel = computed(() => {
  const s = sound.value
  if (s?.muted) return 'Muted'
  return soundModes.find((m) => m.key === (s?.mode ?? 'normal'))?.label ?? 'Normal'
})
const ringing = computed(() => today.value?.robots.filter((r) => r.ringing) ?? [])
async function stopRinging() {
  for (const r of ringing.value) await api(`/api/robots/${r.id}/stop`, { method: 'POST' })
  refresh()
}

// The sidebar scrolls on a short screen: a soft fade says there is more, and the page you are on stays in view.
const sideNav = ref<HTMLElement>()
const fade = reactive({ top: false, bottom: false })
function measure() {
  const el = sideNav.value
  if (!el) return
  fade.top = el.scrollTop > 4
  fade.bottom = el.scrollTop + el.clientHeight < el.scrollHeight - 4
}
onMounted(() => {
  measure()
  window.addEventListener('resize', measure)
  nextTick(() => sideNav.value?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: 'nearest' }))
})
onBeforeUnmount(() => window.removeEventListener('resize', measure))
/** The open folder with all its pages, or else the page you are on, is in view. */
function settle() {
  const el = sideNav.value
  ;(el?.querySelector('[data-open="true"]') ?? el?.querySelector('[aria-current="page"]'))?.scrollIntoView({ block: 'nearest' })
  measure()
}
// Again once a folder has finished unfolding.
const onUnfolded = (e: TransitionEvent) => e.propertyName === 'grid-template-rows' && settle()
watch([() => route.path, openFolder], () => nextTick(settle))

// Phone: everything that isn't on the tab bar.
const moreOpen = ref(false)
watch(() => route.fullPath, () => (moreOpen.value = false))
const moreActive = computed(() => !tabBar.some((t) => isActive(t.to)))
const isMac = ref(false)
onMounted(() => (isMac.value = /Mac|iPhone|iPad/.test(navigator.platform)))

// A virtual robot that was switched on in this tab comes back on after a reload.
onMounted(() => useVirtualRobot().resume())
</script>

<template>
  <div class="min-h-dvh lg:pl-64 print:pl-0">
    <a href="#content" class="sr-only z-[60] rounded-xl bg-primary px-4 py-2 font-bold text-primary-foreground focus:not-sr-only focus:fixed focus:top-3 focus:left-3">Skip to the page</a>

    <!-- Sidebar (desktop) -->
    <aside class="glass print:hidden fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r px-3 pt-4 pb-3 lg:flex">
      <NuxtLink to="/" class="mb-3 flex items-center gap-3 rounded-xl px-2">
        <span class="flex size-10 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-lg shadow-primary/30">
          <Bot class="size-6" />
        </span>
        <span>
          <span class="block text-lg leading-none font-extrabold tracking-tight">Pico-Bot</span>
          <span class="text-xs text-muted-foreground">desk companion</span>
        </span>
      </NuxtLink>
      <button type="button" class="mx-1 mb-2 flex h-9 items-center gap-2 rounded-xl border bg-background/50 px-3 text-sm text-muted-foreground transition-colors hover:border-primary/50 hover:text-foreground" @click="showSearch">
        <Search class="size-4" />
        <span class="flex-1 text-left">Search</span>
        <kbd class="rounded-md border px-1.5 font-sans text-[11px] font-bold">{{ isMac ? '⌘K' : 'Ctrl K' }}</kbd>
      </button>
      <div class="relative flex min-h-0 flex-1 flex-col">
        <nav ref="sideNav" class="no-scrollbar flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto px-1 pt-1 pb-2" aria-label="Pages" @scroll.passive="measure" @transitionend="onUnfolded">
          <div v-for="group in navGroups" :key="group.label" class="tall:mb-1.5">
            <div v-if="group.key === 'robot'" class="mt-1 mb-1"><RobotSwitcher wide /></div>
            <p v-else class="mb-0.5 px-3 text-[11px] font-bold tracking-widest text-muted-foreground/80 uppercase">{{ group.label }}</p>
            <div class="flex flex-col gap-px">
              <template v-for="entry in entriesOf(group)" :key="entry.label">
                <div v-if="isFolder(entry)" :data-open="openFolder === entry.key">
                  <button
                    type="button"
                    class="flex w-full items-center gap-3 rounded-xl px-3 py-1 text-left text-sm font-semibold transition-colors tall:py-2"
                    :class="[inFolder(entry) ? 'text-primary' : 'text-muted-foreground hover:bg-accent hover:text-foreground', inFolder(entry) && openFolder !== entry.key && 'bg-primary/12']"
                    :aria-expanded="openFolder === entry.key"
                    :aria-controls="`menu-${entry.key}`"
                    @click="toggleFolder(entry)"
                  >
                    <component :is="entry.icon" class="size-[18px]" />
                    <span class="flex-1">{{ entry.label }}</span>
                    <MenuBadge :kind="folderBadge(entry)" :count="unseen" />
                    <ChevronDown class="size-4 opacity-60 transition-transform motion-reduce:transition-none" :class="openFolder === entry.key && 'rotate-180'" />
                  </button>
                  <div :id="`menu-${entry.key}`" class="grid transition-[grid-template-rows] duration-200 motion-reduce:transition-none" :class="openFolder === entry.key ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'" :inert="openFolder !== entry.key">
                    <div class="min-h-0 overflow-hidden">
                      <div class="my-0.5 ml-[21px] flex flex-col gap-px border-l pl-2.5">
                        <NuxtLink
                          v-for="item in entry.items"
                          :key="item.to"
                          :to="item.to"
                          class="flex items-center gap-3 rounded-lg px-3 py-[3px] text-sm font-semibold transition-colors tall:py-1.5"
                          :class="isActive(item.to) ? 'bg-primary/12 text-primary' : 'text-muted-foreground hover:bg-accent hover:text-foreground'"
                          :aria-current="isActive(item.to) ? 'page' : undefined"
                        >
                          <span class="flex-1">{{ item.label }}</span>
                          <MenuBadge :kind="badge(item.to)" :count="unseen" />
                        </NuxtLink>
                      </div>
                    </div>
                  </div>
                </div>
                <NuxtLink
                  v-else
                  :to="entry.to"
                  class="flex items-center gap-3 rounded-xl px-3 py-1 text-sm font-semibold transition-colors tall:py-2"
                  :class="isActive(entry.to) ? 'bg-primary/12 text-primary' : 'text-muted-foreground hover:bg-accent hover:text-foreground'"
                  :aria-current="isActive(entry.to) ? 'page' : undefined"
                >
                  <component :is="entry.icon" class="size-[18px]" />
                  <span class="flex-1">{{ entry.label }}</span>
                  <MenuBadge :kind="badge(entry.to)" :count="unseen" />
                </NuxtLink>
              </template>
            </div>
          </div>
        </nav>
        <div class="pointer-events-none absolute inset-x-0 top-0 h-6 bg-gradient-to-b from-[var(--card-solid)] to-transparent transition-opacity" :class="fade.top ? 'opacity-90' : 'opacity-0'" />
        <div class="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-[var(--card-solid)] to-transparent transition-opacity" :class="fade.bottom ? 'opacity-95' : 'opacity-0'" />
      </div>
      <div class="mx-1 mt-2 flex items-stretch gap-2">
        <button
          type="button"
          class="flex min-w-0 flex-1 items-center gap-2.5 rounded-2xl border px-2.5 py-2 text-left transition-colors hover:border-primary/50"
          :class="sound?.muted ? 'border-destructive/40 bg-destructive/10' : 'bg-background/50'"
          @click="quickOpen = true"
        >
          <span class="flex size-8 shrink-0 items-center justify-center rounded-xl" :class="sound?.muted ? 'bg-destructive/15 text-destructive' : 'bg-primary/15 text-primary'"><component :is="soundIcon" class="size-[18px]" /></span>
          <span class="min-w-0 flex-1">
            <span class="block truncate text-sm leading-tight font-bold">{{ soundLabel }}</span>
            <span class="block truncate text-xs text-muted-foreground">{{ robot && robots && robots.length > 1 ? robot.name : 'Sound, brightness' }}</span>
          </span>
          <SlidersHorizontal class="size-4 shrink-0 text-muted-foreground" />
        </button>
        <PopoverRoot>
          <PopoverTrigger class="flex w-11 shrink-0 items-center justify-center rounded-2xl border bg-background/50 text-muted-foreground transition-colors hover:border-primary/50 hover:text-foreground data-[state=open]:border-primary data-[state=open]:text-primary" aria-label="Theme: light or dark, and colour" title="Theme">
            <Palette class="size-5" />
          </PopoverTrigger>
          <PopoverPortal>
            <PopoverContent side="top" align="end" :side-offset="8" class="z-50 w-72 rounded-2xl border bg-popover p-4 text-popover-foreground shadow-xl data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95">
              <p class="mb-3 text-sm font-extrabold">Theme</p>
              <ThemePicker />
            </PopoverContent>
          </PopoverPortal>
        </PopoverRoot>
      </div>
    </aside>

    <!-- Top bar (phone) -->
    <header class="glass print:hidden sticky top-0 z-30 flex items-center justify-between border-b px-4 py-3 pt-[calc(0.75rem+env(safe-area-inset-top))] lg:hidden">
      <NuxtLink to="/" class="flex items-center gap-2">
        <span class="flex size-8 items-center justify-center rounded-xl bg-primary text-primary-foreground"><Bot class="size-5" /></span>
        <span class="font-extrabold">Pico-Bot</span>
      </NuxtLink>
      <div class="flex items-center gap-1">
        <button type="button" class="rounded-lg p-2 text-muted-foreground hover:bg-accent" aria-label="Search" @click="showSearch"><Search class="size-5" /></button>
        <button type="button" class="rounded-lg p-2 hover:bg-accent" :class="sound?.muted ? 'text-destructive' : 'text-muted-foreground'" :aria-label="`Sound and brightness of ${name} (${soundLabel})`" @click="quickOpen = true">
          <component :is="soundIcon" class="size-5" />
        </button>
        <NuxtLink to="/robots/add" class="ml-1 rounded-lg bg-primary p-2 text-primary-foreground" aria-label="Add a robot"><Plus class="size-5" /></NuxtLink>
      </div>
    </header>

    <main id="content" tabindex="-1" class="mx-auto max-w-7xl px-4 pt-6 pb-28 outline-none sm:px-6 lg:px-10 lg:pt-10 lg:pb-12">
      <!-- The server stopped answering: say so, rather than show old things as if they were current. -->
      <div v-if="!reachable" role="alert" class="print:hidden mb-6 flex flex-wrap items-center gap-3 rounded-2xl border border-destructive/40 bg-destructive/10 px-4 py-3">
        <WifiOff class="size-5 shrink-0 text-destructive" />
        <p class="min-w-0 flex-1 text-sm"><span class="font-bold">Can't reach the Pico-Bot server.</span> What you see may be out of date, and changes won't be saved. It reconnects by itself; check that this device is on your home network and that the server is running.</p>
      </div>
      <!-- A timer or alarm is going off: stop it from any page. -->
      <div v-if="ringing.length" role="alert" class="print:hidden mb-6 flex flex-wrap items-center gap-3 rounded-2xl border border-warn/40 bg-warn/15 px-4 py-3">
        <BellRing class="size-5 shrink-0 animate-bounce" />
        <p class="min-w-0 flex-1 text-sm font-semibold">{{ ringing.map((r) => r.name).join(' and ') }} {{ ringing.length > 1 ? 'are' : 'is' }} ringing. Tap its head, talk to it, or stop it here.</p>
        <Button size="sm" class="rounded-full" @click="stopRinging">Stop</Button>
      </div>
      <!-- A demo is on: say so on every page, and keep the owner's own things off a screen other people may be looking at. -->
      <div v-if="demoNow" class="print:hidden mb-6 flex flex-wrap items-center gap-3 rounded-2xl border border-primary/40 bg-primary/10 px-4 py-3">
        <Presentation class="size-5 shrink-0 text-primary" />
        <p class="min-w-0 flex-1 text-sm"><span class="font-bold">Demo mode is on.</span> {{ demoWhy }} Your calendar, reminders, lists and memories are kept private, on the robot and on this screen.</p>
        <Button v-if="!demoReveal" size="sm" variant="ghost" class="rounded-full" @click="reveal(true)"><Eye /> Show my things</Button>
        <Button v-else size="sm" variant="ghost" class="rounded-full" @click="reveal(false)"><EyeOff /> Hide them</Button>
        <NuxtLink v-if="route.path !== '/demo'" to="/demo" class="text-sm font-bold text-primary hover:underline">Demo page →</NuxtLink>
      </div>
      <div v-if="curtain" class="mx-auto mt-10 flex max-w-md flex-col items-center gap-4 rounded-3xl border bg-card p-8 text-center">
        <span class="flex size-14 items-center justify-center rounded-2xl bg-primary/15 text-primary"><EyeOff class="size-7" /></span>
        <h1 class="text-xl font-extrabold">Tucked away during the demo</h1>
        <p class="text-sm text-pretty text-muted-foreground">This page is about your own things. While a demo is on it stays covered, in case other people can see this screen.</p>
        <Button @click="reveal(true)"><Eye /> Show it anyway</Button>
      </div>
      <div v-else :class="demoNow && !demoReveal && 'demo-veil'"><slot /></div>
    </main>

    <AppSearch />
    <ConfirmDialog />

    <Dialog v-model:open="quickOpen">
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Sound and brightness</DialogTitle>
          <DialogDescription>Of {{ name }}. Changes are saved as you make them.</DialogDescription>
        </DialogHeader>
        <RobotSwitcher v-if="robots && robots.length > 1" wide lead="For" />
        <QuickControls :key="robotId ?? ''" compact />
        <DialogFooter>
          <Button variant="outline" as-child><NuxtLink to="/sound" @click="quickOpen = false">All sound and alert settings</NuxtLink></Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>

    <!-- Every page, for a phone -->
    <Dialog v-model:open="moreOpen">
      <DialogContent side="bottom" class="max-h-[88dvh] gap-5">
        <DialogHeader>
          <DialogTitle>Everything</DialogTitle>
          <DialogDescription class="sr-only">Every page of the portal, and the theme.</DialogDescription>
        </DialogHeader>
        <button type="button" class="flex h-11 items-center gap-2 rounded-xl border bg-background/50 px-3 text-muted-foreground" @click="(moreOpen = false), showSearch()">
          <Search class="size-4" /> Find a page or a setting…
        </button>
        <nav aria-label="All pages" class="space-y-4">
          <div v-for="group in navGroups" :key="group.label">
            <div v-if="group.key === 'robot'" class="mb-2"><RobotSwitcher wide /></div>
            <p v-else class="mb-1.5 text-[11px] font-bold tracking-widest text-muted-foreground uppercase">{{ group.label }}</p>
            <!-- `grid-flow-dense`: an open folder takes the next whole row, and the tile after it moves up beside the folder. -->
            <div class="grid grid-flow-dense grid-cols-2 gap-2">
              <template v-for="entry in entriesOf(group)" :key="entry.label">
                <template v-if="isFolder(entry)">
                  <button
                    type="button"
                    class="flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left text-sm font-bold"
                    :class="inFolder(entry) || openFolder === entry.key ? 'border-primary bg-primary/10 text-primary' : 'bg-background/40'"
                    :aria-expanded="openFolder === entry.key"
                    :aria-controls="`more-${entry.key}`"
                    @click="toggleFolder(entry)"
                  >
                    <component :is="entry.icon" class="size-5 shrink-0 text-primary" />
                    <span class="min-w-0 flex-1 leading-tight">{{ entry.label }}</span>
                    <MenuBadge :kind="folderBadge(entry)" :count="unseen" />
                    <ChevronDown class="size-4 shrink-0 opacity-60 transition-transform motion-reduce:transition-none" :class="openFolder === entry.key && 'rotate-180'" />
                  </button>
                  <div v-show="openFolder === entry.key" :id="`more-${entry.key}`" class="col-span-2 overflow-hidden rounded-xl border border-primary/40 bg-background/40">
                    <NuxtLink
                      v-for="item in entry.items"
                      :key="item.to"
                      :to="item.to"
                      class="flex min-h-11 items-center gap-3 border-t px-3 py-2 text-sm font-bold first:border-t-0"
                      :class="isActive(item.to) && 'bg-primary/10 text-primary'"
                      :aria-current="isActive(item.to) ? 'page' : undefined"
                    >
                      <component :is="item.icon" class="size-5 shrink-0 text-primary" />
                      <span class="min-w-0 flex-1">{{ item.label }}</span>
                      <MenuBadge :kind="badge(item.to)" :count="unseen" />
                    </NuxtLink>
                  </div>
                </template>
                <NuxtLink
                  v-else
                  :to="entry.to"
                  class="flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-sm font-bold"
                  :class="isActive(entry.to) ? 'border-primary bg-primary/10 text-primary' : 'bg-background/40'"
                  :aria-current="isActive(entry.to) ? 'page' : undefined"
                >
                  <component :is="entry.icon" class="size-5 shrink-0 text-primary" />
                  <span class="min-w-0 flex-1 leading-tight">{{ entry.label }}</span>
                  <MenuBadge :kind="badge(entry.to)" :count="unseen" />
                </NuxtLink>
              </template>
            </div>
          </div>
        </nav>
        <div class="rounded-2xl bg-muted/50 p-3">
          <p class="mb-2 text-[11px] font-bold tracking-widest text-muted-foreground uppercase">Theme</p>
          <ThemePicker />
        </div>
      </DialogContent>
    </Dialog>

    <!-- Tab bar (phone) -->
    <nav class="glass print:hidden fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t pb-[env(safe-area-inset-bottom)] lg:hidden" aria-label="Main pages">
      <NuxtLink
        v-for="item in tabBar"
        :key="item.to"
        :to="item.to"
        class="relative flex flex-col items-center gap-0.5 py-2 text-[11px] font-semibold"
        :class="isActive(item.to) ? 'text-primary' : 'text-muted-foreground'"
        :aria-current="isActive(item.to) ? 'page' : undefined"
      >
        <span v-if="isActive(item.to)" class="absolute top-0 h-0.5 w-8 rounded-full bg-primary" />
        <component :is="item.icon" class="size-5" />
        {{ item.short ?? item.label }}
      </NuxtLink>
      <button type="button" class="relative flex flex-col items-center gap-0.5 py-2 text-[11px] font-semibold" :class="moreActive || moreOpen ? 'text-primary' : 'text-muted-foreground'" aria-haspopup="dialog" @click="moreOpen = true">
        <span v-if="moreActive" class="absolute top-0 h-0.5 w-8 rounded-full bg-primary" />
        <span class="relative"><Ellipsis class="size-5" /><span v-if="setupNeedsYou" class="absolute -top-0.5 -right-1.5 size-2 rounded-full bg-destructive" /></span>
        <span class="max-w-full truncate px-1">{{ moreActive ? navItems.find((n) => isActive(n.to))?.short ?? navItems.find((n) => isActive(n.to))?.label.split(' ')[0] ?? 'More' : 'More' }}</span>
      </button>
    </nav>

    <AppToasts />
    <VirtualDock />
  </div>
</template>
