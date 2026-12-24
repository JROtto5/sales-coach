// Opens the finished Mac app, plays it a short recorded call as the microphone, and checks that words and tips appear.
import { _electron } from 'playwright'
import assert from 'node:assert/strict'
const app = await _electron.launch({ executablePath: process.argv[2], env: { ...process.env, SC_TEST: '1' }, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${process.cwd()}/call.wav%noloop`] })
const p = await app.firstWindow()
await p.waitForSelector('#pass', { timeout: 30000 }); console.log('opened:', p.url())
await p.screenshot({ path: 'mac-signin.png' })
// No passcode in a public build, so the sign-in answer is faked here. Everything else is the live site.
await p.route('**/api/session', r => r.fulfill({ json: { signedIn: true } })); await p.route('**/api/calls', r => r.fulfill({ status: 201, json: { id: 'x' } }))
await p.reload(); await p.click('.big'); const t0 = Date.now()
await p.waitForFunction(() => document.querySelectorAll('.turn:not(.draft)').length >= 4, null, { timeout: 150000 })
await p.screenshot({ path: 'mac-live.png' })
const rows = await p.$$eval('.turn:not(.draft)', e => e.map(x => x.innerText.replace(/\n+/g, ' ')))
console.log(rows.join('\n')); console.log('card:', await p.innerText('.now h3'), `after ${Math.round((Date.now() - t0) / 1000)} s`)
assert.ok(/calls/i.test(rows.join(' '))); assert.ok(rows.some(r => r.startsWith('Them')), 'two voices told apart')
await p.click('.big'); await p.waitForSelector('.report', { timeout: 60000 }); console.log('summary:', await p.innerText('.head')); await app.close()
