import { speechStatus, speechUrl } from '../../utils/speech'

export default defineEventHandler(async () => ({ url: speechUrl(), ...(await speechStatus()) }))
