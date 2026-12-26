<script setup lang="ts">
// One of the pictures that were added, none, or a new one.
import { Ban, Plus } from '@lucide/vue'
import type { PictureInfo } from '~~/shared/picture'
import { usePictures } from '~/lib/pictures'

const picked = defineModel<string>({ required: true })
defineProps<{ labelledBy?: string }>()
const { pictures, refresh } = usePictures()
async function added(p: PictureInfo) {
  await refresh()
  picked.value = p.id
}
</script>

<template>
  <div class="flex flex-wrap items-center gap-2" role="radiogroup" :aria-labelledby="labelledBy">
    <button type="button" role="radio" :aria-checked="!picked" class="flex size-14 items-center justify-center rounded-full border-2 text-muted-foreground" :class="!picked && 'border-primary text-primary'" title="None" aria-label="None" @click="picked = ''"><Ban class="size-5" /></button>
    <button v-for="p in pictures ?? []" :key="p.id" type="button" role="radio" :aria-checked="picked === p.id" class="size-14 overflow-hidden rounded-full border-2" :class="picked === p.id && 'border-primary ring-2 ring-primary/30'" :title="p.name" :aria-label="p.name" @click="picked = p.id"><PictureFace :id="p.id" :label="p.name" /></button>
    <PictureAdd v-slot="{ choose }" @added="added">
      <button type="button" class="flex size-14 items-center justify-center rounded-full border-2 border-dashed text-muted-foreground hover:border-primary hover:text-primary" title="Add a picture" aria-label="Add a picture" @click="choose"><Plus class="size-5" /></button>
    </PictureAdd>
  </div>
</template>
