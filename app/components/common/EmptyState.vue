<script setup lang="ts">
/**
 * Nothing to show yet: a little robot, a line on why, and the way forward. For "no robot paired",
 * "nothing here yet" and the like, so an empty page still feels looked after.
 */
withDefaults(defineProps<{ title: string; expression?: string; chest?: string; /** Smaller, for inside a card. */ compact?: boolean }>(), { expression: 'sleepy', chest: 'sleeping', compact: false })
const { settings } = useSettings()
</script>

<template>
  <div class="flex flex-col items-center rounded-2xl border border-dashed text-center" :class="compact ? 'gap-2 px-5 py-6' : 'gap-3 px-6 py-12'">
    <RobotPreview :size="compact ? 84 : 130" :expression="expression" :chest="chest" :shell="settings?.face.shell" :mono="settings?.chest.driver === 'max7219'" :look-around="false" />
    <p class="font-extrabold" :class="compact ? 'text-base' : 'text-xl'">{{ title }}</p>
    <p class="max-w-md text-sm text-pretty text-muted-foreground"><slot /></p>
    <div v-if="$slots.action" class="mt-1 flex flex-wrap justify-center gap-2"><slot name="action" /></div>
  </div>
</template>
