<script setup lang="ts">
import type { Board, HeaderPin, PinDef } from '~~/shared/boards'
import { inkOn, needsEdge, wireName } from '~~/shared/wires'
import type { Turn } from '~~/shared/wires'

/**
 * A picture of the board from the front, with a coloured tag on every header pin that something is
 * wired to. Same data as the wiring table, so the two always agree. `turn` says where the USB plug
 * points, so the board can lie as it does on the desk. A click on a tag picks that wire's colour.
 */
const props = defineProps<{ board: Board; used: PinDef[]; pinOf: (key: string) => number; turn: Turn }>()

const { colorOf } = useWiringLook()

interface Tag { key: string; text: string; color: string; clash: boolean }
const tags = computed(() => {
  const byPin = new Map<number, Tag[]>()
  for (const p of props.used) {
    const n = props.pinOf(p.key)
    if (n < 0) continue
    // The talk button on the board's own BOOT pin needs no wire; it's shown under the picture instead.
    if (p.key === 'talk_button' && n === props.board.pins.talk_button) continue
    const list = byPin.get(n) ?? []
    list.push({ key: p.key, text: wireName(p.key), color: colorOf(p.key), clash: false })
    byPin.set(n, list)
  }
  for (const list of byPin.values()) if (list.length > 1) list.forEach((t) => (t.clash = true))
  return byPin
})

const ROW = 25
const TOP = 78
const BOARD_X = 226
const BOARD_W = 230
const W = BOARD_X * 2 + BOARD_W
const header = computed(() => props.board.header!)
const rightOffset = computed(() => header.value.left.length - header.value.right.length)
const rows = computed(() => Math.max(header.value.left.length, header.value.right.length))
const H = computed(() => TOP + rows.value * ROW + 18)
// USB at the bottom is the picture turned half round, with the words kept upright: the rows swap sides
// and count from the other end. USB at a side is one of those two, tipped a quarter to the left.
const flipped = computed(() => props.turn === 180 || props.turn === 90)
const tipped = computed(() => props.turn === 90 || props.turn === 270)
const y = (i: number) => {
  const down = TOP + i * ROW + ROW / 2
  return flipped.value ? H.value - down : down
}
const middle = computed(() => (y(0) + y(rows.value - 1)) / 2)
const share = computed(() => (tipped.value ? H.value / W : 1))
const upright = (cx: number, cy: number) => (tipped.value ? `rotate(90 ${cx} ${cy})` : undefined)
const usbSide = computed(() => ({ 0: 'up', 90: 'right', 180: 'down', 270: 'left' })[props.turn])

const textW = (s: string) => s.length * 6.4 + 16
const shared = computed(() => new Set(props.board.shared?.pins ?? []))

function powerColor(p: HeaderPin) {
  if (p.kind === 'ground') return '#64748b'
  if (p.kind === 'power') return /3V3/.test(p.label) ? '#fb923c' : '#ef4444'
  return '#3f3f46'
}
function powerHint(p: HeaderPin, i: number, pins: HeaderPin[]) {
  // One "GND" label per side is enough; the Pico has eight ground pins.
  if (p.kind === 'ground') return i === pins.findIndex((g) => g.kind === 'ground') ? 'GND: all parts' : ''
  if (p.kind !== 'power') return ''
  if (/3V3/.test(p.label)) return '3V3: screen, mic, touch'
  if (/^(VBUS|VCC|5V)$/.test(p.label)) return '5 V: matrix, amp, servos'
  return ''
}

// The wire whose colour is being picked.
const picking = shallowRef<{ key: string; at: Element } | null>(null)
const open = ref(false)
function pick(key: string, event: MouseEvent) {
  picking.value = { key, at: event.currentTarget as Element }
  open.value = true
}

const sides = computed(() => {
  const at = (edge: 'left' | 'right') => ({ side: edge, padX: edge === 'left' ? BOARD_X + 14 : BOARD_X + BOARD_W - 14 })
  return [
    { row: 'left', pins: header.value.left, offset: 0, ...at(flipped.value ? 'right' : 'left') },
    { row: 'right', pins: header.value.right, offset: Math.max(0, rightOffset.value), ...at(flipped.value ? 'left' : 'right') },
  ]
})
</script>

<template>
  <svg
    :viewBox="tipped ? `0 0 ${H} ${W}` : `0 0 ${W} ${H}`" :style="{ width: `${share * 100}%`, maxWidth: `${share * 640}px` }"
    role="img" :aria-label="`Wiring picture for the ${board.label}, USB ${usbSide}`"
  >
    <defs>
      <linearGradient id="pcb" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#1d2433" />
        <stop offset="1" stop-color="#121722" />
      </linearGradient>
    </defs>
    <g :transform="tipped ? `translate(0 ${W}) rotate(-90)` : undefined">
      <!-- USB-C plug -->
      <rect :x="W / 2 - 28" :y="flipped ? H - 52 : 18" width="56" height="34" rx="8" fill="#c7cdd6" />
      <rect :x="W / 2 - 18" :y="flipped ? H - 38 : 26" width="36" height="12" rx="6" fill="#8a93a0" />
      <text :x="W / 2" :y="flipped ? H - 5 : 12" text-anchor="middle" class="fill-muted-foreground" font-size="10" font-weight="700">USB</text>
      <!-- board -->
      <rect :x="BOARD_X" :y="flipped ? 8 : 44" :width="BOARD_W" :height="H - 52" rx="18" fill="url(#pcb)" stroke="#2c3546" stroke-width="2" />
      <g :transform="upright(W / 2, middle)">
        <text :x="W / 2" :y="middle - 8" text-anchor="middle" fill="#e5e7eb" font-size="13" font-weight="800">{{ board.short }}</text>
        <text :x="W / 2" :y="middle + 10" text-anchor="middle" fill="#9ca3af" font-size="9">front, USB {{ usbSide }}</text>
      </g>
      <template v-for="s in sides" :key="s.row">
        <g v-for="(p, i) in s.pins" :key="`${s.row}-${i}`">
          <!-- pad and silkscreen -->
          <circle
            :cx="s.padX" :cy="y(i + s.offset)" r="6.5"
            :fill="p.gpio !== undefined && tags.get(p.gpio) ? tags.get(p.gpio)![0]!.color : p.gpio === undefined ? powerColor(p) : '#d4a94e'"
            :stroke="p.gpio !== undefined && shared.has(p.gpio) ? '#e5e7eb' : '#0b0f17'"
            :stroke-dasharray="p.gpio !== undefined && shared.has(p.gpio) ? '2 2' : undefined"
            stroke-width="1.5"
          />
          <text
            :x="s.side === 'left' ? s.padX + 12 : s.padX - 12" :y="y(i + s.offset) + 3.5"
            :text-anchor="s.side === 'left' ? 'start' : 'end'" fill="#e5e7eb" font-size="10" font-family="ui-monospace, monospace" font-weight="600"
          >{{ p.label }}<tspan v-if="p.gpio !== undefined && board.silkscreen" fill="#8b95a5" dx="4">{{ p.gpio }}</tspan></text>
          <!-- what's wired here -->
          <template v-if="p.gpio !== undefined && tags.get(p.gpio)">
            <template v-for="(t, j) in tags.get(p.gpio)" :key="j">
              <line
                v-if="j === 0 && needsEdge(t.color)"
                :x1="s.side === 'left' ? BOARD_X - 10 : BOARD_X + BOARD_W + 10" :y1="y(i + s.offset)" :x2="s.padX" :y2="y(i + s.offset)"
                stroke="#9ca3af" stroke-width="4.5" stroke-linecap="round"
              />
              <line
                v-if="j === 0"
                :x1="s.side === 'left' ? BOARD_X - 10 : BOARD_X + BOARD_W + 10" :y1="y(i + s.offset)" :x2="s.padX" :y2="y(i + s.offset)"
                :stroke="t.color" stroke-width="2.5" stroke-linecap="round"
              />
              <g class="cursor-pointer" :transform="`translate(${s.side === 'left' ? BOARD_X - 12 - (j + 1) * textW(t.text) - j * 4 : BOARD_X + BOARD_W + 12 + j * (textW(t.text) + 4)}, ${y(i + s.offset) - 9})`" @click="pick(t.key, $event)">
                <rect :width="textW(t.text)" height="18" rx="9" :fill="t.clash ? '#dc2626' : t.color" class="stroke-foreground/35 hover:stroke-foreground" />
                <text :x="textW(t.text) / 2" y="12.5" text-anchor="middle" :fill="inkOn(t.clash ? '#dc2626' : t.color)" font-size="10.5" font-weight="700">{{ t.clash ? `⚠ ${t.text}` : t.text }}</text>
                <title>{{ t.text }}: pick the colour of this wire</title>
              </g>
            </template>
          </template>
          <text
            v-else-if="powerHint(p, i, s.pins)"
            :x="s.side === 'left' ? BOARD_X - 12 : BOARD_X + BOARD_W + 12" :y="y(i + s.offset) + 3.5"
            :text-anchor="s.side === 'left' ? 'end' : 'start'" :fill="powerColor(p)" font-size="10" font-weight="700"
          >{{ powerHint(p, i, s.pins) }}</text>
        </g>
      </template>
    </g>
  </svg>
  <WireColor v-if="picking" :key="picking.key" v-model:open="open" :wire="picking.key" :at="picking.at" />
</template>
