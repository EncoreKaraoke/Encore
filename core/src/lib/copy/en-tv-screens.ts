// AR-37: the words of the TV's lazy screens (#3799, `tv/lazy-screens.ts`), so they leave /tv's boot path with them.
// `t` is en-tv.ts's catalogue plus these; a lazy screen imports it from here, everything else from en-tv.ts.
import { t as boot } from './en-tv';
import { plural } from './format';

// The phone's path, one unbreakable unit: at text 130% a wrap before ">" reads as two things (T-15, T-16).
const ROOM_SCREENS = 'Room\u{a0}>\u{a0}Screens';
export const t = {
	tv: {
		...boot.tv,
		recap: {
			songsTitle: 'Songs sung',
			cheersTitle: 'Cheers tonight',
			bySingers: (n: number) => `by ${plural(n, 'singer', 'singers')}`,
			cheeredBy: (n: number) => `${plural(n, 'person', 'people')} cheered`,
			firstToCome: 'The first is still to come'
		},
		// -- T-12 finale (T-12 section 9); the shared card titles are tv.recap's --
		t12: {
			title: 'What a night',
			songsSub: (s: number, p: number) => `by ${plural(s, 'singer', 'singers')}, ${plural(p, 'person', 'people')} here`,
			loudTitle: 'Loudest moment',
			duetTitle: 'Best duet',
			firstsTitle: 'First time on the mic',
			thanks: 'Thanks for singing',
			onPhone: 'Your night is on your phone.',
			private: "Private guests aren't named.",
			pips: (k: number, n: number) => `${k} of ${n}`
		},

		// -- T-11 so far (T-11 section 9); the card words are tv.recap's, Up next is tv.t09's --
		t11: {
			title: 'The night so far',
			loudTitle: 'Loudest so far',
			noCheers: 'No cheers yet'
		},

		// -- T-16 the TV can't reach the box (T-16 section 9); Join at is tv.t02's --
		t16: {
			hero: "Can't reach the box",
			retryIn: (n: number) => `Trying again in ${n} s`,
			retryNow: 'Trying again now...',
			stuck: `Still stuck? Reload from a phone: ${ROOM_SCREENS}.`
		},

		// -- T-15 copy: shut out (T-15 section 9) --
		t15: {
			removed: {
				hero: 'This screen was taken out',
				body: (a: string) => `${a} took it out. Let it back in from a phone: ${ROOM_SCREENS}.`
			},
			tooMany: {
				hero: 'Too many screens are open',
				body: (n: number) => `Limit: ${n}. Close one from a phone: ${ROOM_SCREENS}. This one then opens by itself.`
			}
		},

		// -- T-08 test screen (T-08 section 9). The sample is party.js lyrics[0..1], split per TV-08; `sung` is the
		// current line's first words, in the sung colour. --
		t08: {
			title: 'Playing a test tone',
			body: 'Heard it? Answer on the host phone.',
			sizeKicker: 'Can you read these from the sofa?',
			smallest: 'The smallest words look like this.',
			sample: {
				cur: ['Every light in the room', 'is on you now'] as [string, string],
				next: ['Hold the note and', 'let the whole room in'] as [string, string],
				sung: 'Every light'
			}
		},

		// -- T-09 phase change (T-09 section 9); the peak word is tv.phase.peak.word --
		t09: {
			warmup: { word: 'Come on in', sub: 'Easy ones first' },
			peak: { sub: 'Turn it up' },
			late: { word: 'One more?', sub: 'Something slow' },
			upNext: 'Up next'
		},

		// -- T-10 featured crate (T-10 section 9) --
		t10: {
			kicker: (by?: string) => (by ? `Picked by ${by}` : "Tonight's crate"),
			footer: 'Grab one on your phone'
		},

		// -- T-13 Up next board (section 9); the chip is the screen's name, or `board` for an unnamed one: the card under
		// it already says "Up next" (#4690) --
		t13: {
			board: 'Board',
			nowSinging: 'Now singing',
			upNext: 'Up next',
			nobodyYet: 'Nobody yet.',
			pickOnPhone: 'Pick a song on your phone.'
		},

		// -- T-14 Words only (T-14 section 9); the chip's words are tv.copy.words --
		t14: { catchingUp: 'Catching up...' },

		// -- T-05 song being made (T-05 section 9) --
		t05: {
			// The singer's chip above names who it is for, so these don't (#4830).
			hero: 'Getting the song ready',
			// Its making failed, so it can't be made tonight (D-11): not "couldn't play", which is T-06's (the TV's own).
			errorHero: "This song can't be made",
			duo: (a: string, b: string) => `${a} & ${b}`,
			step: { fetch: 'Found the song', stems: 'Taking out the vocals', align: 'Timing the lyrics' },
			pill: { done: 'Done', working: 'Working', next: 'Next', failed: "Didn't work" },
			usually: (min: number) => (min < 1.5 ? 'About a minute' : `About ${Math.round(min)} minutes`),
			singsFirst: (who: string, two = false) => `If longer, ${who} ${two ? 'go' : 'goes'} first`,
			// Their phone offers Try again and Pick another.
			errorFooter: 'They keep their spot and pick another.'
		}
	}
} as const;
