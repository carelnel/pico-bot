import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

// `pnpm test`: everything that runs without a build. The tests in tests/api start the built server
// and are run by `pnpm test:api` (after `pnpm build`).
export default defineConfig({
  // The cable library (app/lib/cable) imports the shared code the Nuxt way.
  resolve: { alias: { '~~': fileURLToPath(new URL('.', import.meta.url)).replace(/\/$/, ''), '~': fileURLToPath(new URL('./app', import.meta.url)) } },
  test: { exclude: ['tests/api/**', 'node_modules/**', '.output/**', '.nuxt/**'] },
})
