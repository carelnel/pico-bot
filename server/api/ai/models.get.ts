import { anthropicModels, openaiModels } from '../../utils/ai'

export default defineEventHandler(() => ({ anthropic: anthropicModels, openai: openaiModels }))
