import { z } from 'zod'
import { personalityTemplate } from '../../../shared/personality'
import { getPersonality, listPersonalities, savePersonality, slugify } from '../../utils/personality'

const body = z.object({ name: z.string().trim().min(1).max(40), from: z.string().max(40).optional() })

// A new personality: a copy of another one (with the new name), or a blank template.
export default defineEventHandler(async (event) => {
  const parsed = body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Give the new personality a name.' })
  const { name, from } = parsed.data
  const taken = new Set((await listPersonalities(true)).map((p) => p.id))
  let id = slugify(name)
  for (let n = 2; taken.has(id); n++) id = `${slugify(name).slice(0, 36)}-${n}`
  const source = from ? (await getPersonality(from)).source.replace(/^name:.*$/m, `name: ${name}`) : personalityTemplate(name)
  return savePersonality(id, source)
})
