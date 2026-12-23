<script setup lang="ts">
import type { NuxtError } from '#app'

// A wrong address, or something broke while drawing a page: a friendly way back, not a blank screen.
const props = defineProps<{ error: NuxtError }>()
useTheme()
const missing = computed(() => props.error.statusCode === 404)
useHead({ title: missing.value ? 'Page not found · Pico-Bot' : 'Something went wrong · Pico-Bot' })
</script>

<template>
  <main class="flex min-h-dvh items-center justify-center px-5 text-foreground">
    <div class="w-full max-w-md text-center">
      <div class="mx-auto w-fit"><RobotPreview :size="170" :expression="missing ? 'confused' : 'dizzy'" :chest="missing ? 'thinking' : 'warning'" /></div>
      <h1 class="mt-6 text-3xl font-extrabold tracking-tight">{{ missing ? 'Nothing lives at this address' : 'Something went wrong' }}</h1>
      <p class="mt-2 text-muted-foreground">{{ missing ? 'The page may have moved, or the link was mistyped.' : 'The portal tripped over its own feet drawing this page. Your robots and settings are fine.' }}</p>
      <p v-if="!missing && error.message" class="mt-3 rounded-xl bg-muted px-3 py-2 font-mono text-xs break-words text-muted-foreground">{{ error.message }}</p>
      <div class="mt-6 flex justify-center gap-3">
        <Button size="lg" class="rounded-xl" @click="clearError({ redirect: '/' })">Back to my robots</Button>
        <Button v-if="!missing" size="lg" variant="outline" class="rounded-xl" @click="clearError()">Try again</Button>
      </div>
    </div>
  </main>
</template>
