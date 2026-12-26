import { pictureBytes } from '../../utils/pictures'

// A picture's dots, for the portal to draw. The name is made from the contents, so it never changes.
export default defineEventHandler((event) => {
  const bytes = pictureBytes(getRouterParam(event, 'id') ?? '')
  if (!bytes) throw createError({ statusCode: 404, statusMessage: 'That picture is not there any more.' })
  setHeader(event, 'content-type', 'application/octet-stream')
  setHeader(event, 'cache-control', 'private, max-age=31536000, immutable')
  return bytes
})
