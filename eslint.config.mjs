// @ts-check
import withNuxt from './.nuxt/eslint.config.mjs'

export default withNuxt(
  {
    // The forms are built from field lists, so what they hold is only known at run time.
    files: ['app/**/*.vue'],
    rules: { '@typescript-eslint/no-explicit-any': 'off' },
  },
  {
    rules: { 'vue/html-self-closing': 'off' },
  },
)
