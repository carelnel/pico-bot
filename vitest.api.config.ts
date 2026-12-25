import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  // The virtual robot's engine (app/lib/virtual) is run here against the built server; it imports the shared code the Nuxt way.
  resolve: { alias: { '~~': fileURLToPath(new URL('.', import.meta.url)).replace(/\/$/, ''), '~': fileURLToPath(new URL('./app', import.meta.url)) } },
  test: { include: ['tests/api/**/*.test.ts'], testTimeout: 30_000, hookTimeout: 40_000, fileParallelism: false },
})
