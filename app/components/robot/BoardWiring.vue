<script setup lang="ts">
import type { Board, HeaderPin, PinDef } from '~~/shared/boards'

/**
 * A picture of the board from the front, USB at the top, with a coloured tag on every header pin
 * that something is wired to. Same data as the wiring table, so the two always agree.
 */
const props = defineProps<{ board: Board; used: PinDef[]; pinOf: (key: string) => number }>()

const groups: { prefix: string; name: string; color: string }[] = [
  { prefix: 'lcd_', name: 'Screen', color: '#38bdf8' },
  { prefix: 'mx_', name: 'Matrix', color: '#f43f5e' },
  { prefix: 'np_', name: 'Matrix', color: '#f43f5e' },
  { prefix: 'mic_', name: 'Mic', color: '#a78bfa' },
  { prefix: 'amp_', name: 'Amp', color: '#f59e0b' },
  { prefix: 'servo_', name: 'Servo', color: '#34d399' },
  { prefix: 'touch_', name: 'Touch', color: '#f472b6' },
  { prefix: 'presence_', name: 'Sensor', color: '#a3e635' },
  { prefix: 'enc_', name: 'Knob', color: '#fb923c' },
  { prefix: 'btn_', name: 'Button', color: '#22d3ee' },
  { prefix: 'talk_', name: 'Talk', color: '#94a3b8' },
]
const groupOf = (key: string) => groups.find((g) => key.startsWith(g.prefix))!
const ownName: Record<string, string> = { servo_left: 'L arm', servo_right: 'R arm', btn_left: 'left', btn_center: 'center', btn_right: 'right' }

interface Tag { text: string; color: string; clash: boolean }
const tags = computed(() => {
  const byPin = new Map<number, Tag[]>()
  for (const p of props.used) {
    const n = props.pinOf(p.key)
    if (n < 0) continue
    // The talk button on the board's own BOOT pin needs no wire; it's shown under the picture instead.
    if (p.key === 'talk_button' && n === props.board.pins.talk_button) continue
    const g = groupOf(p.key)
    const what = ownName[p.key] ?? p.label.split(' ')[0]
    const list = byPin.get(n) ?? []
    list.push({ text: `${g.name} ${what}`, color: g.color, clash: false })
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
const y = (i: number) => TOP + i * ROW + ROW / 2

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

const sides = computed(() => [
  { side: 'left' as const, pins: header.value.left, offset: 0, padX: BOARD_X + 14 },
  { side: 'right' as const, pins: header.value.right, offset: Math.max(0, rightOffset.value), padX: BOARD_X + BOARD_W - 14 },
])
</script>

<template>
  <svg :viewBox="`0 0 ${W} ${H}`" class="w-full max-w-[640px]" role="img" :aria-label="`Wiring picture for the ${board.label}`">
    <defs>
      <linearGradient id="pcb" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#1d2433" />
        <stop offset="1" stop-color="#121722" />
      </linearGradient>
    </defs>
    <!-- USB-C plug -->
    <rect :x="W / 2 - 28" y="18" width="56" height="34" rx="8" fill="#c7cdd6" />
    <rect :x="W / 2 - 18" y="26" width="36" height="12" rx="6" fill="#8a93a0" />
    <text :x="W / 2" y="12" text-anchor="middle" class="fill-muted-foreground" font-size="10" font-weight="700">USB</text>
    <!-- board -->
    <rect :x="BOARD_X" y="44" :width="BOARD_W" :height="H - 52" rx="18" fill="url(#pcb)" stroke="#2c3546" stroke-width="2" />
    <text :x="W / 2" :y="TOP + rows * ROW / 2 - 8" text-anchor="middle" fill="#e5e7eb" font-size="13" font-weight="800">{{ board.short }}</text>
    <text :x="W / 2" :y="TOP + rows * ROW / 2 + 10" text-anchor="middle" fill="#9ca3af" font-size="9">front, USB up</text>
    <template v-for="s in sides" :key="s.side">
      <g v-for="(p, i) in s.pins" :key="`${s.side}-${i}`">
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
              v-if="j === 0"
              :x1="s.side === 'left' ? BOARD_X - 10 : BOARD_X + BOARD_W + 10" :y1="y(i + s.offset)" :x2="s.padX" :y2="y(i + s.offset)"
              :stroke="t.color" stroke-width="2.5" stroke-linecap="round"
            />
            <g :transform="`translate(${s.side === 'left' ? BOARD_X - 12 - (j + 1) * textW(t.text) - j * 4 : BOARD_X + BOARD_W + 12 + j * (textW(t.text) + 4)}, ${y(i + s.offset) - 9})`">
              <rect :width="textW(t.text)" height="18" rx="9" :fill="t.clash ? '#dc2626' : t.color" />
              <text :x="textW(t.text) / 2" y="12.5" text-anchor="middle" fill="#0b0f17" font-size="10.5" font-weight="700">{{ t.clash ? `⚠ ${t.text}` : t.text }}</text>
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
  </svg>
</template>
