<script setup lang="ts">
import { CircleAlert, CircleCheck, ExternalLink, RefreshCw, Server, TerminalSquare } from '@lucide/vue'

const version = useRuntimeConfig().public.version
const health = ref<{ ok: boolean; version: string; speech: boolean } | null>(null)
onMounted(async () => (health.value = await $fetch<typeof health.value>('/api/health').catch(() => null)))
const commands = [
  ['update', 'Install the newest release (keeps your robots and settings, backs them up first)'],
  ['pico-bot rollback', 'Go back to the version before the last update'],
  ['pico-bot status', 'Installed and newest version, and whether everything is running'],
  ['pico-bot logs', 'Follow what the portal and speech service are doing'],
  ['pico-bot sim', 'Start a pretend robot, to try pairing and commands without hardware'],
]
</script>

<template>
  <div>
    <PageHeader eyebrow="System" title="About this server" :subtitle="`Pico-Bot ${version}`" />
    <div class="grid gap-6 lg:grid-cols-2">
      <Card class="gap-4 px-6">
        <h2 class="flex items-center gap-2 text-lg font-extrabold"><Server class="size-5 text-primary" /> Services</h2>
        <div class="flex items-center gap-3 rounded-xl bg-background/40 px-4 py-3">
          <CircleCheck class="size-5 text-good" />
          <div><p class="font-bold">Portal and robot API</p><p class="text-xs text-muted-foreground">Version {{ health?.version ?? version }}</p></div>
        </div>
        <div class="flex items-center gap-3 rounded-xl bg-background/40 px-4 py-3">
          <component :is="health?.speech ? CircleCheck : CircleAlert" class="size-5" :class="health?.speech ? 'text-good' : 'text-warn'" />
          <div><p class="font-bold">Speech (Whisper + Piper)</p><p class="text-xs text-muted-foreground">{{ health === null ? 'checking…' : health.speech ? 'Running' : 'Not answering: see the Voice page' }}</p></div>
        </div>
        <p class="text-xs text-muted-foreground">Robots find this server on UDP port 41234 and talk to it over HTTP on the portal's port.</p>
      </Card>
      <Card class="gap-4 px-6">
        <h2 class="flex items-center gap-2 text-lg font-extrabold"><RefreshCw class="size-5 text-primary" /> Updating</h2>
        <p class="text-sm text-muted-foreground">On the server (your Proxmox container), as root:</p>
        <div class="space-y-2">
          <div v-for="[cmd, what] in commands" :key="cmd" class="rounded-xl bg-[#0d1117] px-4 py-2.5">
            <code class="flex items-center gap-2 font-mono text-sm text-[#7ee787]"><TerminalSquare class="size-4" />{{ cmd }}</code>
            <p class="mt-0.5 text-xs text-[#8b949e]">{{ what }}</p>
          </div>
        </div>
        <a href="https://github.com/carelnel/pico-bot/releases" target="_blank" rel="noopener" class="flex items-center gap-2 text-sm font-semibold text-primary"><ExternalLink class="size-4" /> Releases on GitHub</a>
      </Card>
    </div>
  </div>
</template>
