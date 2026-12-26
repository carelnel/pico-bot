import { offers, placeFrom } from '../../../utils/copies'
import { placeBody } from '../../../utils/copiesBody'

// What there is to pick from: the shared folders of a machine, the folders in one of them or in a cloud.
export default defineEventHandler(async (event) => {
  const { what, inside, ...typed } = (await readBody(event) ?? {}) as Record<string, unknown>
  return offers(placeFrom(placeBody(typed)), what === 'shares' ? 'shares' : 'folders', typeof inside === 'string' ? inside.slice(0, 300) : '')
})
