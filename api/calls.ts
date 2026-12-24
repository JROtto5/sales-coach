import { randomUUID } from 'node:crypto'
import { json, redis, safely, signedIn } from './_lib.js'

const INDEX = 'calls:index'
const ID = /^[0-9a-f-]{36}$/
const num = (v: unknown, max: number) => typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(0, v)) : null
const guard = (f: (req: Request, id: string | null) => Promise<Response>) => safely(async req => {
  if (!signedIn(req)) return json({ error: 'Please sign in.' }, 401)
  const id = new URL(req.url).searchParams.get('id')
  return id !== null && !ID.test(id) ? json({ error: 'No such call.' }, 404) : f(req, id)
})

export const GET = guard(async (_req, id) => {
  if (id) {
    const [raw] = await redis(['GET', `call:${id}`])
    return raw ? json(JSON.parse(raw)) : json({ error: 'No such call.' }, 404)
  }
  const [rows] = await redis(['HVALS', INDEX])
  return json({ calls: (rows as string[]).map(r => JSON.parse(r)).sort((a, b) => b.startedAt.localeCompare(a.startedAt)) })
})

export const POST = guard(async req => {
  const text = await req.text()
  if (text.length > 900_000) return json({ error: 'That call is too long to save in one piece.' }, 413)
  let b: any
  try { b = JSON.parse(text) } catch { return json({ error: 'The call did not arrive in one piece. Try again.' }, 400) }
  if (!Array.isArray(b?.turns) || !b.turns.length || b.turns.length > 5000 || Number.isNaN(Date.parse(b.startedAt)) || typeof b.summary !== 'object') return json({ error: 'This call has nothing to save.' }, 400)
  const turns = b.turns.map((t: any, i: number) => ({ id: i + 1, who: t?.who === 'them' ? 'them' : 'you', text: String(t?.text ?? '').slice(0, 5000), start: num(t?.start, 86400) ?? 0, end: num(t?.end, 86400) ?? 0 }))
  // The browser picks the id, so pressing save twice cannot make two calls.
  const id = typeof b.id === 'string' && ID.test(b.id) ? b.id : randomUUID()
  const meta = { id, startedAt: new Date(b.startedAt).toISOString(), duration: num(b.duration, 86400) ?? 0, score: num(b.summary?.score, 100), talkPct: num(b.stats?.talkPct, 100), engine: String(b.engine ?? '').slice(0, 20), opening: turns[0].text.slice(0, 90) }
  await redis(['SET', `call:${id}`, JSON.stringify({ ...meta, turns, stats: b.stats, summary: b.summary, cards: Array.isArray(b.cards) ? b.cards.slice(0, 500) : [] })], ['HSET', INDEX, id, JSON.stringify(meta)])
  return json({ id }, 201)
})

export const DELETE = guard(async (_req, id) => {
  if (!id) return json({ error: 'No such call.' }, 404)
  await redis(['DEL', `call:${id}`], ['HDEL', INDEX, id])
  return json({ deleted: id })
})
