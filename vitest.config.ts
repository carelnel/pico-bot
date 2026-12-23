import { defineConfig } from 'vitest/config'

// `pnpm test`: everything that runs without a build. The tests in tests/api start the built server
// and are run by `pnpm test:api` (after `pnpm build`).
export default defineConfig({
  test: { exclude: ['tests/api/**', 'node_modules/**', '.output/**', '.nuxt/**'] },
})
