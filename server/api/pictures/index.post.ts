import { savePicture } from '../../utils/pictures'

// A new picture: the body is the screen's own dots, which the portal has worked out (shared/picture.ts).
export default defineEventHandler(async (event) => savePicture((await readRawBody(event, false)) ?? new Uint8Array(), String(getQuery(event).name ?? '')))
