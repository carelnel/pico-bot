<script setup lang="ts">
// Changing something in the robot's own calendar, right where it is listed: its name, day and time.
import type { TodayEvent } from '~/composables/useToday'

const props = defineProps<{ event: TodayEvent; zone?: string }>()
const emit = defineEmits<{ save: [change: { title: string; date: string; time: string }]; close: [] }>()

const start = new Date(props.event.start)
const title = ref(props.event.title)
const date = ref(start.toLocaleDateString('en-CA', { timeZone: props.zone }))
const time = ref(props.event.allDay ? '' : start.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: props.zone }))
</script>

<template>
  <form class="space-y-3" @submit.prevent="emit('save', { title, date, time })" @keydown.esc="emit('close')">
    <Field label="What"><Input v-model="title" maxlength="120" required /></Field>
    <div class="grid grid-cols-2 gap-3">
      <Field label="Day"><Input v-model="date" type="date" required /></Field>
      <Field label="Time"><Input v-model="time" type="time" /></Field>
    </div>
    <p class="text-xs text-muted-foreground">Without a time it takes the whole day.</p>
    <div class="flex gap-2">
      <Button type="submit" size="sm" :disabled="!title.trim() || !date">Save</Button>
      <Button type="button" variant="ghost" size="sm" @click="emit('close')">Cancel</Button>
    </div>
  </form>
</template>
