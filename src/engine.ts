export type Engine = 'browser' | 'private'

/** Which way to listen. A choice made in the menu wins. Otherwise computers use the speech model on the
 *  computer (the browser's service lost words in real calls) and phones use the browser's service. */
export function pickEngine(saved: string | null, has: { browserSpeech: boolean; phone: boolean }): Engine {
  if (!has.browserSpeech) return 'private'
  return saved === 'browser' || saved === 'private' ? saved : has.phone ? 'browser' : 'private'
}
