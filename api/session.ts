import { clearCookie, json, newCookie, passcodeOk, redis, safely, signedIn } from './_lib.js'

export const GET = safely(async req => json({ signedIn: signedIn(req) }))
export const DELETE = safely(async () => json({ signedIn: false }, 200, { 'Set-Cookie': clearCookie }))
export const POST = safely(async req => {
  const { passcode } = await req.json().catch(() => ({})) as { passcode?: unknown }
  if (typeof passcode !== 'string' || passcode.length > 100) return json({ error: 'Type your passcode.' }, 400)
  // At most 10 tries in 15 minutes from one address, and 200 an hour from everywhere.
  const ip = req.headers.get('x-real-ip') ?? 'unknown', a = `try:${ip}`, b = 'try:all'
  const [mine, , all] = await redis(['INCR', a], ['EXPIRE', a, 900, 'NX'], ['INCR', b], ['EXPIRE', b, 3600, 'NX'])
  if (mine > 10 || all > 200) return json({ error: 'Too many tries. Wait 15 minutes, then try again.' }, 429)
  if (!passcodeOk(passcode)) return json({ error: 'That passcode is not right. Check it and try again.' }, 401)
  await redis(['DEL', a])
  return json({ signedIn: true }, 200, { 'Set-Cookie': newCookie() })
})
