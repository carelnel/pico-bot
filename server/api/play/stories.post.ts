import { z } from 'zod'
import { MAX_SCENES, parseScenes } from '../../../shared/stories'
import { saveOwnStory } from '../../utils/play'

// A story of your own, written a scene per line with its look in brackets: "[scared storm] One windy night...".
export default defineEventHandler(async (event) => {
  const parsed = z.object({ id: z.string().max(40).optional(), title: z.string().trim().min(1).max(80), kind: z.enum(['funny', 'adventure', 'bedtime']), text: z.string().max(12_000) }).safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'A story needs a title and at least one line.' })
  const lines = parsed.data.text.split(/\r?\n/).filter((l) => l.trim()).length
  const story = saveOwnStory(parsed.data)
  if (!story) throw createError({ statusCode: 400, statusMessage: 'A story needs a title and at least one line.' })
  return { story: { id: story.id, title: story.title, scenes: story.scenes.length }, cut: Math.max(0, lines - parseScenes(parsed.data.text).length), most: MAX_SCENES }
})
