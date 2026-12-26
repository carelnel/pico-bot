<script setup lang="ts">
// A picture on the round screen: the very dots the robot sends to its own (shared/picture.ts).
import { fromScreen, PICTURE_SIDE } from '~~/shared/picture'
import { pictureDots } from '~/lib/pictures'

const props = defineProps<{ id?: string; dots?: Uint8Array | null; label?: string }>()
const canvas = useTemplateRef<HTMLCanvasElement>('canvas')
async function draw() {
  const bytes = props.dots ?? (props.id ? await pictureDots(props.id) : null)
  const ctx = canvas.value?.getContext('2d')
  if (!ctx) return
  if (bytes) ctx.putImageData(new ImageData(fromScreen(bytes), PICTURE_SIDE, PICTURE_SIDE), 0, 0)
  else ctx.clearRect(0, 0, PICTURE_SIDE, PICTURE_SIDE)
}
onMounted(draw)
watch(() => [props.id, props.dots], draw)
</script>

<template>
  <canvas ref="canvas" :width="PICTURE_SIDE" :height="PICTURE_SIDE" class="block size-full rounded-full" role="img" :aria-label="label ?? 'A picture'" />
</template>
