import test from 'node:test'
import assert from 'node:assert/strict'
import { pickEngine } from '../src/engine.ts'

const desk = { browserSpeech: true, phone: false }, mobile = { browserSpeech: true, phone: true }

test('a computer starts on the speech model on the computer', () => assert.equal(pickEngine(null, desk), 'private'))
test('a phone starts on the browser speech service', () => assert.equal(pickEngine(null, mobile), 'browser'))
test('a choice made in the menu wins', () => {
  assert.equal(pickEngine('browser', desk), 'browser')
  assert.equal(pickEngine('private', mobile), 'private')
})
test('without browser speech there is only one way', () => assert.equal(pickEngine('browser', { browserSpeech: false, phone: false }), 'private'))
