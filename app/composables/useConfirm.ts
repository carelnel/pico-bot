export interface ConfirmQuestion {
  title: string
  text?: string
  /** The word on the button that goes ahead: "Delete", "Restart it". */
  yes?: string
  /** Something is deleted or replaced: the button is red. */
  danger?: boolean
}

const question = ref<ConfirmQuestion | null>(null)
let settle: ((yes: boolean) => void) | undefined

/** "Are you sure?" in the portal's own style. `await confirmIt({...})` is true when the person goes ahead. */
export function confirmIt(q: ConfirmQuestion): Promise<boolean> {
  settle?.(false)
  question.value = q
  return new Promise((resolve) => (settle = resolve))
}

export function useConfirm() {
  function answer(yes: boolean) {
    settle?.(yes)
    settle = undefined
    question.value = null
  }
  return { question, answer }
}
