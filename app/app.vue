<script setup lang="ts">
import { perRobot } from '~/lib/nav'

useTheme()

// A page about one robot is opened afresh for another one, so nothing of the first stays behind on
// it. Every other page stays as it is.
const pageKey = (route: { path: string }) => (perRobot(route.path) ? `${route.path}@${currentRobotId.value ?? ''}` : route.path)
</script>

<template>
  <NuxtLayout><NuxtPage :page-key="pageKey" :transition="{ name: 'page', mode: 'out-in' }" /></NuxtLayout>
</template>
