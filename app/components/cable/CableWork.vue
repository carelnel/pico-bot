<script setup lang="ts">
import { CircleAlert, LoaderCircle, Usb } from '@lucide/vue'
import { boardName } from '~~/shared/boards'

// While a board is being set up over the cable: how far it is, and what the person has to decide or do.
const cable = useCable()
const { job, question, choice, error } = cable
const names = { looking: 'Looking at what is on the board', micropython: 'Fetching MicroPython', flashing: 'Putting MicroPython on', checking: 'Waiting for MicroPython to start', copying: 'Copying the robot\'s files', starting: 'Starting the robot' }
const words = computed(() => {
  const j = job.value
  if (!j) return ''
  if (j.step === 'flashing' && j.detail === 'connecting') return 'Connecting to the chip'
  if (j.step === 'flashing' && j.detail === 'erasing') return 'Wiping the board (up to a minute)'
  return names[j.step]
})
const forget = ref(false)
const keepConfig = ref(false)
watch(question, () => (forget.value = keepConfig.value = false))
</script>

<template>
  <div v-if="job || error" class="space-y-3" aria-live="polite">
    <div v-if="choice" class="space-y-3 rounded-2xl border border-primary/40 bg-primary/10 p-4 text-sm">
      <template v-if="choice.byHand">
        <p class="font-bold">Put the board in download mode</p>
        <ol class="list-decimal space-y-1 pl-5">
          <li>Hold the <b>BOOT</b> button.</li>
          <li>Tap <b>RST</b> while you hold it.</li>
          <li>Let go of BOOT, press the button below and pick <b>USB JTAG/serial debug unit</b>.</li>
        </ol>
      </template>
      <template v-else>
        <p class="font-bold">The board restarted. Pick it once more</p>
        <p class="text-pretty text-muted-foreground">{{ choice.which === 'board' ? 'With MicroPython on it, your computer sees it as another device, so the browser asks again. Give it a few seconds, then pick the new one: it says Espressif, ESP32-S3 or Board in FS mode.' : 'Waiting to be flashed, your computer sees it as another device. Pick USB JTAG/serial debug unit.' }}</p>
        <p v-if="choice.which === 'board'" class="text-pretty text-muted-foreground">The list stays empty, or shows only USB JTAG/serial debug unit? Press <b>RST</b> on the board once.</p>
      </template>
      <div class="flex flex-wrap gap-2">
        <Button class="rounded-xl" @click="cable.choosePort()"><Usb /> Pick the board</Button>
        <Button variant="ghost" class="rounded-xl" @click="cable.letGo()">Stop here</Button>
      </div>
    </div>

    <div v-else-if="question" class="space-y-3 rounded-2xl border border-primary/40 bg-primary/10 p-4 text-sm">
      <template v-if="question.about === 'wipe'">
        <p class="font-bold">{{ question.why }}</p>
        <p class="text-pretty text-muted-foreground">The right one can go on now. That wipes the board: {{ question.info.files.filter((f) => f !== 'boot.py').length ? `these files on it are lost: ${question.info.files.slice(0, 8).join(', ')}${question.info.files.length > 8 ? ' and more' : ''}.` : 'there are no files on it.' }}</p>
        <div class="flex flex-wrap gap-2">
          <Button class="rounded-xl" @click="cable.answer({ go: true })">Wipe it and put the right one on</Button>
          <Button variant="ghost" class="rounded-xl" @click="cable.answer({ go: false })">Leave it</Button>
        </div>
      </template>
      <template v-else-if="question.about === 'robot'">
        <p class="font-bold">{{ question.info.robot?.name ? `${question.info.robot.name} is on this board already` : 'A robot is on this board already' }}</p>
        <p class="text-muted-foreground">{{ [boardName(question.info.robot?.board ?? null), question.info.robot?.firmware && `version ${question.info.robot.firmware}`, question.info.robot?.paired ? 'paired' : 'not paired yet'].filter(Boolean).join(' · ') }}. Its program is replaced.</p>
        <Field label="Keep its name, Wi-Fi and pins" hint="On: what you filled in on this page isn't used, only the program is new." inline><Switch v-model="keepConfig" /></Field>
        <Field label="Forget everything else" hint="Its pairing, the networks it learned and its own settings. For a robot that starts a new life." inline><Switch v-model="forget" /></Field>
        <div class="flex flex-wrap gap-2">
          <Button class="rounded-xl" @click="cable.answer({ go: true, forget, keepConfig })">Go on</Button>
          <Button variant="ghost" class="rounded-xl" @click="cable.answer({ go: false })">Leave it</Button>
        </div>
      </template>
      <template v-else>
        <p class="font-bold">Another program is on this board</p>
        <p class="text-pretty text-muted-foreground">It has {{ question.info.files.slice(0, 8).join(', ') }}{{ question.info.files.length > 8 ? ' and more' : '' }}. The robot takes the place of its main.py; other files stay.</p>
        <div class="flex flex-wrap gap-2">
          <Button class="rounded-xl" @click="cable.answer({ go: true })">Put the robot on it</Button>
          <Button variant="ghost" class="rounded-xl" @click="cable.answer({ go: false })">Leave it</Button>
        </div>
      </template>
    </div>

    <div v-else-if="job" class="space-y-2 text-sm">
      <p class="flex items-center gap-2 font-semibold"><LoaderCircle class="size-4 animate-spin text-primary" /> {{ words }}{{ job.percent && job.step !== 'looking' ? `: ${job.percent}%` : '…' }}</p>
      <div v-if="job.step === 'flashing' || job.step === 'copying'" class="h-2 rounded-full bg-muted" role="progressbar" :aria-valuenow="job.percent ?? 0" aria-valuemin="0" aria-valuemax="100"><div class="h-2 rounded-full bg-primary transition-all" :style="{ width: `${job.percent ?? 0}%` }" /></div>
      <p class="text-xs text-muted-foreground">Leave the cable in and this page open.</p>
    </div>

    <div v-if="error" class="flex gap-3 rounded-2xl bg-destructive/15 px-4 py-3 text-sm" role="alert">
      <CircleAlert class="size-5 shrink-0 text-destructive" /><p class="text-pretty">{{ error }}</p>
    </div>
  </div>
</template>
