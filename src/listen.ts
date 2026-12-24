// Two ways to turn talking into text:
//  - "private": a speech model that runs on this computer. One download, then no sound leaves the machine. The default on computers.
//  - "browser": the browser's own speech service (Chrome, Edge, Safari). Starts at once. The default on phones.
import type { Who } from './coach.ts'
import { fuller } from './words.ts'
import type { Engine } from './engine.ts'

export type { Engine }
export interface Heard { key: string; who: Who; text: string; start: number; end: number; final: boolean }
export interface Hooks {
  heard(h: Heard): void; drop(key: string): void; relabel(key: string, who: Who): void
  level(v: number): void; status(s: string): void; engine(e: Engine): void; fail(message: string): void
  switched(message: string): void
}
const Rec = (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition
export const phone = matchMedia('(hover: none) and (pointer: coarse)').matches
export const inApp = navigator.userAgent.includes('SalesCoachMac')
export const hasBrowserSpeech = !!Rec && !inApp
export const canShareSound = !!navigator.mediaDevices?.getDisplayMedia && !phone
const online = () => navigator.onLine
// Remembered once the model has loaded here, so the "first time" line shows only the first time.
const hadModel = () => { try { return !!localStorage.getItem('sc-model') } catch { return false } }
const keptModel = () => { try { localStorage.setItem('sc-model', '1') } catch { /* private window */ } }
const neither = 'Neither way of writing down words is working. Check your connection, then press Start again.'

export class Listener {
  private ctx?: AudioContext; private streams: MediaStream[] = []; private worker?: Worker; private rec?: any
  private t0 = 0; private off = false; private stopped?: () => void; private ring: Float32Array[] = []; private n = 0
  private base = 0; private ready = false; private pending: any[] = []
  private tried = new Set<Engine>(); private stall = 0      // ways of listening that have failed, and the download watch
  lost = false                                              // the speech model failed as the call was ending
  manual: Who | null = null
  engine: Engine
  private hooks: Hooks; private shareSound: boolean
  constructor(engine: Engine, shareSound: boolean, hooks: Hooks) { this.engine = engine; this.hooks = hooks; this.shareSound = shareSound }
  now = () => (performance.now() - this.t0) / 1000

  async start() {
    if (this.shareSound) this.engine = 'private'          // only the on-device engine can hear two lines at once
    let shared: MediaStream | undefined
    if (this.shareSound) {
      shared = await navigator.mediaDevices.getDisplayMedia({ video: { displaySurface: 'browser' }, audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }, selfBrowserSurface: 'exclude', systemAudio: 'include' } as DisplayMediaStreamOptions).catch((e: Error) => {
        // Closing the share window looks like a blocked microphone to the browser, so say what really happened.
        if (inApp) throw new Error('I could not hear this Mac’s sound. In System Settings, Privacy & Security, let Sales Coach record the screen and system audio, or untick the box.')
        if (e.name === 'NotAllowedError') throw new Error('No tab was shared. Press Start again, pick the tab with your call and leave “Also share tab audio” on. Or untick the box.')
        throw e
      })
      this.streams.push(shared)
      if (!shared.getAudioTracks().length) { this.release(); throw new Error('No sound was shared. Pick the tab with the call and turn on “Also share tab audio”.') }
    }
    // Phones give the microphone to one listener at a time, so there the browser's speech service gets it alone.
    const alone = this.engine === 'browser' && phone
    if (!alone) {
      const mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: !!shared, noiseSuppression: !!shared, autoGainControl: true, channelCount: 1 } })
      this.streams.push(mic)
      this.ctx = new AudioContext(); await this.ctx.resume()
      await this.ctx.audioWorklet.addModule('/tap.js')
      this.t0 = performance.now()
      this.tap(mic, 'mic'); if (shared) this.tap(new MediaStream(shared.getAudioTracks()), 'computer')
    } else this.t0 = performance.now()
    this.hooks.engine(this.engine)
    if (this.engine === 'browser') { if (!alone) this.boot(true); this.browser() } else this.boot(false)
  }

  private tap(stream: MediaStream, src: 'mic' | 'computer') {
    const node = new AudioWorkletNode(this.ctx!, 'tap', { numberOfOutputs: 0 })
    node.port.onmessage = ({ data }: { data: Float32Array }) => {
      if (this.off) return
      if (src === 'mic') { this.hooks.level(Math.sqrt(data.reduce((s, x) => s + x * x, 0) / data.length)); this.n++ }
      if (this.engine === 'private') this.send({ t: 'audio', src, pcm: data })
      else if (src === 'mic') { this.ring.push(data); if (this.ring.length > 950) this.ring.shift() }   // last 30 seconds, only to tell voices apart
    }
    this.ctx!.createMediaStreamSource(stream).connect(node)
  }

  private send(m: any) { if (this.ready || m.t === 'load' || m.t === 'split') this.worker?.postMessage(m, m.pcm ? [m.pcm.buffer] : []); else this.pending.push(m) }

  private boot(voiceOnly: boolean) {
    this.ready = false; this.pending = []
    const w = this.worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
    // A download that stops moving counts as a model that cannot load.
    const alive = () => { clearTimeout(this.stall); if (!voiceOnly) this.stall = window.setTimeout(() => { if (w === this.worker) this.broke(voiceOnly, 'nothing arrived for a minute') }, 60000) }
    const first = !hadModel()
    const getting = (mb = '') => this.hooks.status(this.off ? `Getting ready: your words are written down as soon as it is${mb}. Please keep this page open.`
      : first ? `Getting ready: about a minute, only the first time${mb}. You can start talking; your words show up when it is ready.` : `Getting the speech model ready${mb}`)
    if (!voiceOnly) getting()
    alive()
    w.onmessage = ({ data: m }) => {
      if (w !== this.worker) return
      if (m.t === 'progress') alive()
      if (m.t === 'progress' && !voiceOnly) getting(m.total > 5e7 ? ` (${Math.round(m.loaded / 1e6)} of ${Math.round(m.total / 1e6)} MB)` : '')   // small files come first, so the early total is not the real one
      else if (m.t === 'ready') { clearTimeout(this.stall); this.ready = true; for (const p of this.pending) this.send(p); this.pending = []; if (!voiceOnly) { keptModel(); this.hooks.status('') } }
      else if (m.t === 'interim' || m.t === 'final') this.hooks.heard({ key: `p${m.key}`, who: this.manual ?? m.who, text: m.text, start: m.start + this.base, end: m.end + this.base, final: m.t === 'final' })
      else if (m.t === 'drop') this.hooks.drop(`p${m.key}`)
      else if (m.t === 'who') this.hooks.relabel(m.id, m.who)
      else if (m.t === 'stopped') this.stopped?.()
      else if (m.t === 'error') this.broke(voiceOnly, m.message)
    }
    w.onerror = e => { if (w === this.worker) this.broke(voiceOnly, e.message) }
    this.send({ t: 'split', on: this.shareSound }); this.send({ t: 'load', voiceOnly })
  }
  private broke(voiceOnly: boolean, detail: string) {
    console.warn('speech worker:', detail)
    clearTimeout(this.stall); this.stopped?.()
    if (voiceOnly) { this.worker?.terminate(); this.worker = undefined; this.hooks.status('I can’t tell the voices apart on this computer. Tap a name to change who spoke.') }
    else if (this.off) this.lost = true
    else this.toBrowser()
  }

  /** The speech model here cannot load, or stopped working, so use the browser's speech service and say so. */
  private toBrowser() {
    this.tried.add('private')
    if (!hasBrowserSpeech) return this.hooks.fail(online() ? 'The speech model could not start on this computer. Check your connection, then press Start again.' : 'You are offline, and the speech model is not on this computer yet.')
    if (this.tried.has('browser')) return this.hooks.fail(neither)
    this.worker?.terminate(); this.worker = undefined; this.ready = false; this.pending = []
    this.engine = 'browser'
    if (this.shareSound) this.streams.shift()?.getTracks().forEach(t => t.stop())      // the browser's service cannot hear the shared tab
    // Phones give the microphone to one listener at a time, so let go of it first.
    if (phone) { this.streams.forEach(s => s.getTracks().forEach(t => t.stop())); this.streams = []; this.ctx?.close().catch(() => {}); this.ctx = undefined; this.hooks.level(0) }
    else this.boot(true)
    this.hooks.status(''); this.hooks.engine('browser')
    this.hooks.switched(`The speech model could not load, so your browser’s maker (Google, Apple or Microsoft) is turning the sound into text instead.${this.shareSound ? ' It hears only your microphone, not the other tab.' : ''} Words said before this message were not written down.`)
    try { this.browser() } catch { this.hooks.fail(neither) }
  }

  private browser() {
    const r = this.rec = new Rec(), count = (t: string) => t.split(/\s+/).length; let best = '', from = -1, seen = 0, started = performance.now(), id = 0
    r.lang = 'en-US'; r.continuous = true; r.interimResults = true
    const base = `b${Date.now()}-`
    r.onresult = (e: any) => {
      let soft = ''
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i]; let text: string = res[0].transcript.trim(); if (!text) continue
        if (from < 0) from = Math.max(0, this.now() - .6)
        if (!res.isFinal) { soft += (soft ? ' ' : '') + text; seen = this.now(); continue }
        if (i === e.results.length - 1) text = fuller(best, text)
        const end = Math.max(from + .4, seen > from ? seen : this.now() - .3), key = base + id++
        this.hooks.heard({ key, who: this.manual ?? this.guess, text: text[0].toUpperCase() + text.slice(1), start: from, end, final: true })
        if (this.manual === null) this.askWho(key, from, end)
        from = -1; soft = ''; best = ''
      }
      if (count(soft) > count(best) || (soft && !best)) best = soft
      if (soft) this.hooks.heard({ key: base + id, who: this.manual ?? this.guess, text: soft, start: from, end: this.now(), final: false })
    }
    r.onerror = (e: any) => {
      if (this.off || e.error === 'no-speech' || e.error === 'aborted') return
      if (e.error === 'not-allowed' && !this.streams.length) return this.hooks.fail('The microphone is blocked. Allow it in the address bar, then press Start again.')
      this.toPrivate()
    }
    r.onend = () => {
      if (this.off || this.engine !== 'browser') return
      if (performance.now() - started < 400) return this.toPrivate()
      started = performance.now(); try { r.start() } catch { this.toPrivate() }
    }
    r.start()
  }
  private guess: Who = 'you'
  private askWho(key: string, a: number, b: number) {
    if (!this.worker) return
    const first = this.n - this.ring.length, i = Math.max(0, Math.floor(a * 31.25) - first), j = Math.min(this.ring.length, Math.ceil((b + .2) * 31.25) - first)
    if (j - i < 22) return
    const pcm = new Float32Array((j - i) * 512); for (let k = i; k < j; k++) pcm.set(this.ring[k], (k - i) * 512)
    this.send({ t: 'who', id: key, pcm })
  }
  heardFrom(who: Who) { this.guess = who }

  /** The browser's speech service said no (offline, blocked, or not built in), so use the one on this computer. */
  private toPrivate() {
    if (this.engine === 'private' || this.off) return
    this.tried.add('browser')
    if (this.tried.has('private')) return this.hooks.fail(neither)
    if (!this.streams.length) return this.hooks.fail('This browser’s speech service did not answer. Check your connection, or pick “Most accurate (this computer)”.')
    this.engine = 'private'; this.hooks.engine('private')
    try { this.rec?.abort() } catch { /* already gone */ }
    this.worker?.terminate(); this.boot(false); this.base = (this.n - this.ring.length) * 512 / 16000
    for (const pcm of this.ring) this.send({ t: 'audio', src: 'mic', pcm }); this.ring = []
  }

  swap() { this.guess = this.guess === 'you' ? 'them' : 'you'; this.send({ t: 'swap' }) }

  async stop() {
    this.off = true
    if (this.engine === 'browser' && this.rec) await new Promise<void>(ok => { this.rec.onend = () => ok(); setTimeout(ok, 1500); try { this.rec.stop() } catch { ok() } })
    else if (this.worker) await new Promise<void>(ok => {          // waits for the model if it is still arriving
      let secs = 0; const limit = setInterval(() => { if (this.ready && ++secs >= 90) done() }, 1000), done = () => { clearInterval(limit); ok() }
      this.stopped = done; this.send({ t: 'stop' })
    })
    if (this.engine === 'browser' && this.worker) await new Promise(r => setTimeout(r, 700))   // the last voice label
    this.release()
  }
  private release() { this.off = true; clearTimeout(this.stall); this.streams.forEach(s => s.getTracks().forEach(t => t.stop())); this.ctx?.close().catch(() => {}); this.worker?.terminate(); this.worker = undefined; this.hooks.level(0) }
  abandon() { try { this.rec?.abort() } catch { /* fine */ } this.release() }
}
