// The sandbox is off in this test only: it stops Chromium from reading the sound file that stands in for a microphone.
// Opens the finished Mac app, plays it a short recorded call as the microphone, and checks that words and tips appear.
import { _electron } from 'playwright'
import assert from 'node:assert/strict'
const app = await _electron.launch({ executablePath: process.argv[2], env: { ...process.env, SC_TEST: '1' }, args: [...process.argv.slice(3), '--no-sandbox', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${process.cwd()}/call.wav%noloop`] })
const p = await app.firstWindow()
p.on('console', m => { if (m.type() !== 'log') console.log('  console', m.type(), m.text().slice(0, 300)) }); p.on('pageerror', e => console.log('  page error', e.message))
await p.waitForSelector('#pass', { timeout: 30000 }); console.log('opened:', p.url())
await p.screenshot({ path: 'mac-signin.png' })
// No passcode in a public build, so the sign-in answer is faked here. Everything else is the live site.
await p.route('**/api/session', r => r.fulfill({ json: { signedIn: true } })); await p.route('**/api/calls', r => r.fulfill({ status: 201, json: { id: 'x' } }))
await p.reload(); await p.click('.big'); const t0 = Date.now()
await p.evaluate(() => { window.peak = 0; setInterval(() => { const m = document.querySelector('.meter i'); if (m) peak = Math.max(peak, parseFloat(m.style.transform.slice(7)) || 0) }, 50) })
setTimeout(async () => console.log('loudest sound the app heard in 15 s (0 to 1):', await p.evaluate(() => peak).catch(() => '?')), 15000).unref()
await p.waitForFunction(() => document.querySelectorAll('.turn:not(.draft)').length >= 4, null, { timeout: 100000 }).catch(async e => { console.log('page says:', (await p.innerText('body')).replace(/\n+/g, ' | ').slice(0, 900)); await p.screenshot({ path: 'mac-failed.png' }); throw e })
await p.screenshot({ path: 'mac-live.png' })
const rows = await p.$$eval('.turn:not(.draft)', e => e.map(x => x.innerText.replace(/\n+/g, ' ')))
console.log(rows.join('\n')); console.log('card:', await p.innerText('.now h3'), `after ${Math.round((Date.now() - t0) / 1000)} s`)
assert.ok(/calls/i.test(rows.join(' '))); assert.ok(rows.some(r => r.startsWith('Them')), 'two voices told apart')
await p.click('.big'); await p.waitForSelector('.report', { timeout: 60000 }); console.log('summary:', await p.innerText('.head')); await app.close()
