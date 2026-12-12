<script setup lang="ts">
useTheme()
useHead({
  link: [
    { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
    { rel: 'stylesheet', href: 'https://fonts.googleapis.com/css2?family=Nunito:wght@400;600;700;800&display=swap' },
  ],
})
</script>

<template>
  <NuxtLayout><NuxtPage /></NuxtLayout>
</template>
