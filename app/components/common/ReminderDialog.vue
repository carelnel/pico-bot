<script setup lang="ts">
// Changing a reminder or an alarm: its words, day, time and how often it comes back. The day and
// time are those on the robots' clocks, whatever time zone this browser is in.
import { Trash2 } from '@lucide/vue'
import type { TodayReminder } from '~/composables/useToday'

const props = defineProps<{ reminder: TodayReminder | null; timeZone?: string }>()
const emit = defineEmits<{ close: []; changed: []; remove: [id: number] }>()

const text = ref('')
const day = ref('')
const time = ref('')
const repeat = ref('')
const saving = ref(false)
watch(() => props.reminder, (r) => {
  if (!r) return
  text.value = r.text
  const parts = (o: Intl.DateTimeFormatOptions, locale: string) => new Date(r.dueAt).toLocaleString(locale, { ...o, timeZone: props.timeZone })
  day.value = parts({ year: 'numeric', month: '2-digit', day: '2-digit' }, 'en-CA')
  time.value = parts({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }, 'en-GB')
  repeat.value = r.repeat
}, { immediate: true })

const today = computed(() => new Date().toLocaleDateString('en-CA', { timeZone: props.timeZone }))
const weekday = computed(() => (day.value ? new Date(`${day.value}T12:00:00`).toLocaleDateString([], { weekday: 'long' }) : 'week'))
async function save() {
  if (!props.reminder || saving.value) return
  saving.value = true
  const ok = await api(`/api/reminders/${props.reminder.id}`, { method: 'PATCH', body: { text: text.value, wall: `${day.value}T${time.value}`, repeat: repeat.value } })
  saving.value = false
  if (!ok) return
  emit('changed')
  emit('close')
}
</script>

<template>
  <Dialog :open="Boolean(reminder)" @update:open="(v: boolean) => !v && emit('close')">
    <DialogContent v-if="reminder">
      <DialogHeader>
        <DialogTitle>{{ reminder.kind === 'alarm' ? 'Change this alarm' : 'Change this reminder' }}</DialogTitle>
        <DialogDescription>Say when, and how often. The time is the one on your robot's clock.</DialogDescription>
      </DialogHeader>
      <form class="space-y-4" @submit.prevent="save">
        <Field :label="reminder.kind === 'alarm' ? 'Name' : 'What about'"><Input v-model="text" maxlength="200" :placeholder="reminder.kind === 'alarm' ? 'Optional' : 'Water the plants'" /></Field>
        <div class="grid grid-cols-2 gap-3">
          <Field label="Day"><Input v-model="day" type="date" :min="today" required /></Field>
          <Field label="Time"><Input v-model="time" type="time" required /></Field>
        </div>
        <Field label="Repeat">
          <Select v-model="repeat">
            <option value="">Just once</option>
            <option value="daily">Every day</option>
            <option value="weekdays">Weekdays, Monday to Friday</option>
            <option value="weekends">Weekends</option>
            <option value="weekly">Every {{ weekday }}</option>
          </Select>
        </Field>
        <DialogFooter>
          <Button type="button" variant="ghost" class="text-destructive sm:mr-auto" @click="emit('remove', reminder.id), emit('close')"><Trash2 /> Delete</Button>
          <Button type="button" variant="outline" @click="emit('close')">Cancel</Button>
          <Button type="submit" :disabled="saving || !day || !time || (reminder.kind === 'reminder' && !text.trim())">Save</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
</template>
