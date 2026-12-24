import './style.css'
import { pickEngine } from './engine.ts'
import { measure, nextCard, summarize, urgentCard, type Card, type Stats, type Summary, type Turn, type Who } from './coach.ts'
import { Listener, canShareSound, hasBrowserSpeech, phone, inApp, type Engine, type Heard } from './listen.ts'

type Kid = Node | string | null | undefined | false
type Props = Record<string, any>
function h(tag: string, props: Props = {}, ...kids: (Kid | Kid[])[]): HTMLElement {
  const [name, ...cls] = tag.split('.'), el = document.createElement(name)
  if (cls.length) el.className = cls.join(' ')
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else if (k === 'style') el.style.cssText = v; else if (k in el && k !== 'list' && typeof v !== 'string') (el as any)[k] = v; else el.setAttribute(k, String(v))
  }
  el.append(...kids.flat().filter((x): x is Node | string => !!x || x === ''))
  return el
}
const $app = document.getElementById('app')!, $toast = document.getElementById('toast')!
const clock = (s: number) => { s = Math.max(0, Math.round(s)); const m = Math.floor(s / 60); return m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}` : `${m}:${String(s % 60).padStart(2, '0')}` }
const when = (iso: string) => new Date(iso).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
const store = { get: (k: string) => { try { return localStorage.getItem(k) } catch { return null } }, set: (k: string, v: string | null) => { try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v) } catch { /* private window */ } } }
let toastTimer = 0
function toast(text: string, action?: { label: string; run(): void }, stay = false) {
  clearTimeout(toastTimer)
  $toast.replaceChildren(h('div.toast', {}, h('span', {}, text), action && h('button.quiet', { onclick: () => { $toast.replaceChildren(); action.run() } }, action.label), stay && h('button.quiet', { 'aria-label': 'Close', onclick: () => $toast.replaceChildren() }, '✕')))
  if (!stay) toastTimer = window.setTimeout(() => $toast.replaceChildren(), 6000)
}
class SignedOut extends Error {}
async function api(path: string, init?: RequestInit): Promise<any> {
  let r: Response
  try { r = await fetch(path, { ...init, headers: init?.body ? { 'Content-Type': 'application/json' } : undefined }) } catch { throw new Error('No connection. Check your internet and try again.') }
  const body = await r.json().catch(() => ({}))
  if (r.status === 401 && !path.startsWith('/api/session')) { signIn(); throw new SignedOut('Please sign in again.') }
  if (!r.ok) throw new Error(body.error ?? 'That did not work. Please try again.')
  return body
}

// ---------------------------------------------------------------- frame
let leave: (() => boolean) | null = null    // asks before leaving a running call
function themeButton() {
  const dark = () => (document.documentElement.dataset.theme ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')) === 'dark'
  const b = h('button.quiet', { onclick: () => { const t = dark() ? 'light' : 'dark'; document.documentElement.dataset.theme = t; store.set('sc-theme', t); b.textContent = dark() ? 'Light' : 'Dark' } }, dark() ? 'Light' : 'Dark')
  return b
}
const mark = () => h('span.mark', {}, h('img', { src: '/icon.svg', alt: '', width: 28, height: 28 }), 'Sales Coach')
function shell(active: 'live' | 'history', ...body: Kid[]) {
  // "Live call" during a call stays put (it used to offer to throw the call away). After a call the address has not changed, so open the new page here.
  const toLive = (e: MouseEvent) => {
    if (e.metaKey || e.ctrlKey) return
    e.preventDefault()
    if (document.body.classList.contains('oncall')) return
    if (location.hash && location.hash !== '#/') location.hash = '#/'; else if ($app.querySelector('.report')) livePage()
  }
  const tab = (id: 'live' | 'history', label: string) => h('a', { href: `#/${id === 'live' ? '' : id}`, 'aria-current': active === id ? 'page' : null, onclick: id === 'live' ? toLive : null }, label)
  $app.replaceChildren(
    h('header.bar', {}, mark(), h('nav', {}, tab('live', 'Live call'), tab('history', 'History')), h('div.right', {}, themeButton(),
      h('button.quiet', { onclick: async () => { if (leave && !leave()) return; leave = null; await api('/api/session', { method: 'DELETE' }).catch(() => {}); location.hash = ''; signIn() } }, 'Sign out'))),
    h('main', {}, ...body))
}

function signIn() {
  leave = null
  const input = h('input', { type: 'password', id: 'pass', autocomplete: 'current-password', autocapitalize: 'none', spellcheck: 'false', placeholder: 'Your passcode', required: true }) as HTMLInputElement
  const err = h('p.err', { role: 'alert' }), go = h('button.main', { type: 'submit' }, 'Sign in') as HTMLButtonElement
  $app.replaceChildren(h('div.door', {}, h('form.panel.lit', { onsubmit: async (e: Event) => {
    e.preventDefault(); err.textContent = ''; go.disabled = true
    try { await api('/api/session', { method: 'POST', body: JSON.stringify({ passcode: input.value }) }); route() } catch (x) { err.textContent = (x as Error).message; input.select() } finally { go.disabled = false }
  } }, mark(), h('h1', {}, 'Your calls, coached live'), h('p.sub', {}, 'It writes down what you say and helps you sell while you talk.'), h('label', { for: 'pass' }, 'Passcode'), input, err, go, h('p.foot', {}, 'Happy Christmas.'))))
  input.focus()
}

// ---------------------------------------------------------------- live call
interface Live { turns: Turn[]; cards: Card[]; soft: Map<string, Turn>; startedAt: string; engine: string }
const CARD_EVERY = 30
let sampleCode: typeof import('./sample.ts') | null = null

function livePage() {
  let call: Live | null = null, ear: Listener | null = null, sample = 0, base = 0, lastCard = 0, tick = 0, id = 1, wake: any, busy = false
  let engine: Engine = pickEngine(store.get('sc-engine'), { browserSpeech: hasBrowserSpeech, phone }), share = false
  const keys = new Map<string, Turn>()

  const list = h('div.turns', { 'aria-live': 'off' }), empty = h('div.empty')
  const scroller = h('div.scroll', {}, empty, list), time = h('span.time', {}, '0:00'), meter = h('i'), note = h('p.status', { role: 'status' })
  const start = h('button.main.big', { onclick: () => begin() }, 'Start') as HTMLButtonElement
  const you = h('button', { onclick: () => pick('you') }, 'You'), them = h('button', { onclick: () => pick('them') }, 'Them'), auto = h('button', { onclick: () => pick(null) }, 'Auto')
  const whoRow = h('div.seg.who', { role: 'group', 'aria-label': 'Who is talking' }, auto, you, them)
  const swap = h('button.quiet.swap', { title: 'Use this if You and Them are the wrong way round', onclick: () => { ear?.swap(); call?.turns.forEach(t => t.who = t.who === 'you' ? 'them' : 'you'); draw(true); paint() } }, 'Swap names')
  const eng = h('select', { id: 'engine', onchange: () => { engine = eng.value as Engine; store.set('sc-engine', engine); hint() } }, hasBrowserSpeech && h('option', { value: 'browser' }, 'Browser speech (fast start)'), h('option', { value: 'private' }, 'On this computer (private)')) as HTMLSelectElement
  eng.value = engine
  const shareBox = h('input', { type: 'checkbox', onchange: () => { share = shareBox.checked; eng.disabled = share; eng.value = share ? 'private' : engine; hint() } }) as HTMLInputElement
  const setup = h('div.setup', {}, h('label.pick', { for: 'engine' }, h('span', {}, 'Listen with'), eng), canShareSound && h('label.check', {}, shareBox, inApp ? 'Also hear the call from this Mac' : 'Also hear a call in another tab'))
  const card = h('section.now.lit', { 'aria-live': 'polite' }), stats = h('section.panel.stats'), signals = h('section.panel.signals'), earlier = h('section.earlier')

  function hint() {
    note.classList.remove('getting')
    note.textContent = share && inApp ? 'You are the microphone. They are the sound your Mac plays. Wear a headset for the cleanest split.'
      : share ? 'Press Start, then pick the tab with your call and leave “Also share tab audio” on. Wear a headset for the cleanest split.'
      : engine === 'browser' ? 'Your browser’s maker (Google, Apple or Microsoft) turns the sound into text.' : 'Sound stays on this computer. The first start downloads about 75 MB.'
  }
  function pick(w: Who | null) {
    if (ear) { ear.manual = w; if (w) ear.heardFrom(w) }
    for (const [b, v] of [[auto, null], [you, 'you'], [them, 'them']] as const) b.setAttribute('aria-pressed', String(v === w))
  }

  function draw(all = false) {
    if (!call) return
    const near = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 90
    if (all) list.replaceChildren()
    const rows = [...call.turns, ...call.soft.values()].sort((a, b) => a.start - b.start), have = new Map([...list.children].map(e => [(e as HTMLElement).dataset.id, e as HTMLElement]))
    let prev: Turn | undefined
    rows.forEach((t, i) => {
      const soft = !call!.turns.includes(t); let el = have.get(String(t.id))
      if (!el) el = turnRow(t, () => { t.who = t.who === 'you' ? 'them' : 'you'; draw(true); paint() })
      have.delete(String(t.id))
      el.className = `turn ${t.who}${soft ? ' draft' : ''}${prev?.who === t.who ? ' same' : ''}`
      el.querySelector('.name')!.textContent = t.who === 'you' ? 'You' : 'Them'; el.querySelector('p')!.textContent = t.text
      if (list.children[i] !== el) list.insertBefore(el, list.children[i] ?? null)
      prev = t
    })
    have.forEach(e => e.remove())
    if (near) scroller.scrollTop = scroller.scrollHeight
  }

  const elapsed = () => sample ? base : ear ? ear.now() : 0
  function heard(x: Heard) {
    if (!call) return
    const t = keys.get(x.key) ?? { id: id++, who: x.who, text: '', start: x.start, end: x.end }
    keys.set(x.key, t); Object.assign(t, { who: x.who, text: x.text, start: x.start, end: Math.max(x.end, x.start + .3) })
    if (x.final) { call.soft.delete(x.key); if (!call.turns.includes(t)) call.turns.push(t); keep() } else call.soft.set(x.key, t)
    draw(); if (x.final) paint()
  }
  const keep = () => { if (call && !sample) store.set('sc-draft', JSON.stringify({ startedAt: call.startedAt, engine: call.engine, turns: call.turns, cards: call.cards, duration: elapsed() })) }

  function show(c: Card) {
    if (!call) return
    call.cards.push(c); card.replaceChildren(...cardBody(c)); card.dataset.tone = c.tone; card.classList.remove('in'); void card.offsetWidth; card.classList.add('in')
    const old = call.cards.slice(0, -1).reverse().slice(0, 6)
    earlier.replaceChildren(...(old.length ? [h('h2', {}, 'Earlier tips'), ...old.map(o => h('div.old', {}, h('span', {}, clock(o.at)), o.title))] : []))
  }
  function paint() {
    if (!call) return
    const now = elapsed(), s = measure([...call.turns, ...call.soft.values()], now)
    stats.replaceChildren(...statBody(s)); signals.replaceChildren(...signalBody(s)); time.textContent = clock(now)
    const urgent = urgentCard(s, call.cards, now)
    if (urgent) { show(urgent); lastCard = now } else if (now - lastCard >= CARD_EVERY || (!call.cards.length && now > 6)) { show(nextCard(s, call.cards, now)); lastCard = now }
  }

  function run(on: boolean) {
    document.body.classList.toggle('oncall', on); start.textContent = on ? 'End call' : 'Start'; start.classList.toggle('stop', on)
    setup.hidden = on; whoRow.hidden = !on || !!sample; swap.hidden = !on || !!sample; empty.hidden = on
    clearInterval(tick); if (on) tick = window.setInterval(paint, 500)
    leave = on && !sample ? () => { if (!confirm('This call is still running. Leave without saving it?')) return false; ear?.abandon(); stopAll(); return true } : on ? () => { stopAll(); return true } : null
    onbeforeunload = on && !sample ? e => e.preventDefault() : null
  }
  function stopAll() { clearInterval(tick); clearTimeout(sample); sample = 0; ear = null; wake?.release?.().catch(() => {}); wake = null; onbeforeunload = null; document.body.classList.remove('oncall') }

  async function begin() {
    if (busy) return
    if (call) return finish()
    busy = true; start.disabled = true
    call = { turns: [], cards: [], soft: new Map(), startedAt: new Date().toISOString(), engine }; lastCard = 0; keys.clear(); id = 1
    ear = new Listener(engine, share, {
      heard, drop: k => { const t = call?.soft.get(k); if (t) { call!.soft.delete(k); draw() } },
      relabel: (k, w) => { const t = keys.get(k); if (t && ear?.manual === null) { t.who = w; draw(); paint() } },
      level: v => meter.style.transform = `scaleX(${Math.min(1, v * 9).toFixed(2)})`,
      status: s => { note.textContent = s; note.classList.toggle('getting', s.startsWith('Getting ready')) }, engine: e => { if (call) call.engine = e; const tapOnly = phone && e === 'browser'; auto.hidden = tapOnly; pick(tapOnly ? 'you' : null); if (e === 'private' && engine === 'browser' && !share) toast('The browser’s speech service did not answer, so I am listening on this computer instead.') },
      switched: m => { call?.soft.forEach(t => call!.turns.push(t)); call?.soft.clear(); draw(); toast(m, undefined, true) },   // keep the words already on screen
      fail: m => { ear?.abandon(); const had = call!.turns.length; if (had) finish(); else { stopAll(); call = null; run(false); hint() } toast(m, undefined, true) },
    })
    note.textContent = ''
    try { await ear.start(); run(true); intro(); paint(); wake = await (navigator as any).wakeLock?.request('screen').catch(() => null) }
    catch (e) {
      ear?.abandon(); stopAll(); call = null; run(false); hint()
      const n = (e as Error).name
      toast(n === 'NotAllowedError' ? (inApp ? 'I need the microphone. Turn on Sales Coach in System Settings, Privacy & Security, Microphone, then press Start.' : 'I need the microphone. Allow it for this site (the icon in the address bar), then press Start. On a Mac, also check System Settings, Privacy & Security, Microphone.') : n === 'NotFoundError' ? 'No microphone found. Plug one in and press Start.' : (e as Error).message, undefined, true)
    } finally { busy = false; start.disabled = false }
  }
  function intro() {
    card.dataset.tone = 'tip'; card.replaceChildren(h('span.kick', {}, 'Coach'), h('h3', {}, 'Listening'), h('p', {}, sample ? 'This is a made-up call, played fast.' : ear?.manual ? 'Tap You or Them as the talk goes back and forth. Your first tip comes in a few seconds.' : 'Your first tip comes in a few seconds. Say hello first, so I learn which voice is yours.')); earlier.replaceChildren()
  }
  async function finish() {
    if (!call || busy) return
    if (sample) { const c = call; stopAll(); return result({ turns: c.turns, cards: c.cards, duration: base, startedAt: c.startedAt, engine: 'sample' }, false) }
    busy = true; start.disabled = true; note.textContent = 'Writing down the last words'
    const duration = elapsed(); clearInterval(tick); await ear?.stop(); keep()
    const c = call, lost = ear?.lost; stopAll(); busy = false
    if (!c.turns.length) { store.set('sc-draft', null); call = null; start.disabled = false; run(false); list.replaceChildren(); hint(); return toast(lost ? 'The speech model could not load, so this call was not written down. Press Start to try again.' : 'I did not hear any words. Check the microphone and try again.', undefined, lost) }
    result({ turns: c.turns.sort((a, b) => a.start - b.start), cards: c.cards, duration, startedAt: c.startedAt, engine: c.engine }, true)
  }
  async function playSample() {
    sampleCode ??= await import('./sample.ts')
    const { SAMPLE, SAMPLE_LENGTH } = sampleCode, SPEED = 4
    call = { turns: [], cards: [], soft: new Map(), startedAt: new Date().toISOString(), engine: 'sample' }; lastCard = 0; base = 0; id = 1; keys.clear(); sample = 1; run(true); intro(); note.textContent = 'Sample call. Nothing is being recorded.'
    const t0 = performance.now(), step = () => {
      if (!sample) return
      base = (performance.now() - t0) / 1000 * SPEED
      for (const t of SAMPLE) {
        if (base < t.start || call!.turns.some(x => x.start === t.start)) continue
        const f = Math.min(1, (base - t.start) / (t.end - t.start)), w = t.text.split(' ')
        heard({ key: `s${t.id}`, who: t.who, text: w.slice(0, Math.max(1, Math.ceil(w.length * f))).join(' '), start: t.start, end: Math.min(base, t.end), final: f === 1 })
      }
      if (base > SAMPLE_LENGTH + 2) finish(); else sample = window.setTimeout(step, 90)
    }
    step()
  }

  empty.append(h('h1', {}, 'Ready when you are'), h('p', {}, 'Press Start, put your call on speaker or just talk, and the words show up here.'), h('button.soft', { onclick: playSample }, 'Play a sample call'), h('p.small', {}, 'Tell the other person you are writing the call down. Some places require it.'))
  stats.append(...statBody(measure([], 0))); signals.append(...signalBody(measure([], 0)))
  card.dataset.tone = 'tip'; card.append(h('span.kick', {}, 'Coach'), h('h3', {}, 'Tips land here while you talk'), h('p', {}, 'A new one about every 30 seconds, and right away when they push back.'))
  shell('live', h('div.live', {}, h('section.stage', {}, scroller, h('div.dock', {}, h('div.row', {}, start, time, h('div.meter', { 'aria-hidden': 'true' }, meter), whoRow, swap, setup), note)), h('aside.coach', {}, card, stats, signals, earlier)))
  run(false); hint(); offerDraft()
}

function turnRow(t: Turn, flip?: () => void) {
  return h('div.turn', { 'data-id': t.id }, h('div.who', {}, flip ? h('button.name', { title: 'Wrong person? Tap to change', onclick: flip }) : h('span.name', {}, t.who === 'you' ? 'You' : 'Them'), h('span.at', {}, clock(t.start))), h('p', {}, t.text))
}
const cardBody = (c: Card) => [h('span.kick', {}, { fix: 'Try this', good: 'Nice', alert: 'Heads up', tip: 'Coach' }[c.tone], h('b', {}, clock(c.at))), h('h3', {}, c.title), h('p', {}, c.why), c.say ? h('blockquote', {}, c.say) : null].filter(Boolean) as Node[]
function statBody(s: Stats) {
  const p = s.talkPct, pace = s.recentWpm ?? s.wpm
  const cell = (label: string, value: string, sub: string, warn = false) => h(`div.cell${warn ? '.warn' : ''}`, {}, h('span', {}, label), h('strong', {}, value), h('small', {}, sub))
  return [h('div.ratio', {}, h('div.ends', {}, h('span', {}, 'You ', h('strong', {}, p === null ? '–' : `${p}%`)), h('span', {}, 'Them ', h('strong', {}, p === null ? '–' : `${100 - p}%`))),
    h('div.track', { role: 'img', 'aria-label': p === null ? 'Talk and listen: waiting for both voices' : `You talked ${p} percent` }, h('i', { style: `width:${p ?? 50}%`, class: p === null ? 'idle' : '' })), h('small', {}, p === null ? 'Fills in once both of you have talked' : p > 65 ? 'You are doing most of the talking' : p < 25 ? 'They are doing most of the talking' : 'Good balance')),
  h('div.cells', {}, cell('Pace', pace === null ? '–' : String(pace), 'words a minute', pace !== null && (pace > 185 || pace < 105)),
    cell('Questions', String(s.questions), `${s.openQuestions} open`), cell('Fillers', String(s.fillers), s.fillerTop[0] ? `mostly “${s.fillerTop[0][0]}”` : 'um, you know …', s.fillersPerMin > 4 && s.fillers > 2),
    cell('Longest talk', clock(s.longest), 'without a break', s.longest >= 45))]
}
function signalBody(s: Stats, over = false) {
  return [h('h2', {}, 'Objections and next steps'), ...(s.signals.length ? s.signals.slice().reverse().map(x => h(`div.sig.${x.kind}`, {}, h('span.tag', {}, x.topic), h('q', {}, x.quote), h('small', {}, clock(x.at)))) : [h('p.none', {}, over ? 'None heard.' : 'None heard yet.')])]
}

// ---------------------------------------------------------------- after the call
interface Saved { id?: string; turns: Turn[]; cards: Card[]; duration: number; startedAt: string; engine: string; stats?: Stats; summary?: Summary }
const uuid = () => crypto.randomUUID()
function report(c: Saved, top: Kid) {
  const stats = c.stats ?? measure(c.turns, c.duration), sum = c.summary ?? summarize(c.turns, c.duration)
  return h('div.report', {}, top,
    h('section.panel.lit.head', {}, h('div.score', { 'data-none': sum.score === null ? '' : null }, h('strong', {}, sum.score === null ? '–' : String(sum.score)), h('span', {}, 'out of 100')), h('div', {}, h('h1', {}, sum.score === null ? 'Not enough to score' : sum.score >= 80 ? 'Strong call' : sum.score >= 60 ? 'Good base to build on' : 'Plenty to work with'), h('p', {}, `${when(c.startedAt)}, ${clock(c.duration)} long.`, sum.note ? ` ${sum.note}` : ''))),
    sum.better.length > 0 && h('section', {}, h('h2', {}, '3 things to do better'), h('ol.better', {}, ...sum.better.map(t => h('li.panel', {}, h('h3', {}, t.title), h('p', {}, t.why), h('p.how', {}, t.how))))),
    h('div.two', {}, sum.well.length > 0 && h('section.panel', {}, h('h2', {}, 'What went well'), h('ul.well', {}, ...sum.well.map(w => h('li', {}, w)))),
      sum.parts.length > 0 && h('section.panel', {}, h('h2', {}, 'How the score adds up'), ...sum.parts.map(p => h('div.part', {}, h('span', {}, p.label), h('b', {}, `${p.points} of ${p.max}`), h('div.track', { 'aria-hidden': 'true' }, h('i', { style: `width:${100 * p.points / p.max}%` })), h('small', {}, p.detail))))),
    h('section.panel', {}, ...signalBody(stats, true)),
    h('details.panel', {}, h('summary', {}, `Transcript, ${c.turns.length} ${c.turns.length === 1 ? 'line' : 'lines'}`), h('div.turns', {}, ...c.turns.map((t, i) => { const r = turnRow(t); r.className = `turn ${t.who}${c.turns[i - 1]?.who === t.who ? ' same' : ''}`; return r }))),
    h('p.foot', {}, 'The coach follows fixed rules, not an AI model, so the same call always gets the same score.'))
}
async function save(c: Saved) {
  c.id ??= uuid(); c.stats = measure(c.turns, c.duration); c.summary = summarize(c.turns, c.duration)
  await api('/api/calls', { method: 'POST', body: JSON.stringify(c) }); store.set('sc-draft', null)
}
function result(c: Saved, keep: boolean) {
  leave = null
  const state = h('span', { role: 'status' }), again = h('button.main', { onclick: () => livePage() }, 'New call')
  const attempt = async () => {
    state.textContent = 'Saving'
    try { await save(c); state.textContent = 'Saved to History' }
    catch (e) { if (e instanceof SignedOut) return; state.replaceChildren(`Not saved yet. ${(e as Error).message} `, h('button.soft', { onclick: attempt }, 'Try again')) }
  }
  shell('live', report(c, h('div.tools', {}, again, state)))
  if (keep) attempt(); else state.textContent = 'Sample call, not saved'
  scrollTo(0, 0)
}
function offerDraft() {
  try {
    const d = JSON.parse(store.get('sc-draft') ?? 'null') as Saved | null
    if (d?.turns?.length) toast(`A call from ${when(d.startedAt)} was cut off before it was saved.`, { label: 'Open and save it', run: () => result(d, true) }, true)
  } catch { store.set('sc-draft', null) }
}

// ---------------------------------------------------------------- history
async function historyPage() {
  const box = h('div.report', {}, h('h1.title', {}, 'History'), h('p.sub', {}, 'Loading your calls'))
  shell('history', box)
  try {
    const { calls } = await api('/api/calls') as { calls: { id: string; startedAt: string; duration: number; score: number | null; talkPct: number | null; opening: string }[] }
    if (location.hash !== '#/history') return
    box.replaceChildren(h('h1.title', {}, 'History'), h('p.sub', {}, calls.length ? `${calls.length} saved ${calls.length === 1 ? 'call' : 'calls'}, newest first.` : 'No calls yet. Finish a live call and it is saved here by itself.'),
      h('div.rows', {}, ...calls.map(c => h('a.panel.callrow', { href: `#/call/${c.id}` }, h('b.chip', {}, c.score === null ? '–' : String(c.score)), h('div', {}, h('strong', {}, when(c.startedAt)), h('p', {}, c.opening)), h('div.meta', {}, h('span', {}, clock(c.duration)), h('span', {}, c.talkPct === null ? 'one voice' : `you ${c.talkPct}%`))))))
  } catch (e) { if (!(e instanceof SignedOut)) box.replaceChildren(h('h1.title', {}, 'History'), h('p.err', {}, (e as Error).message), h('button.soft', { onclick: historyPage }, 'Try again')) }
}
async function callPage(id: string) {
  shell('history', h('div.report', {}, h('p.sub', {}, 'Loading the call')))
  try {
    const c = await api(`/api/calls?id=${encodeURIComponent(id)}`) as Saved
    if (location.hash !== `#/call/${id}`) return
    shell('history', report(c, h('div.tools', {}, h('a.soft', { href: '#/history' }, 'All calls'),
      h('button.soft', { onclick: () => { const a = h('a', { href: URL.createObjectURL(new Blob([c.turns.map(t => `[${clock(t.start)}] ${t.who === 'you' ? 'You' : 'Them'}: ${t.text}`).join('\n')], { type: 'text/plain' })), download: `call-${c.startedAt.slice(0, 16).replace(/[T:]/g, '-')}.txt` }) as HTMLAnchorElement; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000) } }, 'Download transcript'),
      h('button.quiet.bad', { onclick: async () => { if (!confirm('Delete this call for good?')) return; try { await api(`/api/calls?id=${encodeURIComponent(id)}`, { method: 'DELETE' }); location.hash = '#/history' } catch (e) { toast((e as Error).message) } } }, 'Delete'))))
    scrollTo(0, 0)
  } catch (e) { if (!(e instanceof SignedOut)) shell('history', h('div.report', {}, h('p.err', {}, (e as Error).message), h('a.soft', { href: '#/history' }, 'All calls'))) }
}

let shown = location.hash
function route() {
  shown = location.hash
  const id = /^#\/call\/([0-9a-f-]{36})$/.exec(shown)?.[1]
  if (id) callPage(id); else if (shown === '#/history') historyPage(); else livePage()
}
addEventListener('hashchange', () => { if (location.hash === shown) return; if (leave && !leave()) { history.replaceState(null, '', shown || '#/'); return } leave = null; route() })
api('/api/session').then(s => s.signedIn ? route() : signIn()).catch(() => signIn())
