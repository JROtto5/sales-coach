const bare = (w: string) => w.toLowerCase().replace(/[^\p{L}\p{N}']/gu, '')

/** The browser's speech service sometimes ends a sentence with only part of what was already on screen.
 *  Keep the words shown, and where the final text is its tail ("… dial by" then "by hand all day"), join the two. */
export function fuller(shown: string, final: string): string {
  const s = shown.split(/\s+/).filter(Boolean), f = final.split(/\s+/).filter(Boolean)
  if (f.length >= s.length * .6) return final
  for (let k = f.length; k > 0; k--) if (s.slice(-k).every((w, i) => bare(w) === bare(f[i]))) return [...s, ...f.slice(k)].join(' ')
  return shown
}
