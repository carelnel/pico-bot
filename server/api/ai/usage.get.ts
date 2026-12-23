import { usageHistory } from '../../utils/ai'
import { prices } from '../../../shared/cost'

// What the AI has cost lately, a day at a time (in US cents, worked out from the tokens used).
export default defineEventHandler(() => {
  const { chat, ai } = getSettings()
  const days = usageHistory(14)
  const model = ai.provider === 'openai' ? ai.openaiModel : ai.anthropicModel
  return { days, today: days[0], limitCents: chat.dailyCents, atLimit: chat.atLimit, priced: Boolean(prices[model]) || ai.provider === 'none' }
})
