import { listChanges } from '../../utils/changes'

// What was changed in the settings lately, newest first.
export default defineEventHandler((event) => listChanges(Math.min(300, Math.max(1, Number(getQuery(event).limit) || 100))))
