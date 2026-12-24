import type { Turn } from './coach.ts'
// A made-up call, so you can see the coach work before you try it for real. Never saved.
const L: [Turn['who'], string, number][] = [
  ['you', 'Hi, this is Mark from Bright Dialer. Thanks for taking my call today.', 4],
  ['them', 'Hi Mark. I only have a few minutes.', 3],
  ['you', 'No problem. How does your team handle outbound calls right now?', 4],
  ['them', 'We have eight reps, and they dial by hand from a spreadsheet. It takes most of the day.', 7],
  ['you', 'Okay, so, um, basically our product is a power dialer, and, you know, it dials the next person for you as soon as you hang up. It leaves the voicemail, it sends the follow up email, and it logs everything.', 15],
  ['you', 'Basically every rep gets back about two hours each day. We also have reports, and call recording, and local numbers, and, you know, a mobile app, and the setup is actually really simple.', 14],
  ['you', 'You upload your list, you press start, and the calls go out one after another. Most teams are running on the same day, and, um, our support team is there on the phone if you need any help at all.', 17],
  ['them', 'That sounds good, but honestly it seems too expensive for us. We don’t have the budget right now.', 7],
  ['you', 'I hear you. What does it cost you today when eight people dial by hand?', 5],
  ['them', 'I never worked that out. Probably a lot. We are also looking at another vendor.', 6],
  ['you', 'That makes sense. Can we schedule a fifteen minute demo on Tuesday at ten? I will send a calendar invite.', 7],
  ['them', 'Sure, Tuesday at ten works for me.', 3],
]
let at = 1
export const SAMPLE: Turn[] = L.map(([who, text, d], i) => { const t = { id: i + 1, who, text, start: at, end: at + d }; at += d + .7; return t })
export const SAMPLE_LENGTH = at
