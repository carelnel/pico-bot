import { checkRelease } from '../../utils/updates'

// "Look now": asks GitHub for the newest server version.
export default defineEventHandler(() => checkRelease(true))
