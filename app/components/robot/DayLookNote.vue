<script setup lang="ts">
import { allChestAnimations } from '~~/shared/chest'
import { expressions, faceTheme } from '~~/shared/face'
import { season as seasonOf } from '~~/shared/seasons'
import type { Worn } from '~/composables/useToday'

// A robot that looks different from what was chosen for it looks like a fault. So wherever its
// picture is, this says what the day changed, why, and stops all of it with one button.
const props = defineProps<{ robotId: string; worn: Worn }>()
const emit = defineEmits<{ stopped: [] }>()
const { save } = useSettings()
const { refresh } = useToday()

const parts = computed(() => {
  const { theme, expression, chest, season } = props.worn
  const drawing = chest && allChestAnimations(settingsOf(props.robotId)?.chest.custom ?? []).find((a) => a.key === chest)
  return [
    theme && `the ${faceTheme(theme).label} eyes`,
    expression && `the ${expressions.find((e) => e.key === expression)?.label ?? expression} face`,
    chest && `“${drawing ? drawing.label : chest}” on its chest`,
    season && `the ${seasonOf(season)?.label ?? season} look`,
  ].filter(Boolean).join(', ').replace(/, ([^,]*)$/, ' and $1')
})
const busy = ref(false)
async function stop() {
  busy.value = true
  const ok = await save('face', { followsDay: false }, true)
  busy.value = false
  if (!ok) return
  emit('stopped')
  useToast().good('Done. It goes back to the look you chose within a few seconds, and keeps it.')
  await refresh()
}
</script>

<template>
  <div class="flex w-full flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl bg-warn/15 px-4 py-3 text-sm" role="status">
    <span class="min-w-48 flex-1">Right now it wears {{ parts }} instead of what you chose, because {{ worn.why }}.</span>
    <Button size="sm" variant="outline" class="rounded-full" :disabled="busy" @click="stop">Always wear what I chose</Button>
  </div>
</template>
