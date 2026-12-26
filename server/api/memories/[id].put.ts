import { z } from 'zod'
import { daysIn, topicKeys } from '../../../shared/facts'
import { editMemory } from '../../utils/memory'

const date = z.object({
  month: z.number().int().min(1).max(12),
  day: z.number().int().min(1).max(31).nullable(),
  year: z.number().int().min(1900).max(2200).nullable(),
  repeat: z.enum(['yearly', 'once', 'past']),
}).refine((d) => d.day === null || d.day <= daysIn(d.month, d.year), 'That day isn\'t in that month.')
  .refine((d) => d.repeat !== 'once' || d.year !== null, 'A date that comes once needs a year.')

// Puts right something the robot remembered slightly wrong: its words, its category, its date, or
// whether it brings that date up by itself.
export default defineEventHandler(async (event) => {
  const parsed = z.object({ text: z.string().trim().min(2).max(300).optional(), topic: z.enum(topicKeys).optional(), date: date.nullable().optional(), remind: z.boolean().optional() }).safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: parsed.error.issues.find((i) => i.path[0] === 'date')?.message ?? 'Type what it should remember instead.' })
  const kept = editMemory(Number(getRouterParam(event, 'id')), parsed.data)
  if (!kept) throw createError({ statusCode: 404, statusMessage: 'It has already forgotten that one.' })
  return kept
})
