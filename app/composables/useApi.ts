/** The server's own error sentence, when it gave one. */
export function errorText(error: unknown): string {
  const e = error as { data?: { statusMessage?: string; message?: string }; statusMessage?: string; message?: string }
  return e?.data?.statusMessage || e?.statusMessage || e?.data?.message || e?.message || 'Something went wrong.'
}

/** $fetch that shows a toast when it fails, and returns undefined instead of throwing. */
export async function api<T>(url: string, options: Parameters<typeof $fetch>[1] = {}): Promise<T | undefined> {
  try {
    return (await $fetch(url, options as never)) as T
  } catch (error) {
    // No answer at all (the server is down or this device left the network): the banner at the top
    // of the page says so, once, and one message, not a stack of them.
    const silent = !(error as { response?: unknown }).response
    if (silent) {
      serverSilent()
      useToast().bad('Can\'t reach the Pico-Bot server, so that didn\'t go through.')
    }
    else useToast().bad(errorText(error))
    return undefined
  }
}

/** Calls `fn` now and every `ms` while the page is open (and visible). */
export function usePoll(fn: () => unknown, ms: number) {
  let timer: ReturnType<typeof setInterval> | undefined
  onMounted(() => {
    fn()
    timer = setInterval(() => {
      if (document.visibilityState === 'visible') fn()
    }, ms)
  })
  onBeforeUnmount(() => clearInterval(timer))
}
