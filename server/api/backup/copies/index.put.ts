import { tickAutoBackup } from '../../../utils/backup'
import { placeFrom, usePlace } from '../../../utils/copies'
import { placeBody } from '../../../utils/copiesBody'

// Where copies of the daily backup go. Saved only once a backup has arrived there.
export default defineEventHandler(async (event) => {
  const place = placeFrom(placeBody(await readBody(event)))
  // Copies are made of the daily backups, so those are on from here.
  updateSection('system', { autoBackup: true })
  tickAutoBackup(true)
  return usePlace(place)
})
