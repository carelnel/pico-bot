const open = ref(false)

/** The portal-wide search (Ctrl K, ⌘K or "/"), opened from anywhere. */
export function useSearch() {
  return { open, show: () => (open.value = true) }
}
