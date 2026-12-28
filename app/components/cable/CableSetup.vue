<script setup lang="ts">
import { CircleCheck, FileUp, Usb } from '@lucide/vue'
import type { Board, FirmwareRequest } from '~~/shared/boards'
import { hasBigMemory, imageTrouble } from '~~/shared/espimage'

// "Put it on from here" on Build & flash: the board on the cable gets MicroPython and the robot's
// files, without Thonny.
const props = defineProps<{ request: FirmwareRequest; board?: Board; ready: boolean }>()
const cable = useCable()
const { state, trouble, canUse, done, job } = cable
const esp = computed(() => props.board?.family === 'esp32s3')
const { look } = useWiringLook()
const carry = computed(() => `#build=${encodeURIComponent(JSON.stringify({ ...props.request, wifiPassword: undefined, serverUrl: undefined, wiring: look.value }))}`)

const own = shallowRef<{ name: string; image: Uint8Array } | null>(null)
async function choose(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  const image = new Uint8Array(await file.arrayBuffer())
  const wrong = imageTrouble(image) ?? (hasBigMemory(image) ? null : 'That is the plain MicroPython, which can\'t use the board\'s extra memory. Take the one with SPIRAM_OCT in its name.')
  if (wrong) useToast().bad(wrong)
  else own.value = { name: file.name, image }
}

async function start() {
  // Asked for before the board is touched: a mistake in the form is better heard now. The browser's
  // list of devices has to come from the click itself, so the files are fetched beside it.
  const files = $fetch<{ name: string; content: string }[]>('/api/firmware', { method: 'POST', body: { ...props.request, format: 'files' } })
  files.catch(() => {})
  await cable.setUpBoard({
    family: props.board!.family,
    files: () => files,
    image: async () => own.value?.image ?? (await fetchMicropython()),
  })
}
const watching = computed(() => done.value === 'set-up' && state.value !== 'off')
</script>

<template>
  <Card class="hero-gradient gap-4 px-6">
    <h2 class="flex items-center gap-2 text-lg font-extrabold"><span class="flex size-7 items-center justify-center rounded-full bg-primary text-sm text-primary-foreground">5</span> Put it on the board</h2>
    <template v-if="!watching">
      <p class="text-sm text-pretty text-muted-foreground">Plug the board into this computer with a USB <b>data</b> cable and press the button. {{ esp ? 'MicroPython and all of the robot\'s files go on in one go, in two or three minutes.' : 'All of the robot\'s files go on in one go.' }} No Thonny needed.</p>
      <p v-if="!esp" class="text-sm text-pretty text-muted-foreground"><b class="text-foreground">MicroPython has to be on it already.</b> If it isn't: hold BOOTSEL while you plug the board in, and drag the .uf2 file from <a :href="board?.micropython" target="_blank" rel="noopener" class="font-semibold text-primary">micropython.org</a> onto the drive that appears.</p>
      <CableGate :trouble="trouble" :carry="carry" />
      <template v-if="canUse">
        <Button v-if="state !== 'working'" size="lg" class="h-12 rounded-xl text-base" :disabled="!ready" @click="start"><Usb /> Set up the board</Button>
        <p v-if="!job" class="text-xs text-pretty text-muted-foreground">Your browser shows a list. A new {{ esp ? 'FireBeetle or ESP32-S3 is called "USB JTAG/serial debug unit"' : 'Pico is called "Board in FS mode"' }}. Close Thonny first if it is open.</p>
      </template>
      <CableWork />
      <details v-if="canUse && esp && !job" class="text-xs text-muted-foreground">
        <summary class="cursor-pointer font-semibold">Use a MicroPython file of my own</summary>
        <p class="mt-2 text-pretty">This server fetches MicroPython by itself. If it has no internet, download the newest <code class="rounded bg-muted px-1">ESP32_GENERIC_S3-SPIRAM_OCT-….bin</code> from <a :href="board?.micropython" target="_blank" rel="noopener" class="font-semibold text-primary">micropython.org</a> and choose it here.</p>
        <label class="mt-2 inline-flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 font-semibold text-foreground focus-within:ring-2 focus-within:ring-ring"><FileUp class="size-4" /> {{ own?.name ?? 'Choose a .bin file' }}<input type="file" accept=".bin" class="sr-only" @change="choose"></label>
      </details>
    </template>
    <template v-else>
      <p class="flex items-center gap-2 font-bold"><CircleCheck class="size-5 text-good" /> Everything is on. {{ request.robotName }} is starting</p>
      <CableStory />
      <div class="flex flex-wrap gap-2">
        <Button as-child class="rounded-xl"><NuxtLink to="/cable">See everything it says</NuxtLink></Button>
        <Button variant="outline" class="rounded-xl" @click="cable.letGo(); done = null">Set up another board</Button>
      </div>
    </template>
  </Card>
</template>
