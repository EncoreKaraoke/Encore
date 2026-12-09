// AR-37 / AR-37b: every TV string, plain ASCII, namespaced tv.<area>.<key>. The stage-words guard reads this file.
// Self-contained on purpose: the TV bundle does not pull in the phone catalogue.
import { BOX_KEYS, NOTICE_KEYS, type BoxKey, type NoticeArgs, type NoticeKey } from './keys';
import type { Phase, RoomControl } from '$lib/contract';
import { mmss, plural } from './format';

const PHASE: Record<Phase, string> = { warmup: 'Warm-up', peak: 'Peak', late: 'Late night' };
const CONTROL: Record<RoomControl, string> = {
	skip: 'skip',
	playback: 'pause and restart',
	line: 'the line',
	settings: 'turns, TV look and sound',
	phases: 'night phases',
	crates: 'crates',
	screens: 'screens',
	people: 'people',
	night: 'end the night'
};
const songsLeft = (n: number) => (n === 0 ? '' : n === 1 ? ' Last song.' : ` ${n} songs left.`);

export const t = {
	tv: {
		// -- Cross-screen keys (01 section 8.1) --
		sign: { open: 'Open', upNext: 'Up next', lastCall: 'Last call', full: 'Full' },
		code: (c: string) => `${c.slice(0, 4)} ${c.slice(4)}`,
		join: { label: 'Join' },
		line: { onHold: 'On hold', picking: 'Picking another song' },
		box: {
			maker: 'New songs on hold',
			storage: 'The box is nearly full'
		},
		host: {
			is: (a: string) => [a, ' is host'] as const,
			locks: (list: string[]) => `${list.join(', ')} locked`,
			lockAll: 'Everything locked',
			// The controls as the lock line names them, in a list ("Skip, Line locked", SHARED TVS-19).
			control: {
				skip: 'Skip',
				playback: 'Playback',
				line: 'Line',
				settings: 'Settings',
				phases: 'Phases',
				crates: 'Crates',
				screens: 'Screens',
				people: 'People',
				night: 'End the night'
			} satisfies Record<RoomControl, string>
		},
		// -- C7 TV chip and bubbles (SHARED section 3) --
		chip: { host: 'HOST', and: '&' },
		here: { label: (n: number) => `${plural(n, 'person', 'people')} here` },
		// DL-BLD-25: one entry per 03 D-01 wire key. Skip and pause render as bands (tv.band), never as notices.
		notice: {
			join: (n: NoticeArgs) => `${n.by} joined the party`,
			skip: (n: NoticeArgs) => `${n.by} skipped the song`,
			pause: (n: NoticeArgs) => `Paused by ${n.by}`,
			play: (n: NoticeArgs) => `${n.by} pressed play`,
			restart: (n: NoticeArgs) => `${n.by} restarted the song`,
			line: (n: NoticeArgs) =>
				n.what === 'remove'
					? `${n.by} took ${n.name}'s song out`
					: n.what === 'play-next'
						? `${n.by} moved ${n.name}'s song up`
						: `${n.by} changed the order`,
			host: (n: NoticeArgs) => `${n.by} is the host`,
			hostNow: (n: NoticeArgs) => `${n.by} is the host now`,
			release: () => 'Room controls are open',
			lock: (n: NoticeArgs) =>
				!n.what || n.what === 'all'
					? `${n.by} locked everything`
					: `${n.by} locked ${CONTROL[n.what as RoomControl] ?? '1 room control'}`,
			open: () => 'Room controls are open',
			'box-hidden': (n: NoticeArgs) => `${n.by} hid the box notice`,
			duetSolo: (n: NoticeArgs) => `${n.by} is singing this one solo`,
			// Sent to the inviter's phone only; the TV never shows it, but every key has a sentence (DL-BLD-25).
			duetDeclined: (n: NoticeArgs) => `${n.by} said not this time`,
			phase: (n: NoticeArgs) => `${n.by} switched to ${PHASE[n.what as Phase] ?? n.what}`,
			screen: (n: NoticeArgs) =>
				n.what === 'restore' ? `${n.by} let ${n.name} back in` : `${n.by} took ${n.name} out`,
			person: (n: NoticeArgs) => `${n.by} removed ${n.name}`,
			crate: (n: NoticeArgs) =>
				n.what === 'delete'
					? `${n.by} deleted the ${n.name} crate`
					: n.what === 'unfeature'
						? `${n.by} stopped featuring a crate`
						: `${n.by} featured ${n.name}`,
			endNight: (n: NoticeArgs) => `${n.by} ended the night`
		},
		// SHARED 6.1: the second line under a notice that does not start with the actor.
		noticeSub: {
			release: (n: NoticeArgs) => `${n.by} stopped being host`,
			open: (n: NoticeArgs) => `${n.by}'s phone went quiet`
		},
		// T-06 notice band: the chip is a node, so the sentence comes back in parts around it.
		band: {
			skipped: <C>(chip: C) => [chip, ' skipped the song'] as const,
			paused: <C>(chip: C) => ['Paused by ', chip] as const,
			failed: (a: string) => `${a}'s song couldn't play`,
			back: 'Connected again',
			lastCall: 'Last call: one more song'
		},
		react: { clap: 'Clap', love: 'Love', fire: 'On fire', star: 'Star', again: 'Again!' },
		tag: { ready: 'Ready' },
		copy: { board: (name: string) => `${name} - Up next board`, words: 'Words only' },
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
		// R8 allowlist: the one TV string that names the app (T-09).
		phase: { peak: { word: 'Encore!' } },

		// -- T-07 tap for sound (T-07 section 9; OD-18 keeps this body, R8 keeps the app's name out) --
		t07: {
			hero: 'Tap for sound',
			body: 'Press OK on the remote.',
			button: 'Turn on sound'
		},

		// -- T-01 attract (T-01 section 9); the overlay words are tv.qr's --
		t01: {
			hero: 'Scan to sing',
			waiting: {
				hero: 'Almost ready',
				address: <A>(addr: A) => ['Go to ', addr, ' and enter'] as const,
				live: 'Starting up'
			},
			expired: {
				hero: 'New code coming',
				address: <A>(addr: A) => ['Go to ', addr, ' and enter'] as const,
				live: 'Joined phones stay in'
			},
			full: {
				hero: 'The party is full',
				address: <A>(addr: A) => ['When a spot opens, go to ', addr, ' and enter'] as const,
				live: (cap: number) => `${cap} phones in`
			},
			address: <A>(addr: A) => ['Or go to ', addr, ' and enter'] as const,
			live: {
				none: 'Be the first in.',
				one: (a: string) => `${a} is setting up`,
				singing: (n: number, who: string, duet: boolean) => `${n} here - ${who} ${duet ? 'are' : 'is'} singing`,
				first: (n: number, who: string) => `${n} here - ${who} sings first`,
				pick: (n: number) => `${n} here - pick a song on your phone`
			}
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
			stuck: 'Still stuck? Reload from a phone: Room > Screens.'
		},

		// -- T-15 copy: shut out (T-15 section 9) --
		t15: {
			removed: {
				hero: 'This screen was taken out',
				body: (a: string) => `${a} took it out. Let it back in from a phone: Room > Screens.`
			},
			tooMany: {
				hero: 'Too many screens are open',
				body: (n: number) => `Limit: ${n}. Close one from a phone: Room > Screens. This one then opens by itself.`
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

		// -- T-02 lobby / between songs (T-02 section 9) --
		t02: {
			joinAt: (addr: string) => `Join at ${addr}`,
			more: (n: number) => `+ ${n} more`,
			micFree: 'The mic is free',
			micFreeSub: 'Pick a song on your phone',
			nextUp: 'Next up',
			niceOne: (who: string) => `Nice one, ${who}`,
			upForGrabs: 'Up for grabs',
			theLine: 'The line',
			songsLeft: 'Songs left',
			lastSongTitle: 'The last song',
			// The first part is bold.
			warmCard: ['Come on in.', ' Pick an easy one.'] as const,
			// An empty line counts nothing: "0 songs left" is no news (#4078).
			late: {
				coming: (n: number) => ['One more?', ` Last call soon.${songsLeft(n)}`] as const,
				lastCall: (n: number) => ['One more?', ` No new songs.${songsLeft(n)}`] as const
			},
			// The ticker (R4C-06, #3855) with the TV's ASCII "-"; the first part is bold. The count is cheers, so it
			// says so (a count of people reads as the room). The count is its own part, bold and kept whole.
			ticker: {
				loudest: (song: string, n: number) => ['Loudest:', ` ${song} `, `- ${plural(n, 'cheer', 'cheers')}`] as const,
				newest: 'Newest here',
				last: (song: string) => ['Last song:', ` ${song}`] as const
			},
			openDuet: {
				title: 'Open: anyone?',
				// The name and the song are bold; a song the room doesn't hold drops its clause.
				body: (a: string, song: string) =>
					song
						? ([a, ' needs a partner for ', song, '. Say yes on your phone.'] as const)
						: ([a, ' needs a partner. Say yes on your phone.', '', ''] as const)
			}
		},
		idea: {
			add: 'Add it on your phone',
			why: {
				easyOpener: 'Easy opener',
				fromCrate: (c: string) => `${c} crate`,
				roomLoves: 'The room loves',
				sungLastTime: 'Sung last time',
				slow: 'Something slow'
			}
		},
		// T-02's Who's here row (04 section 3): the label to 8 people, then "Who's here" and the count by the bubbles.
		whosHere: {
			label: (n: number) => (n <= 8 ? `Who's here - ${n}` : "Who's here"),
			count: (n: number) => `${n} here`
		},

		// -- T-13 Up next board (section 9); an unnamed screen's chip is `board` alone --
		t13: {
			board: 'Up next board',
			nowSinging: 'Now singing',
			upNext: 'Up next',
			nobodyYet: 'Nobody yet.',
			pickOnPhone: 'Pick a song on your phone.'
		},

		// -- T-14 Words only (T-14 section 9); the chip's words are tv.copy.words --
		t14: { catchingUp: 'Catching up...' },

		// -- C11 TV lyric stage (T-04 section 9, T-14) --
		t04: {
			nextUp: 'Next up',
			getReady: 'Get ready',
			thenAgain: 'Then again',
			nobodyNext: 'Next up: nobody yet',
			lastSong: 'Last song of the night',
			/** A song with no artist is its title alone: no stray " -". */
			titleArtist: (title: string, artist: string) => (artist ? `${title} - ${artist}` : title),
			both: 'Both',
			instrumental: (s: number) => `Instrumental - ${mmss(s)}`,
			singOut: 'Sing your heart out',
			noLyrics: 'No lyrics',
			catchingUp: 'Catching up',
			reconnecting: 'Reconnecting...',
			time: (p: number, d: number) => `${mmss(p)} / ${mmss(d)}`
		},
		// -- The cheer lane (CheerLayer, DL-BLD-51) --
		cheer: {
			/** The chip that carries the cheers that waited: its first name, then how many more. */
			more: (n: number) => `+${n}`,
			peak: 'The room loves this!'
		},

		// -- T-03 singer intro (T-03 section 9) --
		t03: {
			nowSinging: 'Now singing',
			together: 'Singing together',
			who: (a: string, b?: string) => (b ? `${a} & ${b}` : a),
			/** A duet sign's first line, "{a} &", so it can break before the second name. */
			whoFirst: (a: string) => `${a} &`,
			roomSign: "Everyone's up!",
			lastSong: 'Last song of the night',
			startingIn: (n: number) => `Starting in ${n}`,
			hereWeGo: 'Here we go',
			then: 'Then',
			/** The song line's artist half, after the title (`tv.t04.titleArtist`'s " - "), and nothing for a song with no
			 *  artist, so its title stands alone (#3814). T-02's up next and the idea card use it too. */
			byArtist: (artist: string) => (artist ? ` - ${artist}` : '')
		},

		// -- T-05 song being made (T-05 section 9) --
		t05: {
			hero: (a: string) => `Getting ${a}'s song ready`,
			// Its making failed, so it can't be made tonight (D-11): not "couldn't play", which is T-06's (the TV's own).
			errorHero: (a: string) => `${a}'s song can't be made`,
			duo: (a: string, b: string) => `${a} & ${b}`,
			step: { fetch: 'Found the song', stems: 'Taking out the vocals', align: 'Timing the lyrics' },
			pill: { done: 'Done', working: 'Working', next: 'Next', failed: "Didn't work" },
			usually: (min: number) => (min < 1.5 ? 'About a minute' : `About ${Math.round(min)} minutes`),
			singsFirst: (who: string, two = false) => `If longer, ${who} ${two ? 'go' : 'goes'} first`,
			// `two`: a duet turn, so the verbs agree with "Priya & Mina". Their phone offers Try again and Pick another.
			errorFooter: (a: string, two = false) =>
				two ? `${a} keep their spot and pick another.` : `${a} keeps their spot and picks another.`
		},

		// -- C14 TV QR block overlays --
		qr: {
			headline: 'Scan to sing',
			waiting: 'Not yet',
			expired: 'Code expired',
			full: 'Full',
			joined: 'Joined',
			stayIn: 'Phones already in stay in'
		}
	}
} as const;

/** AR-39: the TV's sentence for a server notice `{ key: 'notice.<k>', ... }`; null for a key this build doesn't know. */
export function renderTvNotice(key: string, args: NoticeArgs): string | null {
	const k = key.startsWith('notice.') ? key.slice(7) : key;
	return (NOTICE_KEYS as readonly string[]).includes(k) ? t.tv.notice[k as NoticeKey](args) : null;
}

/** AR-39: the TV's line for a box warning key (`box.maker`); null when unknown. */
export function renderTvBox(key: string): string | null {
	const k = key.startsWith('box.') ? key.slice(4) : key;
	return (BOX_KEYS as readonly string[]).includes(k) ? t.tv.box[k as BoxKey] : null;
}
