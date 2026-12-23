export interface Toast {
  id: number
  text: string
  tone: 'good' | 'bad' | 'info'
}

const toasts = ref<Toast[]>([])
let next = 1

/** Short messages in the corner: "Saved", or what went wrong in words a person can act on. */
export function useToast() {
  function show(text: string, tone: Toast['tone'] = 'info', ms = 3500) {
    // The same message twice in a row is one message.
    if (toasts.value.some((t) => t.text === text)) return
    const id = next++
    toasts.value.push({ id, text, tone })
    setTimeout(() => (toasts.value = toasts.value.filter((t) => t.id !== id)), ms)
  }
  return { toasts, show, good: (t: string) => show(t, 'good'), bad: (t: string) => show(t, 'bad', 6000) }
}
