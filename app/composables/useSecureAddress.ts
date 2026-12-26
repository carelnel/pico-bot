import type { SecureStatus } from './useVirtualRobot'

/** The portal's https address: some things a browser only does there (the microphone, where you are), and Spotify only sends people back to one. */
export function useSecureAddress() {
  const status = ref<SecureStatus | null>(null)
  const here = ref({ origin: '', host: '', https: false })
  onMounted(async () => {
    here.value = { origin: location.origin, host: location.hostname, https: location.protocol === 'https:' }
    if (!here.value.https) status.value = (await $fetch<{ secure: SecureStatus }>('/api/virtual').catch(() => null))?.secure ?? null
  })
  /** The https origin this portal can be opened at right now, or ''. */
  const origin = computed(() => (here.value.https ? here.value.origin : status.value?.open ? `https://${here.value.host}:${status.value.port}` : ''))
  const canOpen = computed(() => Boolean(!here.value.https && status.value?.allowed && !status.value.open))
  const opening = ref(false)
  async function open(): Promise<boolean> {
    opening.value = true
    const s = await api<SecureStatus>('/api/virtual/secure', { method: 'PUT', body: { on: true } })
    opening.value = false
    if (s) status.value = s
    if (s?.problem) useToast().bad(s.problem)
    return Boolean(s?.open)
  }
  return { status, here, origin, canOpen, opening, open }
}
