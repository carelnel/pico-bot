<script setup lang="ts">
// A new picture for the robot's face: choose a file, move and zoom it inside the circle, done. The
// circle shows the screen's own dots and colours, so it looks here as it will look there.
import { ImagePlus, LoaderCircle, Maximize, Minimize } from '@lucide/vue'
import type { PictureInfo } from '~~/shared/picture'
import { PICTURE_SIDE, toScreen } from '~~/shared/picture'

const emit = defineEmits<{ added: [picture: PictureInfo] }>()
const file = useTemplateRef<HTMLInputElement>('file')
const open = ref(false)
const image = shallowRef<HTMLImageElement | null>(null)
const name = ref('')
const background = ref('#ffffff')
/** 0: all of it inside the circle. 1: as big as it goes. */
const zoom = ref(0)
/** The middle of the circle, as a place in the picture (0 to 1 each way). */
const middle = reactive({ x: 0.5, y: 0.5 })
const dots = shallowRef<Uint8Array | null>(null)

const size = computed(() => ({ w: image.value?.naturalWidth || PICTURE_SIDE, h: image.value?.naturalHeight || PICTURE_SIDE }))
/** Its corners just touch the circle, and: it just covers all of the circle. */
const inside = computed(() => (PICTURE_SIDE * 0.94) / Math.hypot(size.value.w, size.value.h))
const covers = computed(() => PICTURE_SIDE / Math.min(size.value.w, size.value.h))
const biggest = computed(() => covers.value * 4)
const scale = computed(() => inside.value * (biggest.value / inside.value) ** zoom.value)
const zoomFor = (s: number) => Math.log(s / inside.value) / Math.log(biggest.value / inside.value)

function choose() {
  file.value?.click()
}
async function chosen(event: Event) {
  const input = event.target as HTMLInputElement
  const f = input.files?.[0]
  // Emptied, so the same file can be chosen again.
  input.value = ''
  if (!f) return
  const url = URL.createObjectURL(f)
  const img = new window.Image()
  img.src = url
  const ok = await img.decode().then(() => true).catch(() => false)
  URL.revokeObjectURL(url)
  if (!ok) return useToast().bad('That file is not a picture this browser can open. A PNG, JPEG or SVG works.')
  image.value = img
  name.value = f.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim().slice(0, 40)
  Object.assign(middle, { x: 0.5, y: 0.5 })
  const edge = edgeColor(img)
  background.value = edge ?? '#000000'
  // A logo sits on a plain colour, or on nothing: all of it goes inside the circle. A photo fills it.
  zoom.value = edge ? 0 : zoomFor(covers.value)
  open.value = true
}

function canvasOf(side: number) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = side
  return canvas.getContext('2d', { willReadFrequently: true })!
}
/** The one colour all along the picture's edge (white for a see-through one), or null for a photo. */
function edgeColor(img: HTMLImageElement): string | null {
  const side = 32
  const ctx = canvasOf(side)
  ctx.drawImage(img, 0, 0, side, side)
  const { data } = ctx.getImageData(0, 0, side, side)
  const edge: number[][] = []
  for (let i = 0; i < side; i++) for (const [x, y] of [[i, 0], [i, side - 1], [0, i], [side - 1, i]] as const) edge.push([...data.slice((y * side + x) * 4, (y * side + x) * 4 + 4)])
  if (edge.some((p) => p[3]! < 128)) return '#ffffff'
  const first = edge[0]!
  if (edge.some((p) => p.some((v, i) => Math.abs(v - first[i]!) > 16))) return null
  return `#${first.slice(0, 3).map((v) => v.toString(16).padStart(2, '0')).join('')}`
}

function draw() {
  const img = image.value
  if (!img) return
  const ctx = canvasOf(PICTURE_SIDE)
  ctx.fillStyle = background.value
  ctx.fillRect(0, 0, PICTURE_SIDE, PICTURE_SIDE)
  ctx.imageSmoothingQuality = 'high'
  const w = size.value.w * scale.value
  const h = size.value.h * scale.value
  ctx.drawImage(img, PICTURE_SIDE / 2 - middle.x * w, PICTURE_SIDE / 2 - middle.y * h, w, h)
  dots.value = toScreen(ctx.getImageData(0, 0, PICTURE_SIDE, PICTURE_SIDE).data)
}
watch([image, background, zoom, middle], draw)

// Dragging moves the picture under the circle; so do the arrow keys.
const held = ref<{ x: number; y: number } | null>(null)
function move(dx: number, dy: number) {
  const place = (v: number, d: number, length: number) => Math.min(1, Math.max(0, v - d / (length * scale.value)))
  middle.x = place(middle.x, dx, size.value.w)
  middle.y = place(middle.y, dy, size.value.h)
}
function down(e: PointerEvent) {
  ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  held.value = { x: e.clientX, y: e.clientY }
}
function drag(e: PointerEvent) {
  if (!held.value) return
  const ratio = PICTURE_SIDE / (e.currentTarget as HTMLElement).clientWidth
  move((e.clientX - held.value.x) * ratio, (e.clientY - held.value.y) * ratio)
  held.value = { x: e.clientX, y: e.clientY }
}
const arrows: Record<string, [number, number]> = { ArrowLeft: [-6, 0], ArrowRight: [6, 0], ArrowUp: [0, -6], ArrowDown: [0, 6] }
function key(e: KeyboardEvent) {
  const step = arrows[e.key]
  if (!step) return
  e.preventDefault()
  move(...step)
}

const saving = ref(false)
async function keep() {
  if (!dots.value) return
  saving.value = true
  const made = await api<PictureInfo>('/api/pictures', { method: 'POST', query: { name: name.value }, body: new Blob([dots.value as Uint8Array<ArrayBuffer>], { type: 'application/octet-stream' }) })
  saving.value = false
  if (!made) return
  open.value = false
  emit('added', made)
}
defineExpose({ choose })
</script>

<template>
  <span class="contents">
    <slot :choose="choose"><Button variant="secondary" size="sm" @click="choose"><ImagePlus /> Add a picture</Button></slot>
    <input ref="file" type="file" accept="image/*" class="hidden" aria-label="A picture from this device" @change="chosen" />
    <Dialog v-model:open="open">
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Fit the picture</DialogTitle>
          <DialogDescription>Drag it into place. The circle is its screen.</DialogDescription>
        </DialogHeader>
        <div
          class="mx-auto size-56 cursor-grab touch-none overflow-hidden rounded-full ring-4 ring-[#3a3a42]/60 outline-offset-4 focus-visible:outline-2 focus-visible:outline-primary active:cursor-grabbing"
          tabindex="0"
          role="application"
          aria-label="The picture in the circle. The arrow keys move it."
          @pointerdown.prevent="down"
          @pointermove="drag"
          @pointerup="held = null"
          @pointercancel="held = null"
          @keydown="key"
        >
          <PictureFace :dots="dots" label="The picture as its screen shows it" class="pointer-events-none" />
        </div>
        <Field label="Size">
          <div class="flex items-center gap-2">
            <Button type="button" variant="ghost" size="icon" aria-label="All of it in the circle" title="All of it in the circle" @click="(zoom = 0), Object.assign(middle, { x: 0.5, y: 0.5 })"><Minimize /></Button>
            <input v-model.number="zoom" type="range" min="0" max="1" step="0.005" class="w-full" aria-label="Size of the picture" />
            <Button type="button" variant="ghost" size="icon" aria-label="Fill the circle" title="Fill the circle" @click="zoom = zoomFor(covers)"><Maximize /></Button>
          </div>
        </Field>
        <Field label="Around it"><ColorField v-model="background" :swatches="['#ffffff', '#000000', '#0b0f18', '#1b1030', '#f4efe6']" /></Field>
        <Field label="Name" hint="Say &quot;show&quot; and this name to put it on its face."><Input v-model="name" maxlength="40" placeholder="Our logo" /></Field>
        <DialogFooter>
          <Button variant="ghost" @click="open = false">Cancel</Button>
          <Button :disabled="saving || !dots" @click="keep"><LoaderCircle v-if="saving" class="animate-spin" /> Keep it</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </span>
</template>
