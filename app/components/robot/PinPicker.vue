<script setup lang="ts">
import type { Board } from '~~/shared/boards'
import { boardPins, pinName } from '~~/shared/boards'

/** A pin of the board, by the name printed on it. Pins that are in use say what by; with `strict` they can't be picked. */
const props = defineProps<{ board: Board; used: Record<number, string>; strict?: boolean; /** What "no pin" is called; without it a pin has to be picked. */ none?: string; /** Pins that may be shared although they are in use. */ allow?: number[] }>()
const model = defineModel<number>({ required: true })
const pins = computed(() => {
  const list = boardPins(props.board)
  return model.value >= 0 && !list.includes(model.value) ? [...list, model.value] : list
})
const busy = (n: number) => Boolean(props.used[n]) && !props.allow?.includes(n)
const free = computed(() => pins.value.filter((n) => !busy(n)))
const taken = computed(() => pins.value.filter(busy))
</script>

<template>
  <Select :model-value="model" class="min-w-32" @update:model-value="model = Number($event)">
    <option v-if="none" :value="-1">{{ none }}</option>
    <optgroup label="Free">
      <option v-for="n in free" :key="n" :value="n">{{ pinName(board, n) }}</option>
    </optgroup>
    <optgroup v-if="taken.length" label="In use">
      <option v-for="n in taken" :key="n" :value="n" :disabled="strict && n !== model">{{ pinName(board, n) }}: {{ used[n] }}</option>
    </optgroup>
  </Select>
</template>
