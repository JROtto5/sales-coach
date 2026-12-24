import { createHmac, timingSafeEqual } from 'node:crypto'

const env = (k: string) => { const v = process.env[k]; if (!v) throw new Error(`${k} is not set`); return v }

/** One or more Redis commands over Upstash's REST API. */
export async function redis(...cmds: (string | number)[][]): Promise<any[]> {
  const r = await fetch(`${env('KV_REST_API_URL')}/multi-exec`, { method: 'POST', headers: { Authorization: `Bearer ${env('KV_REST_API_TOKEN')}` }, body: JSON.stringify(cmds) })
  if (!r.ok) throw new Error(`database answered ${r.status}`)
  return (await r.json() as { result?: any; error?: string }[]).map(x => { if (x.error) throw new Error(`database: ${x.error}`); return x.result })
}

export const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store', ...headers } })

const sign = (s: string) => createHmac('sha256', env('SESSION_SECRET')).update(s).digest('base64url')
const same = (a: string, b: string) => { const x = Buffer.from(sign(a)), y = Buffer.from(sign(b)); return timingSafeEqual(x, y) }
const DAYS = 90
export const passcodeOk = (given: string) => same(given.trim().toLowerCase(), env('APP_PASSCODE').trim().toLowerCase())
// The passcode is part of what is signed, so changing it signs everyone out.
const seal = (exp: string) => sign(`session:${exp}:${env('APP_PASSCODE')}`)
export function newCookie() { const exp = String(Date.now() + DAYS * 864e5); return `sc=${exp}.${seal(exp)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${DAYS * 86400}` }
export const clearCookie = 'sc=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0'
export function signedIn(req: Request) {
  const [exp, mac] = (/(?:^|;\s*)sc=([^;]+)/.exec(req.headers.get('cookie') ?? '')?.[1] ?? '').split('.')
  return !!exp && !!mac && Number(exp) > Date.now() && same(mac, seal(exp))
}
/** Runs the handler, and turns a crash into a plain message without leaking details. */
export const safely = (f: (req: Request) => Promise<Response>) => async (req: Request) => {
  try { return await f(req) } catch (e) { console.error(e); return json({ error: 'Something went wrong on the server. Please try again.' }, 500) }
}
