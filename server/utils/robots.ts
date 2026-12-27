import type { TalkTrace } from '../../shared/why'
import { keepTrace, tracesOf } from './why'
import { demoForId } from './demo'
import { countTalk } from './stats'
import { fireHook } from './hooks'
import { createHash, randomInt, timingSafeEqual } from 'node:crypto'
import type { H3Event } from 'h3'
import type { Announce, Command, CommandRecord, ConversationRecord, RobotState, RobotSummary } from '../../shared/protocol'
import { ONLINE_WINDOW_MS, describeCommand } from '../../shared/protocol'
import { kvGet, kvSet, now, parseJson, useDb } from './db'
import { noteGuestTalk } from './guests'
import { songOn } from './songs'
import { tickerOn } from './ticker'
import { forgetVirtualList, isVirtual } from './virtual'
import { tidyRoom } from '../../shared/rooms'

interface RobotRow {
  id: string
  name: string
  board: string | null
  firmware: string | null
  ip: string | null
  mac: string | null
  status: 'pending' | 'paired'
  secret_hash: string
  pair_code: string | null
  capabilities: string
  state: string
  first_seen: string
  last_seen: string | null
  last_active: string | null
  paired_at: string | null
}

const hash = (secret: string) => createHash('sha256').update(secret).digest('hex')

// A robot that is playing its voice does not check in until it has finished: its one processor is
// busy with the sound. So the sound it was handed counts as a sign of life for as long as it lasts,
// and a long answer no longer shows the robot as offline (and its buttons as "out of reach") halfway.
const speakingUntil = new Map<string, number>()
/** This robot was just handed `ms` of sound to play. */
export function robotSpeaks(id: string, ms: number): void {
  if (ms > 0) speakingUntil.set(id, Math.max(speakingUntil.get(id) ?? 0, Date.now()) + Math.min(ms, 120_000))
}
/** Was this robot handed sound that was still playing after `since` (ms)? It does not check in while it speaks. */
export const spokeAfter = (id: string, since: number): boolean => (speakingUntil.get(id) ?? 0) > since
function heardFrom(row: RobotRow): number {
  const seen = row.last_seen ? Date.parse(row.last_seen) : 0
  // (Three minutes at most: a robot that was switched off in the middle of a sentence is offline.)
  return seen ? Math.max(seen, Math.min(Date.now(), speakingUntil.get(row.id) ?? 0, seen + 180_000)) : 0
}

/** Where the room a robot stands in is kept: beside the robots, so it goes when the robot is removed. */
const roomKey = (id: string) => `room:${id}`

function summary(row: RobotRow): RobotSummary {
  const state = parseJson<RobotState>(row.state, {})
  const song = state.expression === 'playing' ? songOn(row.id) : undefined
  const ticker = state.expression === 'ticker' ? tickerOn(row.id) : undefined
  return {
    id: row.id,
    name: row.name,
    board: row.board,
    firmware: row.firmware,
    ip: row.ip,
    status: row.status,
    online: Date.now() - heardFrom(row) < ONLINE_WINDOW_MS,
    firstSeen: row.first_seen,
    lastSeen: row.last_seen,
    lastActive: row.last_active,
    state,
    ...(song ? { song } : {}),
    ...(ticker ? { ticker } : {}),
    capabilities: parseJson(row.capabilities, {}),
    room: kvGet<string | null>(roomKey(row.id), null),
    ...(isVirtual(row.id) ? { virtual: true } : {}),
  }
}

export function listRobots(status?: 'pending' | 'paired'): RobotSummary[] {
  const rows = (
    status
      ? useDb().prepare('SELECT * FROM robots WHERE status = ? ORDER BY name').all(status)
      : useDb().prepare('SELECT * FROM robots ORDER BY name').all()
  ) as unknown as RobotRow[]
  const list = rows.map(summary)
  return status === 'pending' ? [...list, ...claims()] : list
}

/**
 * The robots that something for the whole house is told to (a reminder for everyone, a meeting, the
 * weather). The robot in the browser counts while its page is open; with the page closed it is not
 * a robot that "missed" anything, and what the real robots said is not kept for it to say again.
 */
export function robotsToTell(): RobotSummary[] {
  return listRobots('paired').filter((r) => !(r.virtual && !r.online))
}

function row(id: string): RobotRow | undefined {
  return useDb().prepare('SELECT * FROM robots WHERE id = ?').get(id) as unknown as RobotRow | undefined
}

export function getRobot(id: string): RobotSummary {
  const r = row(id)
  if (!r) throw createError({ statusCode: 404, statusMessage: 'That robot isn\'t known here. It may have been removed.' })
  return summary(r)
}

/** Pending robots that stopped saying hello an hour ago are forgotten. */
function forgetStalePending(): void {
  const cutoff = new Date(Date.now() - 3600_000).toISOString()
  useDb().prepare("DELETE FROM robots WHERE status = 'pending' AND (last_seen IS NULL OR last_seen < ?)").run(cutoff)
}

/**
 * A hello carrying a paired robot's id and another secret. It may be that robot after its storage
 * was wiped, or something else on the network using its id. The paired robot's record is left
 * exactly as it is; the newcomer is kept beside it and shown a code. Only when a person types that
 * code in the portal does the newcomer take the robot's place.
 */
interface Claim {
  secretHash: string
  code: string
  seen: string
  ip: string | null
  firmware: string | null
  board: string | null
  capabilities: Record<string, unknown>
}

const CLAIM_MS = 3600_000
const claimKey = (id: string) => `claim:${id}`

function claimFor(id: string): Claim | null {
  const c = kvGet<Claim | null>(claimKey(id), null)
  if (!c || typeof c.secretHash !== 'string' || typeof c.code !== 'string') return null
  if (Date.now() - Date.parse(c.seen) > CLAIM_MS) {
    kvSet(claimKey(id), null)
    return null
  }
  return c
}

function claim(existing: RobotRow, hello: Announce, ip: string | null, seen: string): { status: 'pending'; code: string; name: string } {
  const before = claimFor(existing.id)
  const secretHash = hash(hello.secret)
  // The same newcomer keeps its code; a different one starts again, with the guesses counted afresh.
  const same = before && sameHash(before.secretHash, secretHash)
  if (!same) pairTries.delete(existing.id)
  const code = same ? before.code : newCode()
  kvSet(claimKey(existing.id), { secretHash, code, seen, ip, firmware: hello.firmware ?? null, board: hello.board ?? null, capabilities: hello.capabilities ?? {} } satisfies Claim)
  return { status: 'pending', code, name: existing.name }
}

/** Robots asking to take the place of a paired one, listed with those waiting to be paired. */
function claims(): RobotSummary[] {
  const rows = useDb().prepare("SELECT key FROM kv WHERE key LIKE 'claim:%'").all() as { key: string }[]
  const out: RobotSummary[] = []
  for (const { key } of rows) {
    const id = key.slice('claim:'.length)
    const c = claimFor(id)
    const r = row(id)
    if (!c || !r || r.status !== 'paired') {
      if (c) kvSet(key, null)
      continue
    }
    out.push({
      ...summary(r),
      status: 'pending',
      again: true,
      board: c.board ?? r.board,
      firmware: c.firmware ?? r.firmware,
      ip: c.ip,
      online: Date.now() - Date.parse(c.seen) < ONLINE_WINDOW_MS,
      lastSeen: c.seen,
      state: {},
      capabilities: c.capabilities,
    })
  }
  return out
}

const newCode = () => String(randomInt(0, 10000)).padStart(4, '0')

/**
 * A robot saying hello. A new one is listed as waiting to be paired and is given a 4-digit code to
 * show on its face; the person types that code in the portal, which proves it is the robot in front
 * of them. A robot that is already paired (and knows its secret) is simply told so.
 */
/** At most this many robots wait to be paired at once: a flood of made-up hellos can't fill the database. */
const MAX_PENDING = 40

const sameHash = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b))

export function announce(hello: Announce, ip: string | undefined): { status: 'pending' | 'paired'; code?: string; name: string } {
  forgetStalePending()
  const db = useDb()
  const existing = row(hello.id)
  const seen = now()
  const address = hello.ip || ip || null
  if (existing && sameHash(existing.secret_hash, hash(hello.secret))) {
    db.prepare('UPDATE robots SET last_seen = ?, ip = ?, firmware = COALESCE(?, firmware), board = COALESCE(?, board), capabilities = ? WHERE id = ?')
      .run(seen, address, hello.firmware ?? null, hello.board ?? null, JSON.stringify(hello.capabilities ?? {}), hello.id)
    return { status: existing.status, code: existing.status === 'pending' ? existing.pair_code ?? undefined : undefined, name: existing.name }
  }
  // A paired robot keeps its place, whoever says hello with its id: the newcomer waits beside it.
  if (existing && existing.status === 'paired') return claim(existing, hello, address, seen)
  // A new robot, or one still waiting whose secret changed: it is shown a code to be paired with.
  const code = newCode()
  const name = hello.name?.trim() || `Pico-Bot ${hello.id.slice(-4).toUpperCase()}`
  if (existing) {
    db.prepare("UPDATE robots SET status = 'pending', secret_hash = ?, pair_code = ?, last_seen = ?, ip = ?, firmware = ?, board = ?, capabilities = ? WHERE id = ?")
      .run(hash(hello.secret), code, seen, address, hello.firmware ?? null, hello.board ?? null, JSON.stringify(hello.capabilities ?? {}), hello.id)
  } else {
    const waiting = (db.prepare("SELECT COUNT(*) AS n FROM robots WHERE status = 'pending'").get() as { n: number }).n
    if (waiting >= MAX_PENDING) throw createError({ statusCode: 429, statusMessage: 'Too many robots are waiting to be paired. Pair or wait for those first.' })
    db.prepare(
      "INSERT INTO robots (id, name, board, firmware, ip, mac, status, secret_hash, pair_code, capabilities, first_seen, last_seen) VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?)",
    ).run(hello.id, name, hello.board ?? null, hello.firmware ?? null, address, hello.mac ?? null, hash(hello.secret), code, JSON.stringify(hello.capabilities ?? {}), seen, seen)
  }
  return { status: 'pending', code, name }
}

/** A handful of wrong codes and the robot is given a new one, so 10,000 guesses don't get anyone in. */
const MAX_PAIR_TRIES = 6
const pairTries = new Map<string, number>()

export function pair(id: string, code: string, name?: string): RobotSummary {
  const r = row(id)
  if (!r) throw createError({ statusCode: 404, statusMessage: 'That robot stopped saying hello. Switch it off and on again, then try once more.' })
  const asking = r.status === 'paired' ? claimFor(id) : null
  if (r.status === 'paired' && !asking) return summary(r)
  const expected = asking ? asking.code : r.pair_code
  if (!expected || expected !== code.trim()) {
    const tries = (pairTries.get(id) ?? 0) + 1
    pairTries.set(id, tries)
    if (tries >= MAX_PAIR_TRIES) {
      // The robot shows the new code the next time it says hello (every few seconds).
      pairTries.delete(id)
      if (asking) kvSet(claimKey(id), { ...asking, code: newCode() })
      else useDb().prepare('UPDATE robots SET pair_code = ? WHERE id = ?').run(newCode(), id)
      throw createError({ statusCode: 429, statusMessage: 'Too many wrong codes. The robot is showing a new code now: type that one.' })
    }
    throw createError({ statusCode: 400, statusMessage: 'That code doesn\'t match the one on the robot\'s face. Check the screen and try again.' })
  }
  pairTries.delete(id)
  // Nothing asked of it before it was paired is carried out afterwards.
  useDb().prepare("UPDATE commands SET status = 'expired' WHERE robot_id = ? AND status = 'queued'").run(id)
  if (asking) {
    // The newcomer takes the robot's place; its name, settings and history stay. The old secret stops working.
    useDb()
      .prepare('UPDATE robots SET secret_hash = ?, paired_at = ?, name = COALESCE(?, name), last_active = ?, last_seen = ?, ip = ?, firmware = COALESCE(?, firmware), board = COALESCE(?, board), capabilities = ? WHERE id = ?')
      .run(asking.secretHash, now(), name?.trim() || null, now(), asking.seen, asking.ip, asking.firmware, asking.board, JSON.stringify(asking.capabilities), id)
    kvSet(claimKey(id), null)
  } else {
    useDb()
      .prepare("UPDATE robots SET status = 'paired', pair_code = NULL, paired_at = ?, name = COALESCE(?, name), last_active = ? WHERE id = ?")
      .run(now(), name?.trim() || null, now(), id)
  }
  queueCommand(id, { type: 'expression', name: 'happy', seconds: 4 }, 'system')
  queueCommand(id, { type: 'gesture', name: 'flap' }, 'system')
  return getRobot(id)
}

/** Checks the robot's secret, sent as "Authorization: Bearer <secret>" with its id in "X-Robot-Id". */
export function authenticateRobot(event: H3Event): RobotSummary {
  const id = getHeader(event, 'x-robot-id') ?? ''
  const secret = (getHeader(event, 'authorization') ?? '').replace(/^Bearer\s+/i, '')
  const r = id ? row(id) : undefined
  const ok = r && secret && sameHash(r.secret_hash, hash(secret))
  if (!r || !ok) throw createError({ statusCode: 401, statusMessage: 'Unknown robot or wrong secret. Say hello again at /api/device/announce.' })
  if (r.status !== 'paired') throw createError({ statusCode: 403, statusMessage: 'Not paired yet. Type the code on the robot\'s face into the portal.' })
  return summary(r)
}

export function updateRobot(id: string, patch: { name?: string; room?: string | null }): RobotSummary {
  getRobot(id)
  if (patch.name !== undefined) useDb().prepare('UPDATE robots SET name = ? WHERE id = ?').run(patch.name.trim(), id)
  if (patch.room !== undefined) {
    const said = tidyRoom(patch.room ?? '')
    // "kitchen" and "Kitchen" are one room: a room there already keeps its spelling.
    const there = listRobots('paired').find((r) => r.id !== id && r.room?.toLowerCase() === said.toLowerCase())?.room
    kvSet(roomKey(id), said ? there ?? said : null)
  }
  return getRobot(id)
}

export function removeRobot(id: string): void {
  useDb().prepare('DELETE FROM robots WHERE id = ?').run(id)
  // Small notes kept by robot id (an update under way, a focus session, what it last told you) go with it.
  useDb().prepare("DELETE FROM kv WHERE key LIKE ? ESCAPE '\\'").run(`%:${id.replace(/[\\%_]/g, (c) => `\\${c}`)}`)
  forgetVirtualList()
}

export function touchRobot(id: string, state: RobotState | undefined, ip: string | undefined, active = false): void {
  const r = row(id)
  if (!r) return
  const fresh = Object.fromEntries(Object.entries(state ?? {}).filter(([, v]) => v !== null && v !== undefined))
  const merged = { ...parseJson<RobotState>(r.state, {}), ...fresh }
  const t = now()
  useDb()
    .prepare('UPDATE robots SET last_seen = ?, state = ?, ip = COALESCE(?, ip), firmware = COALESCE(?, firmware), last_active = CASE WHEN ? THEN ? ELSE last_active END WHERE id = ?')
    .run(t, JSON.stringify(merged), state?.ip ?? ip ?? null, state?.firmware ?? null, active ? 1 : 0, t, id)
}

export function markActive(id: string): void {
  useDb().prepare('UPDATE robots SET last_active = ? WHERE id = ?').run(now(), id)
}

// --- Commands -------------------------------------------------------------------------------

interface CommandRow {
  id: number
  robot_id: string
  type: string
  payload: string
  summary: string
  source: CommandRecord['source']
  status: CommandRecord['status']
  error: string | null
  created_at: string
  sent_at: string | null
  done_at: string | null
}

function commandRecord(r: CommandRow): CommandRecord {
  return {
    id: r.id,
    robotId: r.robot_id,
    type: r.type as CommandRecord['type'],
    payload: parseJson(r.payload, {} as Command),
    summary: r.summary,
    source: r.source,
    status: r.status,
    error: r.error,
    createdAt: r.created_at,
    sentAt: r.sent_at,
    doneAt: r.done_at,
  }
}

/** `why` is added to what Activity shows: "Chest: Sad (feeling lonely)". */
export function queueCommand(robotId: string, command: Command, source: CommandRecord['source'] = 'portal', why?: string): CommandRecord {
  const result = useDb()
    .prepare('INSERT INTO commands (robot_id, type, payload, summary, source, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(robotId, command.type, JSON.stringify(command), why ? `${describeCommand(command)} (${why})`.slice(0, 200) : describeCommand(command), source, now())
  // Keep the history from growing forever: the newest 1000 commands per robot.
  if (Number(result.lastInsertRowid) % 50 === 0) {
    useDb().prepare('DELETE FROM commands WHERE robot_id = ? AND id NOT IN (SELECT id FROM commands WHERE robot_id = ? ORDER BY id DESC LIMIT 1000)').run(robotId, robotId)
  }
  return commandRecord(useDb().prepare('SELECT * FROM commands WHERE id = ?').get(result.lastInsertRowid) as unknown as CommandRow)
}

/** Whether anything is waiting for this robot to fetch it. */
export const hasQueued = (robotId: string): boolean => Boolean(useDb().prepare("SELECT 1 FROM commands WHERE robot_id = ? AND status = 'queued' LIMIT 1").get(robotId))

// A "say" is put on the list first and gets its voice a moment later (the speech service takes from
// a fraction of a second to several). A robot that checked in during that moment used to be handed
// the words without the sound, and showed a reminder in silence. So such a command is held back,
// with everything queued after it (the order stays), until its voice is there. Not for ever: with
// no speech service the robot still gets the look.
const VOICE_WAIT_MS = 20_000
const awaitingVoice = new Map<number, number>()

/** Keeps a queued command (and those behind it) from being handed over until the returned function is called. */
export function holdCommand(id: number, forMs = VOICE_WAIT_MS): () => void {
  awaitingVoice.set(id, Date.now() + forMs)
  return () => void awaitingVoice.delete(id)
}

function held(id: number): boolean {
  const until = awaitingVoice.get(id)
  if (until === undefined) return false
  if (Date.now() < until) return true
  awaitingVoice.delete(id)
  return false
}

/** Commands waiting for this robot, marked as sent. Ones nobody picked up in 5 minutes are dropped. */
export function takeCommands(robotId: string, quick = false): CommandRecord[] {
  const db = useDb()
  const stale = new Date(Date.now() - 5 * 60_000).toISOString()
  const dropped = db.prepare("UPDATE commands SET status = 'expired' WHERE robot_id = ? AND status = 'queued' AND created_at < ?").run(robotId, stale)
  // In a demo on a hotspot that drops out, a button pressed half a minute ago must not go off out
  // of the blue once the robot is back: what a person or a fidget asked for is only good for a moment.
  // (Updates, settings and alerts keep their five minutes.)
  if (quick) {
    const old = new Date(Date.now() - 25_000).toISOString()
    db.prepare("UPDATE commands SET status = 'expired', error = 'The robot was out of reach for too long' WHERE robot_id = ? AND status = 'queued' AND created_at < ? AND source IN ('portal', 'quirk') AND type NOT IN ('update', 'wifi', 'wifi_join', 'wifi_auto', 'parts', 'route', 'reboot')").run(robotId, old)
  }
  // Sent but never answered (the robot restarted or lost Wi-Fi halfway): stop showing them as in progress.
  const lost = new Date(Date.now() - 2 * 60_000).toISOString()
  const unanswered = db.prepare("UPDATE commands SET status = 'expired', error = 'No answer from the robot' WHERE robot_id = ? AND status = 'sent' AND sent_at < ?").run(robotId, lost)
  if (Number(dropped.changes) + Number(unanswered.changes) > 0) forgetWifiPasswords(robotId)
  let rows = db.prepare("SELECT * FROM commands WHERE robot_id = ? AND status = 'queued' ORDER BY id LIMIT 10").all(robotId) as unknown as CommandRow[]
  const waiting = rows.findIndex((r) => held(r.id))
  if (waiting >= 0) rows = rows.slice(0, waiting)
  if (rows.length) {
    const t = now()
    const mark = db.prepare("UPDATE commands SET status = 'sent', sent_at = ? WHERE id = ?")
    for (const r of rows) mark.run(t, r.id)
  }
  return rows.map(commandRecord)
}

/**
 * Commands that were taken for a robot whose connection turned out to be gone before the answer
 * could be written (it gave up waiting): back on the list, for its next check-in. Without this
 * they would count as sent, never arrive, and be written off two minutes later.
 */
export function returnCommands(robotId: string, ids: number[]): void {
  const back = useDb().prepare("UPDATE commands SET status = 'queued', sent_at = NULL WHERE id = ? AND robot_id = ? AND status = 'sent'")
  for (const id of ids) back.run(id, robotId)
}

export function finishCommand(robotId: string, id: number, ok: boolean, error?: string): void {
  useDb()
    .prepare('UPDATE commands SET status = ?, error = ?, done_at = ? WHERE id = ? AND robot_id = ?')
    .run(ok ? 'done' : 'failed', error ? error.slice(0, 500) : null, now(), id, robotId)
  forgetWifiPasswords(robotId)
}

/** A Wi-Fi password travels to the robot in a command; once that command is over, the history forgets it. */
function forgetWifiPasswords(robotId: string): void {
  useDb()
    .prepare("UPDATE commands SET payload = json_remove(payload, '$.password') WHERE robot_id = ? AND type IN ('wifi', 'wifi_join') AND status NOT IN ('queued', 'sent') AND payload LIKE '%\"password\"%'")
    .run(robotId)
}

/** What the portal is shown of a command: never a Wi-Fi password, even while it waits to be picked up. */
function shown(c: CommandRecord): CommandRecord {
  return (c.type === 'wifi' || c.type === 'wifi_join') && 'password' in c.payload ? { ...c, payload: { ...c.payload, password: undefined } } : c
}

/** What was sent to a robot, newest first. Its own little fidgets are left out unless asked for: there are a lot of them. */
export function commandHistory(robotId: string, limit = 50, before?: number, fidgets = false, find = ''): CommandRecord[] {
  limit = Math.max(1, Math.min(1000, Math.floor(limit) || 50))
  const skip = fidgets ? '' : " AND source != 'quirk'"
  // Searching looks through everything that is kept, not just the last page.
  if (find) return (useDb().prepare(`SELECT * FROM commands WHERE robot_id = ? AND (summary LIKE ? ESCAPE '\\' OR type LIKE ? ESCAPE '\\')${skip} ORDER BY id DESC LIMIT ?`).all(robotId, like(find), like(find), limit) as unknown as CommandRow[]).map(commandRecord).map(shown)
  const rows = (
    before
      ? useDb().prepare(`SELECT * FROM commands WHERE robot_id = ? AND id < ?${skip} ORDER BY id DESC LIMIT ?`).all(robotId, before, limit)
      : useDb().prepare(`SELECT * FROM commands WHERE robot_id = ?${skip} ORDER BY id DESC LIMIT ?`).all(robotId, limit)
  ) as unknown as CommandRow[]
  return rows.map(commandRecord).map(shown)
}

// --- Conversations and events ----------------------------------------------------------------

export function saveConversation(robotId: string, heard: string, reply: string, expression: string | null, ms: number, kind = 'ai', trace?: TalkTrace): void {
  const { lastInsertRowid } = useDb()
    .prepare('INSERT INTO conversations (robot_id, heard, reply, expression, ms, kind, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(robotId, heard, reply, expression, ms, kind, now())
  noteGuestTalk(robotId, Number(lastInsertRowid))
  if (trace) keepTrace(Number(lastInsertRowid), trace)
  // (What an audience says during a demo is not your own use of it.)
  if (!demoForId(robotId).on) countTalk(robotId, kind, reply, ms)
  void fireHook('talk', { id: robotId, name: row(robotId)?.name ?? '' }, { heard, reply, kind })
  useDb().prepare('DELETE FROM conversations WHERE robot_id = ? AND id NOT IN (SELECT id FROM conversations WHERE robot_id = ? ORDER BY id DESC LIMIT 500)').run(robotId, robotId)
}

/** A reply that was cut short while it was being said: its line keeps only what was said. */
export function shortenConversation(robotId: string, heard: string, reply: string, said: string): void {
  useDb()
    .prepare('UPDATE conversations SET reply = ? WHERE id = (SELECT id FROM conversations WHERE robot_id = ? AND heard = ? AND reply = ? ORDER BY id DESC LIMIT 1)')
    .run(said, robotId, heard, reply)
}

const like = (text: string) => `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`

export function conversations(robotId: string, limit = 30, find = '', before = Number.MAX_SAFE_INTEGER): ConversationRecord[] {
  const rows = (find
    ? useDb().prepare("SELECT * FROM conversations WHERE robot_id = ? AND id < ? AND (heard LIKE ? ESCAPE '\\' OR reply LIKE ? ESCAPE '\\') ORDER BY id DESC LIMIT ?").all(robotId, before, like(find), like(find), limit)
    : useDb().prepare('SELECT * FROM conversations WHERE robot_id = ? AND id < ? ORDER BY id DESC LIMIT ?').all(robotId, before, limit)) as unknown as {
    id: number
    robot_id: string
    heard: string
    reply: string
    expression: string | null
    ms: number
    created_at: string
  }[]
  const why = tracesOf(rows.map((r) => r.id))
  return rows.map((r) => ({ id: r.id, robotId: r.robot_id, heard: r.heard, reply: r.reply, expression: r.expression, ms: r.ms, createdAt: r.created_at, why: why.get(r.id) }))
}

export function logEvent(robotId: string, type: string, detail?: string): void {
  useDb().prepare('INSERT INTO events (robot_id, type, detail, created_at) VALUES (?, ?, ?, ?)').run(robotId, type, detail ?? null, now())
  useDb().prepare("DELETE FROM events WHERE robot_id = ? AND id NOT IN (SELECT id FROM events WHERE robot_id = ? ORDER BY id DESC LIMIT 500)").run(robotId, robotId)
}
