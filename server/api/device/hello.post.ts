import { createHash, createHmac, randomBytes } from 'node:crypto'
import { z } from 'zod'
import { useDb } from '../../utils/db'
import { viaDoor } from '../../utils/door'

// "Are you my server?" A robot with an away address asks this before it sends its secret to an
// address on a network it doesn't know (at the office, the address its home server has at home may
// belong to somebody else's machine). It sends its id and a random number; only the server it is
// paired with can answer with the right proof, because the proof is made with what that server
// keeps of the robot's secret. The secret itself is not sent, and the answer gives nothing away:
// an id nobody knows here gets a proof too, a meaningless one.
const strangers = randomBytes(32)

export default defineEventHandler(async (event) => {
  // Over the encrypted door the certificate already is the proof.
  if (viaDoor(event)) throw createError({ statusCode: 404, statusMessage: 'Not here.' })
  const asked = z.object({ id: z.string().min(4).max(64), nonce: z.string().regex(/^[0-9a-f]{16,64}$/) }).safeParse(await readBody(event))
  if (!asked.success) throw createError({ statusCode: 400, statusMessage: 'Send an id and a nonce.' })
  const row = useDb().prepare("SELECT secret_hash FROM robots WHERE id = ? AND status = 'paired'").get(asked.data.id) as { secret_hash: string } | undefined
  const key = row?.secret_hash ?? createHash('sha256').update(strangers).update(asked.data.id).digest('hex')
  return { proof: createHmac('sha256', key).update(asked.data.nonce).digest('hex') }
})
