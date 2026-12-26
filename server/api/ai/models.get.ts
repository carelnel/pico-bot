import { aiModels } from '../../utils/aiModels'

// The models to pick from: ?provider=anthropic, openai or local, and &own=http://… for where your own AI is.
export default defineEventHandler((event) => {
  const { provider, own } = getQuery(event)
  return aiModels(provider === 'openai' || provider === 'local' ? provider : 'anthropic', typeof own === 'string' ? own.slice(0, 300) : '')
})
