import tailwindcss from '@tailwindcss/vite'
import pkg from './package.json'

export default defineNuxtConfig({
  compatibilityDate: '2026-01-01',
  // A home-network tool: rendering in the browser keeps the server small.
  ssr: false,
  devtools: { enabled: false },
  modules: ['shadcn-nuxt', '@nuxt/eslint'],
  // Components are used by their file name alone (RobotFace, ChestMatrix, PageHeader), whatever folder they're in.
  components: [{ path: '~/components', pathPrefix: false }],
  css: ['~/assets/css/tailwind.css'],
  vite: { plugins: [tailwindcss()] },
  shadcn: { prefix: '', componentDir: '@/components/ui' },
  // The MicroPython firmware travels inside the server, so the portal can hand out a ready-to-copy
  // bundle with the person's Wi-Fi and server address baked in.
  nitro: {
    serverAssets: [
      { baseName: 'firmware', dir: '../firmware' },
      // Small test programs for one part each, handed out by the Help page with the board's pins filled in.
      { baseName: 'boardtests', dir: '../boardtests' },
      // The built-in personalities (Markdown), editable copies of which live in DATA_DIR/personalities.
      { baseName: 'personalities', dir: '../personalities' },
    ],
    compressPublicAssets: { gzip: true, brotli: true } },
  runtimeConfig: { public: { version: pkg.version } },
  app: {
    head: {
      htmlAttrs: { lang: 'en' },
      title: 'Pico-Bot',
      // Before anything is drawn: the theme chosen last time, so a dark portal never flashes white.
      script: [
        {
          innerHTML:
            "try{var m=localStorage.getItem('pico-bot-theme')||'system',d=document.documentElement;if(m==='dark'||(m==='system'&&matchMedia('(prefers-color-scheme: dark)').matches))d.classList.add('dark');d.dataset.accent=localStorage.getItem('pico-bot-accent')||'aqua'}catch(e){}",
          tagPosition: 'head',
        },
      ],
      link: [
        { rel: 'preload', as: 'font', type: 'font/woff2', href: '/fonts/nunito-latin.woff2', crossorigin: 'anonymous' },
        { rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' },
        // On a phone: "Add to Home Screen" gives it its own icon and opens it without the browser's bars.
        { rel: 'manifest', href: '/manifest.webmanifest' },
        { rel: 'apple-touch-icon', href: '/apple-touch-icon.png' },
      ],
      meta: [
        { name: 'viewport', content: 'width=device-width, initial-scale=1, viewport-fit=cover' },
        { name: 'theme-color', content: '#0b1020' },
        { name: 'mobile-web-app-capable', content: 'yes' },
        { name: 'apple-mobile-web-app-capable', content: 'yes' },
        { name: 'apple-mobile-web-app-title', content: 'Pico-Bot' },
        { name: 'apple-mobile-web-app-status-bar-style', content: 'black-translucent' },
      ],
    },
  },
  typescript: { strict: true },
})
