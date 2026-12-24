import test from 'node:test'
import assert from 'node:assert/strict'
import { findFillers, findQuestions, findSignals, measure, nextCard, summarize, urgentCard, type Turn } from '../src/coach.ts'
const t = (id: number, who: 'you' | 'them', start: number, end: number, text: string): Turn => ({ id, who, start, end, text })
const CALL = [
  t(1, 'you', 0, 4, 'Hi, this is Mark. Thanks for taking my call.'),
  t(2, 'them', 5, 8, 'Hi Mark. I only have a few minutes.'),
  t(3, 'you', 9, 12, 'How does your team handle calls right now?'),
  t(4, 'them', 13, 19, 'We dial by hand.'),
  t(5, 'you', 20, 72, 'Okay so um basically our product is a dialer and you know it dials for you. ' + 'It saves time every day. '.repeat(24)),
  t(6, 'them', 73, 79, "It seems too expensive. We don't have the budget."),
  t(7, 'you', 80, 84, 'It is not that much money, trust me on that one.'),
  t(8, 'them', 85, 88, 'We are also looking at another vendor.'),
  t(9, 'you', 89, 94, 'Can we schedule a demo on Tuesday? I will send an invite.'),
]
test('fillers: real ones count, normal use does not', () => {
  assert.deepEqual(findFillers('Um, so basically, you know, it was like really good, I mean, sort of.'), ['um', 'basically', 'you know', 'like', 'I mean', 'sort of'])
  assert.deepEqual(findFillers('I would like to let you know what kind of tool it is. Do you know him? It looks like that.'), [])
})
test('questions count with and without question marks', () => {
  assert.deepEqual(findQuestions('How does your team handle calls? Can we talk Tuesday?'), { all: 2, open: 1 })
  assert.deepEqual(findQuestions('okay so what do you use today'), { all: 1, open: 1 })
  assert.deepEqual(findQuestions('We have eight reps. It takes most of the day.'), { all: 0, open: 0 })
})
test('objections come only from the other person', () => {
  assert.equal(findSignals(CALL[5])[0].topic, 'Price')
  assert.equal(findSignals({ ...CALL[5], who: 'you' }).length, 0)
  assert.equal(findSignals(CALL[7])[0].topic, 'Other vendor')
  assert.equal(findSignals(CALL[8])[0].kind, 'next')
})
test('measure: ratio, longest stretch', () => {
  const s = measure(CALL, 94)
  assert.equal(s.youSec, 4 + 3 + 52 + 4 + 5); assert.equal(s.themSec, 18)
  assert.equal(s.talkPct, 79); assert.equal(s.longest, 52); assert.equal(s.longestAt, 20)
  assert.equal(measure(CALL.slice(0, 1), 4).talkPct, null)
})
test('live cards: urgent ones fire once, regular ones do not repeat back to back', () => {
  const s = measure(CALL.slice(0, 6), 79), c = urgentCard(s, [], 79)!
  assert.match(c.title, /price/); assert.equal(urgentCard(s, [c], 80), null)
  assert.equal(urgentCard(measure(CALL.slice(0, 5), 72), [], 72)!.key, 'long')
  const a = nextCard(s, [], 80), b = nextCard(s, [a], 110)
  assert.notEqual(a.key, b.key)
})
test('summary: always three things to do better, score in range, tied to the call', () => {
  const r = summarize(CALL, 94)
  assert.equal(r.better.length, 3); assert.ok(r.score! > 0 && r.score! < 100)
  assert.equal(r.better[0].title, 'Talk less, listen more')
  assert.ok(r.parts.reduce((a, p) => a + p.max, 0) === 100)
  assert.equal(summarize([], 3).score, null)
  assert.equal(summarize(CALL.filter(x => x.who === 'you'), 94).parts.some(p => p.key === 'talk'), false)
})
test('an objection said in two breaths is one signal, and a question back is credited', () => {
  const c = [t(1, 'you', 0, 9, 'Our product saves each of your reps about two hours every day, and it takes one morning to set up.'), t(2, 'them', 10, 13, 'It is too expensive.'), t(3, 'them', 14, 17, 'We have no budget.'), t(4, 'you', 18, 22, 'What does it cost you today?')]
  assert.equal(measure(c, 22).signals.length, 1)
  assert.ok(summarize(c, 22).well.some(w => /price objection with a question/.test(w)))
  c[3].text = 'It is worth it.'
  assert.ok(summarize(c, 22).better.some(b => b.title.startsWith('Ask before')))
})
test('lengths of time read as words', () => {
  const c = [t(1, 'you', 0, 75, 'What do you use today? ' + 'It saves time every day. '.repeat(8))]
  const why = summarize(c, 75).better.map(b => b.why).join(' ')
  assert.match(why, /1 minute 15 seconds/); assert.doesNotMatch(why, /1:15 minutes/)
})
