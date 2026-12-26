/** The AI models an account (or a server of your own) can use right now. */
export interface ModelList {
  models: { id: string; label: string }[]
  /** Asked just now, or the short list that comes with this version, and why. */
  live: boolean
  problem: string
}
