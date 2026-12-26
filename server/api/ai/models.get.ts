import { aiModels } from '../../utils/aiModels'

// The models to pick from: ?provider=anthropic or openai, and &own=http://… for a server of your own.
export default defineEventHandler((event) => {
  const { provider, own } = getQuery(event)
  return aiModels(provider === 'openai' ? 'openai' : 'anthropic', typeof own === 'string' ? own.slice(0, 300) : '')
})
