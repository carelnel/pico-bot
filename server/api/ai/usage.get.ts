import { usageHistory } from '../../utils/ai'
import { settingsFor } from '../../utils/settings'
import { prices } from '../../../shared/cost'
import { chosenModel } from '../../../shared/models'

// What the AI has cost lately, a day at a time (in US cents, worked out from the tokens used).
export default defineEventHandler((event) => {
  const { chat, ai } = settingsFor(getQuery(event).robot ? String(getQuery(event).robot) : null)
  const days = usageHistory(14)
  const model = chosenModel(ai)
  return { days, today: days[0], limitCents: chat.dailyCents, atLimit: chat.atLimit, priced: Boolean(prices[model]) || ai.provider === 'none' || ai.provider === 'local' }
})
