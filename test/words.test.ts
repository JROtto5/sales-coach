import test from 'node:test'
import assert from 'node:assert/strict'
import { fuller } from '../src/words.ts'
test('a final that is only the end of the sentence keeps the start, and the new last words', () => {
  assert.equal(fuller('I hear you what does it cost you win 12 people dial by', 'by hand all day'), 'I hear you what does it cost you win 12 people dial by hand all day')
})
test('a final that lost words keeps what was on screen', () => {
  const shown = 'hello this is John thanks for taking a few minutes today'
  assert.equal(fuller(shown, 'hello this'), shown)
  assert.equal(fuller(shown, 'minutes today'), shown)
})
test('a normal final wins', () => {
  assert.equal(fuller('', 'Yes Thursday works'), 'Yes Thursday works')
  assert.equal(fuller('we have twelve reps they dial', 'We have 12 reps they dial.'), 'We have 12 reps they dial.')
})
