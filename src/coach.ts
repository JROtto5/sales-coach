// The coach. Plain rules, no AI model: every number and every tip can be traced to a line below.
export type Who = 'you' | 'them'
export interface Turn { id: number; who: Who; text: string; start: number; end: number }
export interface Signal { kind: 'objection' | 'next'; topic: string; quote: string; who: Who; at: number; turn: number }
export interface Card { key: string; tone: 'fix' | 'good' | 'alert' | 'tip'; title: string; why: string; say?: string; at: number }
export interface Stats {
  duration: number; youSec: number; themSec: number; talkPct: number | null
  words: number; wpm: number | null; recentWpm: number | null
  fillers: number; fillerTop: [string, number][]; fillersPerMin: number
  questions: number; openQuestions: number
  longest: number; longestAt: number; currentRun: number
  signals: Signal[]
}
export interface Part { key: string; label: string; points: number; max: number; detail: string }
export interface Tip { title: string; why: string; how: string }
export interface Summary { score: number | null; parts: Part[]; better: Tip[]; well: string[]; note?: string }

const LONG_TURN = 45          // seconds of you talking without a break
const wordsOf = (t: string) => t.toLowerCase().replace(/[’]/g, "'").match(/[a-z0-9']+/g) ?? []
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`
const secs = (s: number) => { s = Math.round(s); return s < 60 ? plural(s, 'second') : [plural(Math.floor(s / 60), 'minute'), ...(s % 60 ? [plural(s % 60, 'second')] : [])].join(' ') }

export function findFillers(text: string): string[] {
  const w = wordsOf(text), out: string[] = []
  for (let i = 0; i < w.length; i++) {
    const a = w[i], b = w[i + 1], prev = w[i - 1] ?? ''
    if (/^(um+|uh+|erm*|hmm+)$/.test(a)) out.push(a[0] === 'u' ? a.slice(0, 2) : a.slice(0, 3))
    else if (/^(basically|actually|literally)$/.test(a)) out.push(a)
    else if (a === 'you' && b === 'know' && !/^(do|did|let|if|as|what|that|when|because|don't)$/.test(prev) && !/^(what|how|if|who|where|why|that|the|about)$/.test(w[i + 2] ?? '')) out.push('you know')
    else if (a === 'i' && b === 'mean' && !/^(what|do|did)$/.test(prev)) out.push('I mean')
    else if ((a === 'sort' || a === 'kind') && b === 'of' && !/^(what|which|any|some|this|that|the|every|a|one|same|right|other|each)$/.test(prev)) out.push(`${a} of`)
    else if (a === 'like' && /^(was|were|it's|he's|she's|i'm|and|so|just|but|um|uh)$/.test(prev) && !/^(to|that|this|the|a|you|i|it)$/.test(b ?? '')) out.push('like')
  }
  return out
}

const LEAD = /^(?:(?:ok(?:ay)?|so|and|but|well|um+|uh+|right|great|now|yeah|sure|got it|no problem|i see|i hear you|thanks|perfect),?\s+)+/i
const OPEN = /^(what|how|why|tell me|walk me|describe|talk me)\b/i
const ASK = /^(who|when|where|which|do you|does|did|are you|are there|is it|is there|is that|can you|can we|could|would|will you|have you|has|shall|should)\b/i
export function findQuestions(text: string): { all: number; open: number } {
  let all = 0, open = 0
  for (const raw of text.match(/[^.?!]+[.?!]*/g) ?? []) {
    const s = raw.trim().replace(LEAD, ''), marked = /\?/.test(raw)
    if (wordsOf(s).length < 2) { if (marked) all++; continue }
    // Browser speech often has no question marks, so a question also counts by how it starts.
    const isOpen = OPEN.test(s) && (marked || !/^(what|how) (a|an|i|we)\b/i.test(s)) || (marked && /\b(what|how|why)\b/i.test(s))
    if (marked || isOpen || ASK.test(s)) { all++; if (isOpen) open++ }
  }
  return { all, open }
}

const OBJECTIONS: [string, RegExp, string][] = [
  ['Price', /too (expensive|much money|pricey)|\bexpensive\b|(no|don't have (the |a )?|out of|tight|over) budget|budget (is|right now)|can't afford|cost(s)? too much|cheaper/i, 'What does the problem cost you today if nothing changes?'],
  ['Timing', /not (a good|the right) time|not right now|(call|come|check) (me )?back (later|in|next)|next (quarter|year)|too busy|maybe later/i, 'What would need to be true for this to matter this month?'],
  ['Other vendor', /already (have|use|using|work with)|(looking at|talking to|working with|happy with) (another|other|our current|a different|someone)|another vendor|competitor|current (vendor|provider)/i, 'What do you like about that option, and what is still missing?'],
  ['Needs someone else', /(talk|speak|check|run (it|this)) (to|with|by|past) my (boss|manager|team|partner|wife|husband|ceo|cfo)|not my (decision|call)|need approval/i, 'Who else should be with us, and what will they want to know?'],
  ['Not sure it is needed', /not interested|don't (really )?need|do(es)?n't see (the|a)|we're (fine|good|all set)|no need/i, 'Fair enough. How do you handle it today?'],
  ['Brush-off', /(just )?(send|email) me (some |an |the |more )?(info|information|email|details|something)|(let me |i'll |need to )think about it/i, 'Happy to. What one thing should I make sure it answers?'],
]
const NEXT = /calendar|invite|schedul|(set|book) (up )?(a|the|another) (call|demo|meeting|time)|next step|follow[- ]?up (call|on|next)|\b(on|by|this|next|sure,?) (monday|tuesday|wednesday|thursday|friday)\b|talk (again )?(on|next)|send (you )?(the|a|over the) (contract|proposal|quote|agreement)/i

export function findSignals(t: Turn): Signal[] {
  const out: Signal[] = []
  const quote = (re: RegExp) => ((t.text.match(/[^.?!]+[.?!]*/g) ?? [t.text]).find(s => re.test(s)) ?? t.text).trim().slice(0, 160)
  if (t.who === 'them') for (const [topic, re] of OBJECTIONS) if (re.test(t.text)) out.push({ kind: 'objection', topic, quote: quote(re), who: t.who, at: t.start, turn: t.id })
  if (NEXT.test(t.text)) out.push({ kind: 'next', topic: 'Next step', quote: quote(NEXT), who: t.who, at: t.start, turn: t.id })
  return out
}

export function measure(turns: Turn[], now: number): Stats {
  const T = [...turns].sort((a, b) => a.start - b.start)
  let youSec = 0, themSec = 0, words = 0, questions = 0, openQuestions = 0, longest = 0, longestAt = 0, run = 0, runStart = 0
  let recentWords = 0, recentSec = 0
  const count = new Map<string, number>(), signals: Signal[] = []
  const youTotal = T.reduce((s, t) => s + (t.who === 'you' ? Math.max(.3, t.end - t.start) : 0), 0)
  for (const t of T) {
    const d = Math.max(.3, t.end - t.start)
    // The same point made twice in a row is one signal, not two.
    for (const x of findSignals(t)) if (!signals.some(y => y.kind === x.kind && y.topic === x.topic && x.at - y.at < 20)) signals.push(x)
    if (t.who === 'them') { themSec += d; run = 0; continue }
    if (!run) runStart = t.start
    youSec += d; run = t.end - runStart
    if (run > longest) { longest = run; longestAt = runStart }
    const n = wordsOf(t.text).length; words += n
    if (youTotal - youSec < 30) { recentWords += n; recentSec += d }
    for (const f of findFillers(t.text)) count.set(f, (count.get(f) ?? 0) + 1)
    const q = findQuestions(t.text); questions += q.all; openQuestions += q.open
  }
  const fillers = [...count.values()].reduce((a, b) => a + b, 0), both = youSec > 0 && themSec > 0
  return {
    duration: Math.max(now, T.at(-1)?.end ?? 0), youSec, themSec, talkPct: both ? Math.round(100 * youSec / (youSec + themSec)) : null,
    words, wpm: youSec >= 5 ? Math.round(words / youSec * 60) : null, recentWpm: recentSec >= 5 ? Math.round(recentWords / recentSec * 60) : null,
    fillers, fillerTop: [...count].sort((a, b) => b[1] - a[1]).slice(0, 3), fillersPerMin: youSec ? fillers / Math.max(youSec / 60, .5) : 0,
    questions, openQuestions, longest, longestAt, currentRun: run, signals,
  }
}

const reply = (topic: string) => OBJECTIONS.find(o => o[0] === topic)?.[2]

/** Something that should not wait for the next 30-second card. */
export function urgentCard(s: Stats, shown: Card[], at: number): Card | null {
  const seen = (k: string) => shown.some(c => c.key === k)
  const last = s.signals.at(-1)
  if (last?.kind === 'objection' && !seen(`obj:${last.turn}:${last.topic}`))
    return { key: `obj:${last.turn}:${last.topic}`, tone: 'alert', title: `Objection: ${last.topic.toLowerCase()}`, why: `They said: “${last.quote}” Slow down and ask before you answer.`, say: reply(last.topic), at }
  if (s.currentRun >= LONG_TURN && !shown.some(c => c.key === 'long' && at - c.at < 60))
    return { key: 'long', tone: 'fix', title: 'Stop and ask something', why: `You have talked for ${secs(s.currentRun)} without a break.`, say: 'Does that match what you see on your side?', at }
  if (last?.kind === 'next' && !seen('next'))
    return { key: 'next', tone: 'good', title: 'Next step on the table', why: `“${last.quote}” Lock it in before you hang up.`, say: 'Who else should be on the invite?', at }
  return null
}

const TIPS: Omit<Card, 'at'>[] = [
  { key: 't1', tone: 'tip', title: 'Start with their day', why: 'People open up when you ask how they do it now.', say: 'How does your team handle this today?' },
  { key: 't2', tone: 'tip', title: 'Dig one level deeper', why: 'The first answer is rarely the whole story.', say: 'Can you tell me more about that?' },
  { key: 't3', tone: 'tip', title: 'Put a number on it', why: 'A cost they say out loud sells better than one you say.', say: 'Roughly how many hours a week does that take?' },
  { key: 't4', tone: 'tip', title: 'Say back what you heard', why: 'It shows you listened, and they will fix what you got wrong.', say: 'So the main problem is … did I get that right?' },
  { key: 't5', tone: 'tip', title: 'Find out who decides', why: 'Better to know now than after the demo.', say: 'Who else would want a say in this?' },
]

/** The regular card, about every 30 seconds: the most useful true thing right now. */
export function nextCard(s: Stats, shown: Card[], at: number): Card {
  const fresh = (k: string, gap = 80) => !shown.some(c => c.key === k && at - c.at < gap)
  const c: (Omit<Card, 'at'> | false)[] = [
    s.recentWpm !== null && s.recentWpm > 185 && fresh('fast') && { key: 'fast', tone: 'fix', title: 'Slow down a little', why: `You are at about ${s.recentWpm} words a minute. 120 to 170 is easier to follow.`, say: 'Finish the sentence, then take one breath.' },
    s.talkPct !== null && s.duration > 40 && s.talkPct > 65 && fresh('talk') && { key: 'talk', tone: 'fix', title: 'Let them talk', why: `You have done ${s.talkPct}% of the talking. Aim for about half or less.`, say: 'What matters most to you here?' },
    s.duration > 45 && s.questions === 0 && fresh('noq') && { key: 'noq', tone: 'fix', title: 'Ask your first question', why: `${secs(s.duration)} in and no question from you yet.`, say: 'How are you handling this today?' },
    s.fillers >= 3 && s.fillersPerMin > 4 && fresh('fill', 120) && { key: 'fill', tone: 'fix', title: 'Swap fillers for a pause', why: `${plural(s.fillers, 'filler')} so far, mostly “${s.fillerTop[0]?.[0]}”.`, say: 'A quiet second sounds confident.' },
    s.duration > 60 && s.questions > 0 && s.openQuestions === 0 && fresh('open') && { key: 'open', tone: 'fix', title: 'Try an open question', why: 'So far your questions can be answered yes or no.', say: 'What would a good result look like for you?' },
    s.duration > 240 && !s.signals.some(x => x.kind === 'next') && fresh('ask', 180) && { key: 'ask', tone: 'fix', title: 'Offer a next step', why: 'No date or follow-up has come up yet.', say: 'Can we put 15 minutes on the calendar this week?' },
    s.recentWpm !== null && s.recentWpm < 105 && s.youSec > 20 && fresh('slow', 150) && { key: 'slow', tone: 'fix', title: 'Pick up the pace', why: `About ${s.recentWpm} words a minute. A bit more energy helps.` },
    s.talkPct !== null && s.duration > 60 && s.talkPct >= 35 && s.talkPct <= 58 && fresh('bal', 240) && { key: 'bal', tone: 'good', title: 'Good balance', why: `You are at ${s.talkPct}% of the talking. Keep listening like this.` },
    s.openQuestions >= 2 && fresh('oq', 300) && { key: 'oq', tone: 'good', title: 'Good questions', why: `${s.openQuestions} open questions so far. That is what gets people talking.` },
  ]
  const hit = c.find(Boolean) as Omit<Card, 'at'> | undefined
  const tip = TIPS.find(t => !shown.some(x => x.key === t.key)) ?? TIPS[shown.length % TIPS.length]
  return { ...(hit ?? tip), at }
}

const clamp = (n: number, a = 0, b = 1) => Math.min(b, Math.max(a, n))
export function summarize(turns: Turn[], duration: number): Summary {
  const s = measure(turns, duration), T = [...turns].sort((a, b) => a.start - b.start)
  if (s.words < 20) return { score: null, parts: [], better: [], well: [], note: 'Too little of your speech was heard to score this call.' }
  const mins = Math.max(1, s.duration / 60), parts: Part[] = [], better: (Tip & { lost: number })[] = [], well: string[] = []
  const add = (key: string, label: string, max: number, f: number, detail: string, tip: Tip, good: string) => {
    const points = Math.round(max * clamp(f)); parts.push({ key, label, points, max, detail })
    if (points < max * .85) better.push({ ...tip, lost: max - points }); else well.push(good)
  }
  if (s.talkPct !== null) {
    const p = s.talkPct
    add('talk', 'Talk and listen', 25, p > 55 ? 1 - (p - 55) / 35 : p < 25 ? p / 25 : 1, `You talked ${p}% of the time`,
      p > 55 ? { title: 'Talk less, listen more', why: `You did ${p}% of the talking. The best calls sit near half or below.`, how: 'After each point you make, ask one question and wait for the full answer.' }
        : { title: 'Take a little more of the lead', why: `You spoke only ${p}% of the time.`, how: 'Sum up what you heard, then share one short example.' }, `Good balance: you talked ${p}% of the time.`)
  }
  const target = Math.max(2, Math.round(mins * .8))
  add('questions', 'Questions', 20, (Math.min(s.questions, target) / target) * .6 + (Math.min(s.openQuestions, Math.ceil(target / 2)) / Math.ceil(target / 2)) * .4, `${plural(s.questions, 'question')}, ${s.openQuestions} open`,
    { title: 'Ask more open questions', why: `${plural(s.questions, 'question')} in ${secs(s.duration)}. Open ones: ${s.openQuestions}.`, how: 'Write three questions that start with “what” or “how” before you dial.' }, `You asked ${plural(s.questions, 'question')}, ${s.openQuestions} of them open.`)
  add('fillers', 'Filler words', 15, 1 - (s.fillersPerMin - 2) / 8, `${s.fillers} in all, ${s.fillersPerMin.toFixed(1)} for each minute you spoke`,
    { title: 'Trade fillers for a pause', why: `${plural(s.fillers, 'filler')}: ${s.fillerTop.map(([w, n]) => `“${w}” ${n}×`).join(', ')}.`, how: 'When you feel one coming, close your mouth for a second. It sounds sure, not slow.' }, `Clean speech: ${plural(s.fillers, 'filler word')}.`)
  if (s.wpm !== null) add('pace', 'Pace', 15, s.wpm > 170 ? 1 - (s.wpm - 170) / 70 : s.wpm < 115 ? 1 - (115 - s.wpm) / 60 : 1, `${s.wpm} words a minute`,
    s.wpm > 170 ? { title: 'Slow down', why: `You averaged ${s.wpm} words a minute. 120 to 170 is easier to follow.`, how: 'Pause after the price, the date and the benefit. Those are the parts to land.' }
      : { title: 'Bring more energy', why: `You averaged ${s.wpm} words a minute.`, how: 'Stand up for the call. Your pace will lift by itself.' }, `Easy pace: ${s.wpm} words a minute.`)
  add('longest', 'Longest stretch', 10, 1 - (s.longest - LONG_TURN + 13) / 75, `${secs(s.longest)} without a break`,
    { title: 'Break up the long stretch', why: `At ${mmss(s.longestAt)} you talked for ${secs(s.longest)} without a break.`, how: 'Split the pitch in three. Check in after each part: “Does that fit how you work?”' }, `No speeches: your longest stretch was ${secs(s.longest)}.`)
  const nexts = s.signals.filter(x => x.kind === 'next')
  add('next', 'Next step', 15, nexts.length ? 1 : 0, nexts.length ? `Heard at ${mmss(nexts[0].at)}` : 'None heard',
    { title: 'End with a date', why: 'I did not hear a clear next step.', how: 'Before you hang up: “Can we do 15 minutes on Tuesday at 10?”' }, `You set a next step: “${nexts.at(-1)?.quote ?? ''}”`)
  // Not scored, because it is a judgement: was an objection met with a question?
  for (const o of s.signals.filter(x => x.kind === 'objection')) {
    let i = T.findIndex(t => t.id === o.turn); const answer: string[] = []
    while (T[i + 1]?.who === 'them') i++                 // let them finish first
    for (let j = i + 1; j < T.length && T[j].who === 'you'; j++) answer.push(T[j].text)
    if (!answer.length) continue
    if (findQuestions(answer.join(' ')).all) well.push(`You met the ${o.topic.toLowerCase()} objection with a question.`)
    else if (!better.some(b => b.title.startsWith('Ask before'))) better.push({ lost: 16, title: 'Ask before you answer an objection', why: `At ${mmss(o.at)} they said: “${o.quote}”`, how: `Try: “${reply(o.topic)}”` })
  }
  better.sort((a, b) => b.lost - a.lost)
  for (const t of [
    { title: 'Say back what you heard', why: 'Nothing here went wrong. This is the next level.', how: 'Once in each call: “So the main problem is … did I get that right?”' },
    { title: 'Get a number from them', why: 'A cost they say out loud sells better than one you say.', how: 'Ask: “Roughly how many hours a week does that take?”' },
    { title: 'Name who decides', why: 'It saves a second round later.', how: 'Ask: “Who else would want a say in this?”' },
  ]) if (better.length < 3) better.push({ ...t, lost: 0 })
  const got = parts.reduce((a, p) => a + p.points, 0), max = parts.reduce((a, p) => a + p.max, 0)
  return { score: Math.round(100 * got / max), parts, better: better.slice(0, 3).map(({ lost: _, ...t }) => t), well: [...new Set(well)].slice(0, 5),
    note: s.talkPct === null ? 'Only one voice was heard, so talk and listen is left out of the score.' : undefined }
}
