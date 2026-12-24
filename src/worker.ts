// Speech to text and "who is talking", all on this computer. Nothing here sends sound anywhere.
import { AutoModel, AutoProcessor, AutoTokenizer, MoonshineForConditionalGeneration, Tensor, env } from '@huggingface/transformers'
import type { Who } from './coach.ts'

env.allowLocalModels = false
const wasm = env.backends.onnx.wasm!
wasm.wasmPaths = { mjs: new URL('/ort/ort-wasm-simd-threaded.asyncify.mjs', self.location.origin).href, wasm: new URL('/ort/ort-wasm-simd-threaded.asyncify.wasm', self.location.origin).href }
wasm.numThreads = self.crossOriginIsolated ? Math.min(4, Math.max(1, (navigator.hardwareConcurrency || 4) >> 1)) : 1

const STT = 'onnx-community/moonshine-base-ONNX', VAD = 'onnx-community/silero-vad', VOICE = 'onnx-community/wespeaker-voxceleb-resnet34-LM'
const SR = 16000, FRAME = 512
type Src = 'mic' | 'computer'
let vad: any, stt: any, sttProc: any, tok: any, voice: any, voiceProc: any

const files = new Map<string, [number, number]>()
const progress = (p: any) => {
  if (p.status !== 'progress' || !p.total) return
  files.set(p.name + p.file, [p.loaded, p.total])
  let a = 0, b = 0; for (const [x, y] of files.values()) { a += x; b += y }
  postMessage({ t: 'progress', loaded: a, total: b })
}
const loadVoice = async () => { voice ??= await AutoModel.from_pretrained(VOICE, { dtype: 'q8', device: 'wasm', progress_callback: progress }); voiceProc ??= await AutoProcessor.from_pretrained(VOICE, {}) }
const loadAll = async () => {
  await Promise.all([
    loadVoice(),
    (async () => { vad = await AutoModel.from_pretrained(VAD, { config: { model_type: 'custom' } as any, dtype: 'fp32', device: 'wasm', progress_callback: progress }) })(),
    (async () => { stt = await MoonshineForConditionalGeneration.from_pretrained(STT, { dtype: 'q8', device: 'wasm', progress_callback: progress }) })(),
    (async () => { sttProc = await AutoProcessor.from_pretrained(STT, {}); tok = await AutoTokenizer.from_pretrained(STT) })(),
  ])
}

// ---- who is talking: the first voice heard is You; a clearly different one is Them.
const voices: Partial<Record<Who, Float32Array>> = {}
let last: Who = 'you'
const unit = (v: Float32Array) => { const n = Math.hypot(...v) || 1; return v.map(x => x / n) }
const cos = (a: Float32Array, b: Float32Array) => a.reduce((s, x, i) => s + x * b[i], 0)
async function whoIs(pcm: Float32Array, learn: boolean): Promise<Who> {
  const sec = pcm.length / SR
  if (sec < .7) return last
  const out = await voice(await voiceProc(pcm.subarray(0, 8 * SR)))
  const e = unit(Float32Array.from((out.last_hidden_state ?? Object.values(out)[0] as any).data))
  if (!voices.you) { if (learn) voices.you = e; return last = 'you' }
  const y = cos(e, voices.you), m = voices.them ? cos(e, voices.them) : -1
  const who: Who = !voices.them ? (y < .4 && sec >= 1 ? 'them' : 'you') : Math.max(y, m) < .3 ? 'them' : y >= m ? 'you' : 'them'
  if (learn) {
    if (!voices[who]) voices[who] = e
    else if (sec > 1.5 && Math.max(y, m) > .5) voices[who] = unit(voices[who]!.map((x, i) => x * .8 + e[i] * .2))
    last = who
  }
  return who
}

async function hear(pcm: Float32Array): Promise<string> {
  const out = await stt.generate({ ...(await sttProc(pcm)), max_new_tokens: Math.max(6, Math.ceil(pcm.length / SR * 6.5)) })
  let s: string = tok.batch_decode(out, { skip_special_tokens: true })[0].trim()
  // A clip that ends mid-word can make the model stutter: "email email email", "a mobile app and a mobile app".
  s = s.replace(/\b(\w+)(?:[ ,]+\1\b){2,}/gi, '$1').replace(/\b((?:\w+ ){1,5}\w+)(?:,? (?:and )?\1\b)+(?=[.,?!]?$)/i, '$1')
  return /[a-z0-9]/i.test(s) ? s : ''
}

// ---- cutting the sound into sentences
class Line {
  frames: Float32Array[] = []; pre: Float32Array[] = []; energy: number[] = []
  on = false; quiet = 0; loud = 0; count = 0; start = 0; key = 0
  state = new Tensor('float32', new Float32Array(256), [2, 1, 128])
  lastTry = 0; who: Who | null = null
  src: Src
  constructor(src: Src) { this.src = src }
}
const lines: Record<Src, Line> = { mic: new Line('mic'), computer: new Line('computer') }
const sr = new Tensor('int64', BigInt64Array.from([BigInt(SR)]), [])
let split = false, nextKey = 1, cost = 600, busy = false
let queue: [Src, Float32Array][] = []
const join = (f: Float32Array[]) => { const o = new Float32Array(f.length * FRAME); f.forEach((x, i) => o.set(x, i * FRAME)); return o }

async function finish(l: Line, take = l.frames.length) {
  const cut = l.frames.slice(0, take), pcm = join(cut), enough = l.loud * FRAME / SR >= .25
  const start = l.start, end = start + pcm.length / SR, key = l.key
  l.frames = l.frames.slice(take); l.energy = l.energy.slice(take); l.start = end; l.key = nextKey++; l.lastTry = 0; l.loud = l.frames.length; l.who = null
  if (!enough) return postMessage({ t: 'drop', key })
  const text = await hear(pcm)
  if (!text) return postMessage({ t: 'drop', key })
  const who = split ? (l.src === 'mic' ? 'you' : 'them') : await whoIs(pcm, true)
  postMessage({ t: 'final', key, who, text, start, end: end - l.quiet * FRAME / SR })
}

async function frame(src: Src, pcm: Float32Array) {
  const l = lines[src]; l.count++
  const r = await vad({ input: new Tensor('float32', pcm, [1, FRAME]), sr, state: l.state })
  l.state = r.stateN
  const p = r.output.data[0] as number, speech = p > (l.on ? .25 : .45)
  if (!l.on) {
    l.pre.push(pcm); if (l.pre.length > 9) l.pre.shift()
    if (!speech) return
    l.on = true; l.frames = l.pre; l.pre = []; l.energy = l.frames.map(() => 0); l.quiet = 0; l.loud = 1; l.key = nextKey++; l.lastTry = 0; l.who = null
    l.start = (l.count - l.frames.length) * FRAME / SR
    return
  }
  l.frames.push(pcm); l.energy.push(Math.sqrt(pcm.reduce((s, x) => s + x * x, 0) / FRAME))
  if (speech) { l.quiet = 0; l.loud++ } else l.quiet++
  if (l.quiet >= 15) { await finish(l); l.on = false; l.frames = []; return }          // about half a second of quiet
  if (l.frames.length >= 375) {                                                        // 12 seconds: cut at the quietest spot of the last four
    let best = l.frames.length - 1, low = Infinity
    for (let i = l.frames.length - 125; i < l.frames.length - 6; i++) { const e = l.energy[i - 1] + l.energy[i] + l.energy[i + 1]; if (e < low) { low = e; best = i } }
    await finish(l, best)
  }
}

async function pump() {
  if (busy) return
  busy = true
  try {
    while (queue.length) {
      const [s, f] = queue.shift()!
      await frame(s, f)
      if (queue.length) continue
      // Caught up: show the words so far.
      const l = lines[s], now = performance.now()
      if (l.on && l.loud > 14 && now - l.lastTry > Math.max(700, cost * 1.3)) {
        const pcm = join(l.frames), key = l.key
        if (!split && !l.who && pcm.length > SR) l.who = await whoIs(pcm, false)
        const text = await hear(pcm)
        l.lastTry = performance.now(); cost = l.lastTry - now
        if (text) postMessage({ t: 'interim', key, who: split ? (s === 'mic' ? 'you' : 'them') : l.who ?? last, text, start: l.start, end: l.start + pcm.length / SR })
      }
    }
  } finally { busy = false }
}

onmessage = async ({ data: m }) => {
  try {
    if (m.t === 'load') { await (m.voiceOnly ? loadVoice() : loadAll()); postMessage({ t: 'ready' }) }
    else if (m.t === 'split') split = m.on
    else if (m.t === 'audio') { queue.push([m.src, m.pcm]); await pump() }
    else if (m.t === 'who') postMessage({ t: 'who', id: m.id, who: await whoIs(m.pcm, true) })
    else if (m.t === 'swap') { [voices.you, voices.them] = [voices.them, voices.you]; last = last === 'you' ? 'them' : 'you' }
    else if (m.t === 'stop') {
      while (busy || queue.length) { await pump(); await new Promise(r => setTimeout(r, 20)) }
      busy = true
      for (const l of Object.values(lines)) if (l.on) await finish(l)
      postMessage({ t: 'stopped' })
    }
  } catch (e) { postMessage({ t: 'error', message: String((e as Error)?.message ?? e) }) }
}
