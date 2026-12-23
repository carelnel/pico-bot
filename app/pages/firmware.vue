<script setup lang="ts">
import { Camera, Check, Copy, Cpu, Download, FileCode, LoaderCircle, Ruler, ShoppingBasket, TriangleAlert, Wrench } from '@lucide/vue'
import { pinName, usedPins as partsPins } from '~~/shared/boards'
import type { Board, BoardKey, FirmwareRequest, PinDef } from '~~/shared/boards'

interface Meta { boards: Board[]; pinDefs: PinDef[]; files: string[]; version: string; serverUrl: string }
const meta = ref<Meta | null>(null)
const { settings } = useSettings()
const form = reactive<FirmwareRequest>({
  board: 'pico_w',
  robotName: 'Pico',
  wifiSsid: '',
  wifiPassword: '',
  serverUrl: '',
  matrix: 'max7219',
  audio: true,
  servos: false,
  touch: 'none',
  presence: false,
  knob: false,
  pins: {},
})
onMounted(async () => {
  meta.value = await $fetch<Meta>('/api/firmware/meta').catch(() => null)
  if (meta.value) form.serverUrl = meta.value.serverUrl
  const saved = localStorage.getItem('pico-bot-firmware')
  if (saved) Object.assign(form, JSON.parse(saved), { wifiPassword: '' })
})
watch(settings, (s) => s && form.robotName === 'Pico' && (form.robotName = s.ai.robotName), { immediate: true })
// Remember the choices (never the Wi-Fi password) for next time.
watch(form, () => localStorage.setItem('pico-bot-firmware', JSON.stringify({ ...form, wifiPassword: undefined })), { deep: true })

const board = computed(() => meta.value?.boards.find((b) => b.key === form.board))
watch(() => form.board, () => (form.pins = {}))
const pinOf = (key: string) => form.pins[key] ?? board.value?.pins[key] ?? -1
function setPin(key: string, value: string) {
  const n = Number(value)
  if (Number.isInteger(n)) form.pins = { ...form.pins, [key]: n }
}
const usedPins = computed(() => (meta.value ? partsPins(form) : []))
const pinLabel = (n: number, key?: string) => (board.value ? pinName(board.value, n, key) : String(n))
// Two fitted parts on one pin, and wires on pins the board also uses for something else (the FireBeetle's camera).
const clashes = computed(() => {
  const seen = new Map<number, string[]>()
  for (const p of usedPins.value) {
    const n = pinOf(p.key)
    if (n < 0) continue
    seen.set(n, [...(seen.get(n) ?? []), `${p.part} ${p.label}`])
  }
  return [...seen.entries()].filter(([, parts]) => parts.length > 1).map(([n, parts]) => ({ pin: pinLabel(n), parts }))
})
const onShared = computed(() => {
  const shared = board.value?.shared
  if (!shared) return []
  return usedPins.value.filter((p) => shared.pins.includes(pinOf(p.key)) && !(p.key === 'talk_button' && pinOf(p.key) === board.value?.pins.talk_button))
})
const ownButton = computed(() => usedPins.value.some((p) => p.key === 'talk_button') && board.value && (pinOf('talk_button') < 0 || pinOf('talk_button') === board.value.pins.talk_button))
const ready = computed(() => form.serverUrl.trim() && form.robotName.trim())

const busy = ref(false)
const files = ref<{ name: string; content: string }[]>([])
const openFile = ref('config.py')
async function body() {
  return { ...form, pins: Object.fromEntries(Object.keys(board.value?.pins ?? {}).map((k) => [k, pinOf(k)])) }
}
async function download() {
  busy.value = true
  try {
    const blob = await $fetch<Blob>('/api/firmware', { method: 'POST', body: await body(), responseType: 'blob' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `pico-bot-${form.robotName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.zip`
    a.click()
    useToast().good('Downloaded. Unzip it, then follow the steps below.')
  } catch (error) {
    useToast().bad(errorText(error))
  }
  busy.value = false
}
async function showFiles() {
  files.value = (await api<typeof files.value>('/api/firmware', { method: 'POST', body: { ...(await body()), format: 'files' } })) ?? []
}
const copied = ref('')
async function copy(text: string, what: string) {
  await navigator.clipboard.writeText(text)
  copied.value = what
  setTimeout(() => (copied.value = ''), 1500)
}
const shownFile = computed(() => files.value.find((f) => f.name === openFile.value))

// The flashing guide follows the board picked above, but can be switched to read another.
const guide = ref<BoardKey>('pico_w')
watch(() => form.board, (b) => (guide.value = b === 'pico2_w' ? 'pico_w' : b), { immediate: true })
const guideBoard = computed(() => meta.value?.boards.find((b) => b.key === guide.value))
const guideOptions = [
  { value: 'pico_w' as BoardKey, label: 'Pico W / Pico 2 W' },
  { value: 'firebeetle2_s3' as BoardKey, label: 'FireBeetle 2 ESP32-S3' },
  { value: 'esp32s3' as BoardKey, label: 'Other ESP32-S3' },
]
</script>

<template>
  <div>
    <PageHeader eyebrow="Build & flash" title="Get your robot's brain onto the board" subtitle="Pick your board, type your Wi-Fi, download. Everything the robot needs is in one zip: no libraries to hunt down." />

    <div v-if="meta" class="grid gap-6 xl:grid-cols-[1fr_minmax(0,420px)]">
      <div class="min-w-0 space-y-6">
        <!-- 1. Board -->
        <Card class="gap-5 px-6">
          <h2 class="flex items-center gap-2 text-lg font-extrabold"><span class="flex size-7 items-center justify-center rounded-full bg-primary text-sm text-primary-foreground">1</span> Your board</h2>
          <div class="grid gap-3 sm:grid-cols-2">
            <button
              v-for="b in meta.boards"
              :key="b.key"
              type="button"
              class="rounded-2xl border p-4 text-left transition-all hover:-translate-y-0.5"
              :class="form.board === b.key ? 'border-primary bg-primary/10 ring-2 ring-primary/25' : 'bg-background/40 hover:border-primary/50'"
              @click="form.board = b.key"
            >
              <div class="mb-2 flex items-center justify-between">
                <Cpu class="size-6 text-primary" />
                <span v-if="b.key === 'firebeetle2_s3'" class="rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-bold tracking-wide text-primary uppercase">Recommended</span>
              </div>
              <p class="font-extrabold">{{ b.label }}</p>
              <p class="text-xs text-muted-foreground">{{ b.chip }}</p>
            </button>
          </div>
          <div class="flex gap-3 rounded-2xl bg-warn/15 px-4 py-3 text-sm">
            <TriangleAlert class="size-5 shrink-0 text-warn-text" />
            <p><b>A plain Raspberry Pi Pico (without the "W") has no Wi-Fi</b>, so it can't reach this server. You need a Pico W, Pico 2 W or an ESP32-S3. (The board says "Pico W" on it, and has a small metal can for the radio.)</p>
          </div>
          <ul v-if="board" class="space-y-1.5 text-sm text-muted-foreground">
            <li v-for="n in board.notes" :key="n" class="flex gap-2"><Check class="mt-0.5 size-4 shrink-0 text-good" />{{ n }}</li>
          </ul>
        </Card>

        <!-- 2. Network -->
        <Card class="gap-5 px-6">
          <h2 class="flex items-center gap-2 text-lg font-extrabold"><span class="flex size-7 items-center justify-center rounded-full bg-primary text-sm text-primary-foreground">2</span> Name and Wi-Fi</h2>
          <div class="grid gap-5 sm:grid-cols-2">
            <Field label="Robot's name"><Input v-model="form.robotName" maxlength="40" /></Field>
            <Field label="Server address" hint="Where the robot finds this portal. Must be reachable from your Wi-Fi.">
              <Input v-model="form.serverUrl" placeholder="http://192.168.1.20:8095" />
            </Field>
            <Field label="Wi-Fi name (SSID)" hint="2.4 GHz only: these boards can't use 5 GHz Wi-Fi. Or leave it empty: the robot then opens a hotspot called Pico-Bot-Setup and you give it the Wi-Fi from your phone."><Input v-model="form.wifiSsid" autocomplete="off" /></Field>
            <Field label="Wi-Fi password" hint="Goes into config.py on the robot. Not saved on this server.">
              <SecretInput v-model="form.wifiPassword" />
            </Field>
          </div>
        </Card>

        <!-- 3. Parts -->
        <Card class="gap-5 px-6">
          <h2 class="flex items-center gap-2 text-lg font-extrabold"><span class="flex size-7 items-center justify-center rounded-full bg-primary text-sm text-primary-foreground">3</span> What's fitted</h2>
          <Field label="Chest matrix">
            <Segmented v-model="form.matrix" :options="[{ value: 'max7219', label: 'MAX7219 (red module)' }, { value: 'ws2812', label: 'WS2812 (colour)' }, { value: 'none', label: 'None yet' }]" />
          </Field>
          <Field label="Microphone and speaker" hint="INMP441 microphone and MAX98357A amplifier, for talking." inline><Switch v-model="form.audio" /></Field>
          <Field label="Servos" hint="Two flapping arms (SG90 / MG90S). The head doesn't move." inline><Switch v-model="form.servos" /></Field>
          <Field label="Touch on the head">
            <Segmented v-model="form.touch" :options="[{ value: 'none', label: 'None' }, { value: 'pad', label: 'TTP223 touch pad' }, { value: 'cst816s', label: 'Touch screen (CST816S)' }]" />
          </Field>
          <Field label="Presence sensor" hint="Ai-Thinker RD-04 radar (or any sensor with an OUT pin that goes high): it dozes off when nobody is there and wakes when you walk in. VIN to 3V3, GND to GND, OUT to the pin below." inline><Switch v-model="form.presence" /></Field>
          <Field label="Volume knob" hint="KY-040 rotary encoder: turn for volume, push to mute, hold to talk. Its + goes to 3V3 (not 5 V), GND to GND." inline><Switch v-model="form.knob" /></Field>
          <p v-if="form.presence || form.knob" class="text-xs text-muted-foreground">Already have a robot running? You don't need this download: update it over Wi-Fi, then set these pins on its own page under <i>Wi-Fi &amp; update</i>.</p>
        </Card>

        <!-- 4. Wiring -->
        <Card class="gap-4 px-6">
          <h2 class="flex items-center gap-2 text-lg font-extrabold"><span class="flex size-7 items-center justify-center rounded-full bg-primary text-sm text-primary-foreground">4</span> Wiring</h2>
          <p class="text-sm text-muted-foreground">Connect each part's pin to the board pin shown. Change a number if you wired it differently; it goes into config.py.</p>
          <div v-if="board?.header" class="flex justify-center rounded-2xl border bg-background/40 px-2 py-4">
            <BoardWiring :board="board" :used="usedPins" :pin-of="pinOf" />
          </div>
          <p v-if="ownButton" class="text-xs text-muted-foreground"><b class="text-foreground">Talk button:</b> the board's own {{ board?.buttonName }} does it, so there's nothing to wire. Want a bigger button? Wire it from any free pin to GND and type that pin below.</p>
          <div v-for="c in clashes" :key="c.pin" class="flex gap-3 rounded-2xl bg-destructive/15 px-4 py-3 text-sm">
            <TriangleAlert class="size-5 shrink-0 text-destructive" />
            <p><b>{{ c.pin }} is used twice:</b> {{ c.parts.join(' and ') }}. Give one of them another pin.</p>
          </div>
          <div v-if="onShared.length && board?.shared" class="flex gap-3 rounded-2xl bg-warn/15 px-4 py-3 text-sm">
            <Camera class="size-5 shrink-0 text-warn-text" />
            <p><b>{{ onShared.length }} of these wires use pins shared with {{ board.shared.what }}</b> (dashed rings in the picture). {{ board.shared.advice }}</p>
          </div>
          <div class="overflow-x-auto rounded-xl border">
            <table class="w-full text-sm">
              <thead class="bg-muted/60 text-left text-xs text-muted-foreground uppercase">
                <tr><th class="px-3 py-2">Part</th><th class="px-3 py-2">Its pin</th><th class="px-3 py-2">Board pin</th><th class="px-3 py-2"><span class="sr-only">Note</span></th></tr>
              </thead>
              <tbody>
                <tr v-for="p in usedPins" :key="p.key" class="border-t">
                  <td class="px-3 py-2 font-semibold">{{ p.part }}</td>
                  <td class="px-3 py-2">{{ p.label }}</td>
                  <td class="px-3 py-2 font-mono font-bold whitespace-nowrap text-primary">{{ pinLabel(pinOf(p.key), p.key) }}</td>
                  <td class="px-3 py-2">
                    <input :value="pinOf(p.key)" type="number" min="-1" max="48" class="w-16 rounded-md border bg-transparent px-2 py-1 text-right font-mono text-xs" :aria-label="`${p.part} ${p.label} pin`" @change="setPin(p.key, ($event.target as HTMLInputElement).value)" />
                    <span v-if="p.note && board?.family === 'rp2'" class="ml-2 text-[11px] text-muted-foreground">{{ p.note }}</span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <div class="grid gap-2 text-xs text-muted-foreground sm:grid-cols-2">
            <p><b class="text-foreground">Power:</b> screen, microphone and touch on <b>3V3</b>. MAX7219 / WS2812, amplifier and servos on <b>5V</b> ({{ board?.power5v }}).</p>
            <p><b class="text-foreground">Ground:</b> every part's GND to the board's GND. INMP441: L/R pin to GND. Servos: add a 470–1000 µF capacitor across 5V and GND.</p>
          </div>
        </Card>
      </div>

      <!-- Download -->
      <div class="space-y-6 xl:sticky xl:top-16 xl:self-start">
        <Card class="hero-gradient gap-4 px-6">
          <h2 class="flex items-center gap-2 text-lg font-extrabold"><span class="flex size-7 items-center justify-center rounded-full bg-primary text-sm text-primary-foreground">5</span> Download</h2>
          <p class="text-sm text-muted-foreground">Firmware {{ meta.version }} for {{ board?.short }}: {{ meta.files.length }} files, about 60 KB. Works with MicroPython 1.22 or newer.</p>
          <Button size="lg" class="h-12 rounded-xl text-base" :disabled="!ready || busy" @click="download">
            <LoaderCircle v-if="busy" class="animate-spin" /><Download v-else /> Download {{ form.robotName }}'s firmware
          </Button>
          <p v-if="!ready" class="text-xs text-muted-foreground">Fill in the Wi-Fi name and server address first.</p>
          <Button variant="outline" class="rounded-xl" :disabled="!ready" @click="showFiles"><FileCode /> Show the files instead</Button>
        </Card>
        <Card v-if="files.length" class="gap-3 px-4 py-4">
          <div class="flex flex-wrap gap-1">
            <button v-for="f in files" :key="f.name" type="button" class="rounded-lg px-2 py-1 font-mono text-xs font-semibold" :class="openFile === f.name ? 'bg-primary text-primary-foreground' : 'bg-muted hover:bg-accent'" @click="openFile = f.name">{{ f.name }}</button>
          </div>
          <div v-if="shownFile" class="relative">
            <button type="button" class="absolute top-2 right-2 rounded-md bg-background/80 p-1.5 hover:bg-background" :aria-label="`Copy ${shownFile.name}`" @click="copy(shownFile.content, shownFile.name)">
              <Check v-if="copied === shownFile.name" class="size-4 text-good" /><Copy v-else class="size-4" />
            </button>
            <pre class="max-h-[28rem] overflow-auto rounded-xl bg-[#0d1117] p-4 font-mono text-[11px] leading-relaxed text-[#c9d1d9]">{{ shownFile.content }}</pre>
          </div>
          <p class="text-xs text-muted-foreground">In Thonny: File → New, paste, then File → Save as → "Raspberry Pi Pico / MicroPython device", with exactly this file name.</p>
        </Card>
      </div>
    </div>

    <!-- Setup guide -->
    <Card class="mt-8 gap-6 px-6">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="flex items-center gap-3">
          <span class="flex size-10 items-center justify-center rounded-2xl bg-primary/15 text-primary"><Wrench class="size-5" /></span>
          <div>
            <h2 class="text-lg font-extrabold">Step by step: setting up the board</h2>
            <p class="text-sm text-muted-foreground">With Thonny, the free Python editor for microcontrollers.</p>
          </div>
        </div>
        <Segmented v-model="guide" :options="guideOptions" />
      </div>

      <ol class="space-y-5">
        <li class="flex gap-4">
          <span class="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary font-bold text-primary-foreground">1</span>
          <div class="space-y-1 text-sm">
            <p class="font-bold">Install Thonny</p>
            <p class="text-muted-foreground">Download it from <a href="https://thonny.org" target="_blank" rel="noopener" class="font-semibold text-primary">thonny.org</a> (Windows, Mac or Linux) and open it.</p>
          </div>
        </li>
        <li class="flex gap-4">
          <span class="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary font-bold text-primary-foreground">2</span>
          <div v-if="guideBoard?.family === 'rp2'" class="space-y-1 text-sm">
            <p class="font-bold">Put MicroPython on the Pico</p>
            <p class="text-muted-foreground">Hold the white <b>BOOTSEL</b> button while you plug the Pico into your computer, then let go. It shows up as a USB drive called RPI-RP2 (or RP2350).</p>
            <p class="text-muted-foreground">In Thonny: <b>Tools → Options → Interpreter</b>, choose <i>MicroPython (Raspberry Pi Pico)</i>, then click <b>Install or update MicroPython</b>. Pick the variant <i>Raspberry Pi • Pico W / Pico WH</i> (or <i>Pico 2 W</i>) and press Install.</p>
            <p class="text-muted-foreground">Prefer doing it by hand? Download the .uf2 file from <a :href="board?.micropython ?? 'https://micropython.org/download/RPI_PICO_W/'" target="_blank" rel="noopener" class="font-semibold text-primary">micropython.org</a> and drag it onto the RPI-RP2 drive.</p>
          </div>
          <div v-else-if="guide === 'firebeetle2_s3'" class="space-y-2 text-sm">
            <p class="font-bold">Put MicroPython on the FireBeetle 2</p>
            <p class="text-muted-foreground">Plug the board into your computer with a USB-C <b>data</b> cable (some cables only charge). The FireBeetle has one USB-C port for power, flashing and Thonny.</p>
            <p class="text-muted-foreground"><b>Put it in download mode:</b> hold the <b>BOOT</b> button, tap <b>RST</b>, then let go of BOOT. (A brand-new board, or one running Arduino code, may need this; once MicroPython is on it, Thonny finds it by itself.)</p>
            <p class="text-muted-foreground"><b>Download MicroPython first.</b> On <a href="https://micropython.org/download/ESP32_GENERIC_S3/" target="_blank" rel="noopener" class="font-semibold text-primary">micropython.org/download/ESP32_GENERIC_S3</a>, under <i>Support for Octal-SPIRAM</i>, download the newest <code class="rounded bg-muted px-1">ESP32_GENERIC_S3-SPIRAM_OCT-….bin</code>. Thonny's own list has no Octal-SPIRAM build, and the plain one only sees 512 KB of the board's 8 MB PSRAM.</p>
            <p class="text-muted-foreground">In Thonny: <b>Tools → Options → Interpreter</b>, choose <i>MicroPython (ESP32)</i>, then click <b>Install or update MicroPython (esptool)</b>. Pick the board's port, then open the <b>≡</b> menu next to the Install button and choose <b>Select local MicroPython image…</b>. Pick the SPIRAM_OCT .bin you downloaded; when Thonny asks for the family, choose <i>ESP32-S3</i>. Press <b>Install</b>.</p>
            <p class="text-muted-foreground"><b>When it says Done, press RST.</b> The board comes back as a new port (another COM number on Windows); choose that one in Thonny.</p>
            <details class="rounded-xl bg-muted/50 px-3 py-2 text-muted-foreground">
              <summary class="cursor-pointer font-semibold text-foreground">Rather use the command line?</summary>
              <p class="mt-2">Download the <b>SPIRAM_OCT</b> .bin from <a :href="guideBoard?.micropython" target="_blank" rel="noopener" class="font-semibold text-primary">micropython.org</a>, put the board in download mode as above, then:</p>
              <pre class="mt-2 overflow-x-auto rounded-lg bg-[#0d1117] p-3 font-mono text-[11px] text-[#c9d1d9]">pip install esptool
esptool --chip esp32s3 erase_flash
esptool --chip esp32s3 --baud 460800 write_flash 0 ESP32_GENERIC_S3-SPIRAM_OCT-*.bin</pre>
              <p class="mt-2">Press RST afterwards. Check it worked: in Thonny's Shell, <code class="rounded bg-muted px-1">import gc; print(gc.mem_free())</code> should say about 8 000 000. Around 300 000 means the plain build went on; flash the SPIRAM_OCT one.</p>
            </details>
          </div>
          <div v-else class="space-y-1 text-sm">
            <p class="font-bold">Put MicroPython on the ESP32-S3</p>
            <p class="text-muted-foreground">Plug the board in with the USB port marked <b>COM</b> (or UART). If your computer doesn't see it, hold <b>BOOT</b>, tap <b>RST</b>, and let go of BOOT.</p>
            <p class="text-muted-foreground"><b>Download MicroPython first.</b> On <a href="https://micropython.org/download/ESP32_GENERIC_S3/" target="_blank" rel="noopener" class="font-semibold text-primary">micropython.org/download/ESP32_GENERIC_S3</a>, under <i>Support for Octal-SPIRAM</i>, download the newest <code class="rounded bg-muted px-1">ESP32_GENERIC_S3-SPIRAM_OCT-….bin</code>: it's the build that uses the N16R8's 8 MB of PSRAM, and Thonny's own list doesn't have it.</p>
            <p class="text-muted-foreground">In Thonny: <b>Tools → Options → Interpreter</b>, choose <i>MicroPython (ESP32)</i>, then click <b>Install or update MicroPython (esptool)</b>. Choose your port, then open the <b>≡</b> menu next to Install and choose <b>Select local MicroPython image…</b>. Pick the .bin; when asked for the family, choose <i>ESP32-S3</i>. Press Install, then RST.</p>
            <p class="text-muted-foreground">Or flash it from the command line: <code class="rounded bg-muted px-1">esptool --chip esp32s3 write_flash 0 ESP32_GENERIC_S3-SPIRAM_OCT-….bin</code>, then press RST.</p>
          </div>
        </li>
        <li class="flex gap-4">
          <span class="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary font-bold text-primary-foreground">3</span>
          <div class="space-y-1 text-sm">
            <p class="font-bold">Check that it talks</p>
            <p class="text-muted-foreground">In Thonny's bottom-right corner pick the board's port. The Shell at the bottom shows <code class="rounded bg-muted px-1">&gt;&gt;&gt;</code>. Type <code class="rounded bg-muted px-1">print('hello')</code> and press Enter: it answers hello.</p>
          </div>
        </li>
        <li class="flex gap-4">
          <span class="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary font-bold text-primary-foreground">4</span>
          <div class="space-y-1 text-sm">
            <p class="font-bold">Copy the robot's files</p>
            <p class="text-muted-foreground">Unzip the download. In Thonny, open <b>View → Files</b>. In the top half (This computer) go to the unzipped folder, select every .py file, right-click and choose <b>Upload to /</b>.</p>
            <p class="text-muted-foreground"><b>Already have a robot running?</b> Copy the files over like this once more to get to this version. From then on it updates itself: open the robot's page, <i>Wi-Fi & update</i>, and press <i>Update over Wi-Fi</i>.</p>
            <p class="text-muted-foreground"><b>Libraries:</b> nothing else to install. The screen driver (gc9a01.py) and the MAX7219 driver (in chest.py) are in the zip; framebuf, neopixel, I2S (sound), PWM (servos) and asyncio are built into MicroPython.</p>
          </div>
        </li>
        <li class="flex gap-4">
          <span class="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary font-bold text-primary-foreground">5</span>
          <div class="space-y-1 text-sm">
            <p class="font-bold">Start it and pair it</p>
            <p class="text-muted-foreground">Press Thonny's <b>Stop/Restart</b> button (or unplug and plug in). The face shows sleepy eyes and the chest the Wi-Fi animation while it connects; then a 4-digit code appears. Type it in on <NuxtLink to="/robots/add" class="font-semibold text-primary">Add a robot</NuxtLink>.</p>
            <p class="text-muted-foreground"><b>A QR code and “Pico-Bot-Setup” on its face?</b> It couldn't find a Wi-Fi it knows. Join the Wi-Fi network called <b>Pico-Bot-Setup</b> with your phone (scan the code, or pick it in your phone's Wi-Fi list), and a page opens where you choose the network and type its password. It remembers every network you give it, so it works at home and at the office.</p>
            <p class="text-muted-foreground">To stop the robot (to change files), press Thonny's red Stop button. From then on it starts by itself whenever it gets power, even without a computer.</p>
            <p class="text-muted-foreground"><b>Nothing happens while Thonny is connected?</b> Thonny stops <code class="rounded bg-muted px-1">main.py</code> when it connects to the board. Type <code class="rounded bg-muted px-1">import main</code> in Thonny's Shell and press Enter to start the robot there; its log then shows in the Shell.</p>
            <p class="text-muted-foreground"><b>Keeps restarting?</b> Press and hold <b>BOOT</b> during the first 3 seconds after it starts (not while pressing RST) and it stays put so Thonny can connect. After 3 crashes in a row it stops trying by itself. Either way, <code class="rounded bg-muted px-1">error.log</code> on the board says what went wrong.</p>
          </div>
        </li>
      </ol>

      <div class="grid gap-4 border-t pt-6 md:grid-cols-2">
        <div class="space-y-2 text-sm">
          <p class="flex items-center gap-2 font-bold"><ShoppingBasket class="size-4 text-primary" /> Parts list</p>
          <ul class="list-disc space-y-1 pl-5 text-muted-foreground">
            <li>{{ guideBoard?.family === 'rp2' ? 'Raspberry Pi Pico W or Pico 2 W' : guideBoard?.buyName }}</li>
            <li>GC9A01 1.28" round 240x240 screen (SPI)</li>
            <li>8x8 LED matrix: MAX7219 module, or a WS2812 8x8 panel for colours</li>
            <li>INMP441 I2S microphone + MAX98357A I2S amplifier + small 4–8 Ω speaker (28–40 mm)</li>
            <li>Optional: 2× SG90 or MG90S servos for the arms, a TTP223 touch pad, a push button</li>
            <li>5 V 2 A USB power supply (servos and LEDs need more than a laptop port gives)</li>
          </ul>
        </div>
        <div class="space-y-2 text-sm">
          <p class="flex items-center gap-2 font-bold"><Ruler class="size-4 text-primary" /> If something's off</p>
          <ul class="list-disc space-y-1 pl-5 text-muted-foreground">
            <li><b>Screen stays dark:</b> check BL and RST; try a lower <code>LCD_BAUD</code> (20_000_000) in config.py.</li>
            <li><b>Red and blue swapped:</b> set <code>LCD_MADCTL = 0x00</code> in config.py.</li>
            <li><b>"WI-FI ?" on the face:</b> wrong Wi-Fi name or password, or a 5 GHz-only network.</li>
            <li><b>"NO SRV":</b> the server address isn't reachable; the robot also searches the network for it by itself.</li>
            <li><b>MemoryError on a Pico W:</b> precompile with <code>mpy-cross</code>, or use a Pico 2 W.</li>
            <li><b>Too quiet / too loud microphone:</b> change <code>MIC_SHIFT</code> (13 louder, 15 quieter).</li>
          </ul>
        </div>
      </div>
    </Card>
  </div>
</template>
