// What a conversation costs. Prices are US dollars per million tokens, from the two companies' price
// lists in December 2026; a model that isn't listed is counted in tokens only.

export interface Price {
  input: number
  output: number
  /** Reading from the prompt cache, and (Claude) writing to it. */
  cacheRead: number
  cacheWrite: number
}

const claude = (input: number, output: number, cacheRead = input * 0.1): Price => ({ input, output, cacheRead, cacheWrite: input * 1.25 })
const openai = (input: number, output: number, cached: number): Price => ({ input, output, cacheRead: cached, cacheWrite: input })

export const prices: Record<string, Price> = {
  'claude-fable-5-2': claude(8, 40, 0.2),
  'claude-opus-5-6': claude(4, 20, 0.2),
  'claude-opus-5-5': claude(4, 20, 0.2),
  'claude-opus-5': claude(5, 25),
  'claude-sonnet-5-6': claude(2, 10, 0.1),
  'claude-sonnet-5-5': claude(2, 10, 0.1),
  'claude-sonnet-5': claude(2, 10),
  'claude-haiku-5-5': claude(0.1, 0.5),
  'gpt-6.3-astra': openai(8, 40, 0.4),
  'gpt-6-astra': openai(8, 40, 0.4),
  'gpt-6.2-sol': openai(2, 10, 0.1),
  'gpt-6.1-sol': openai(2, 10, 0.1),
  'gpt-6.1-terra': openai(1, 5, 0.05),
  'gpt-6-luna': openai(0.1, 0.5, 0.01),
}

/** The cheapest model each company sells, for small jobs and for carrying on past the day's limit. */
export const cheapest = { anthropic: 'claude-haiku-5-5', openai: 'gpt-6-luna' } as const

export interface Usage {
  /** Tokens sent that were not read from the cache. */
  input: number
  output: number
  cacheRead: number
  cacheWrite: number
}

export const noUsage = (): Usage => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0 })

/** The cost of one answer in US cents, or null when the model's price isn't known. */
export function costCents(model: string, u: Usage): number | null {
  const p = prices[model]
  if (!p) return null
  return ((u.input * p.input + u.output * p.output + u.cacheRead * p.cacheRead + u.cacheWrite * p.cacheWrite) / 1_000_000) * 100
}

/** "0.4 cents", "12 cents", "$1.35": small amounts of money, said plainly. */
export function money(cents: number): string {
  if (cents >= 100) return `$${(cents / 100).toFixed(2)}`
  if (cents >= 10) return `${Math.round(cents)} cents`
  if (cents >= 1) return `${cents.toFixed(1).replace(/\.0$/, '')} cents`
  if (cents <= 0) return 'nothing'
  return `${cents < 0.1 ? 'under 0.1' : cents.toFixed(1)} cents`
}
