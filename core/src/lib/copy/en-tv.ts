// AR-37 / AR-37b: every TV string, plain ASCII, namespaced tv.<area>.<key>. The stage-words guard reads this file.
// Self-contained on purpose: the TV bundle does not pull in the phone catalogue.
import { BOX_KEYS, NOTICE_KEYS, type BoxKey, type NoticeArgs, type NoticeKey } from './keys';
import type { Phase, RoomControl } from '$lib/contract';
import { mmss, plural } from './format';

const PHASE: Record<Phase, string> = { warmup: 'Warm-up', peak: 'Peak', late: 'Late night' };
const CONTROL: Record<RoomControl, string> = {
	skip: 'skip',
	playback: 'pause and restart',
	sound: 'key and guide',
	line: 'the line',
	settings: 'turns and TV look',
	phases: 'night phases',
	crates: 'crates',
	screens: 'screens',
	people: 'people',
	night: 'end the night'
};
// #5676 `tv.skip.part.*`: "solo" is any break between two lines; an unknown part reads as one.
const part = (what?: string) => (what === 'intro' || what === 'outro' ? what : 'solo');
// The lilac card shows only with a turn in line (DL-BLD-177), so n is at least 1.
const songsLeft = (n: number) => (n === 1 ? ' Last song.' : ` ${n} songs left.`);

export const t = {
	tv: {
		// -- Cross-screen keys (01 section 8.1) --
		sign: { open: 'Open', upNext: 'Up next', lastCall: 'Last call' },
		code: (c: string) => `${c.slice(0, 4)} ${c.slice(4)}`,
		join: { label: 'Join' },
		// #5675 (DL-BLD-195): LineCard's round marker, G-20's words.
		line: { onHold: 'On hold', picking: 'Picking another song', round: (k: number) => `Round ${k}` },
		box: {
			maker: 'New songs on hold',
			storage: 'The box is nearly full'
		},
		host: {
			is: (a: string) => [a, ' is host'] as const,
			locks: (list: string[]) => `${list.join(', ')} locked`,
			lockAll: 'Everything locked',
			// 3 to 9 of the 10 locked, C-23's plate wording (TVS-19, DL-BLD-318).
			lockCount: (n: number, total: number) => `${n} of ${total} locked`,
			// The controls as the lock line names them, in a list ("Skip, Line locked", SHARED TVS-19).
			control: {
				skip: 'Skip',
				playback: 'Playback',
				sound: 'Key and guide',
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
			join: (n: NoticeArgs) => `${n.by} joined`,
			skip: (n: NoticeArgs) => `${n.by} skipped the song`,
			skipGap: (n: NoticeArgs) => `${n.by} skipped the ${part(n.what)}`,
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
			duetSolo: (n: NoticeArgs) => `${n.by} is singing solo`,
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
		// T-06 notice band: the chip is a node, so the sentence comes back in parts around it. With no one to name
		// (no actor on the notice), the sentence stands alone.
		band: {
			skipped: <C>(chip?: C) => (chip === undefined ? ['Song skipped'] : [chip, ' skipped the song']),
			paused: <C>(chip?: C) => (chip === undefined ? ['Paused'] : ['Paused by ', chip]),
			failed: (a?: string) => (a ? `${a}'s song couldn't play` : "The song couldn't play"),
			back: 'Connected again'
		},
		react: { clap: 'Clap', love: 'Love', fire: 'On fire', star: 'Star', again: 'Again!' },
		copy: { words: 'Words only' },
		// The lazy screens' own words (T-05, T-08 to T-16) are en-tv-screens.ts's; T-03's stay here, T-02 shares them.
		// R8 allowlist: the one TV string that names the app (T-09).
		phase: { peak: { word: 'Encore!' } },

		// -- T-07 tap for sound (T-07 section 9; OD-18 keeps this body, R8 keeps the app's name out) --
		t07: {
			// #4657: the button says what to do, so the hero says why.
			hero: 'Sound is off',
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
				first: (n: number, who: string, duet = false) => `${n} here - ${who} ${duet ? 'sing' : 'sings'} first`,
				pick: (n: number) => `${n} here - pick a song on your phone`
			}
		},

		// -- T-02 lobby / between songs (T-02 section 9) --
		t02: {
			joinAt: (addr: string) => `Join at ${addr}`,
			more: (n: number) => `+ ${n} more`,
			micFree: 'The mic is free',
			micFreeSub: 'Pick a song on your phone',
			nextUp: 'Up next',
			niceOne: (who: string) => `Nice one, ${who}`,
			upForGrabs: 'Up for grabs',
			// The first part is bold.
			warmCard: ['Come on in.', ' Pick an easy one.'] as const,
			// An empty line counts nothing: "0 songs left" is no news (#4078).
			late: {
				coming: (n: number) => ['One more?', ` Last call soon.${songsLeft(n)}`] as const,
				lastCall: (n: number) => ['One more?', ` No new songs.${songsLeft(n)}`] as const
			},
			// The ticker (R4C-06, #3855) with the TV's ASCII "-"; the first part is bold. The count is the people who
			// cheered that song (the recap's `cheers`, as the phone's "7 people", R5-95). The dash and count are kept
			// whole, and only the count is bold.
			ticker: {
				loudest: (song: string, n: number) => ['Loudest:', ` ${song} `, '- ', plural(n, 'person', 'people')] as const,
				newest: 'Newest here',
				last: (song: string) => ['Last song:', ` ${song}`] as const
			},
			openDuet: {
				// The owner's words (2026-12-07, #5006 ruling 3); the card's layout makes them fit, not the words.
				title: 'Open: anyone?',
				// The name and the song are bold; a song the room doesn't hold drops its clause. The card draws the song
				// (clamped) and the instruction (never clamped) on lines of their own (#5040).
				body: (a: string, song: string) =>
					song
						? { who: a, ask: ' needs a partner for', song: `${song}.`, say: 'Say yes on your phone.' }
						: { who: a, ask: ' needs a partner.', song: '', say: 'Say yes on your phone.' }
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
		// T-02's Who's here row (04 section 3, DL-OWN-23): the label, then the bubbles and their count.
		whosHere: {
			label: "Who's here",
			count: (n: number) => `${n} here`
		},

		// -- C11 TV lyric stage (T-04 section 9, T-14) --
		t04: {
			nextUp: 'Up next',
			getReady: 'Get ready',
			thenAgain: 'Then again',
			lastSong: 'Last song of the night',
			/** A song with no artist is its title alone: no stray " -". */
			titleArtist: (title: string, artist: string) => (artist ? `${title} - ${artist}` : title),
			both: 'Both',
			instrumental: (s: number) => `Instrumental - ${mmss(s)}`,
			singOut: 'Sing your heart out',
			noLyrics: 'No lyrics',
			catchingUp: 'Catching up',
			reconnecting: 'Reconnecting...'
		},
		// -- The header's cheers column (TvReacts, NEW-08, #6055) --
		cheer: {
			/** The settle: the newest cheer's first name, then how many more. */
			more: (n: number) => `+${n}`,
			/** One sender's combo, "Jo x12" (plain ASCII for the TV). */
			combo: (n: number) => `x${n}`,
			/** Tiers 3-4: the song's running count under the lyrics, "x48", and its spoken label (cheers.md §5). */
			tally: (n: number) => `x${n}`,
			tallyLabel: (n: number) => (n === 1 ? '1 cheer' : `${n} cheers`)
		},

		// -- Next-gen Between and the You're up splash (next-gen tv.md section 5); "+ N more" and "Then" are t02's and t03's --
		// tv.md §2 between-cheers: the count is the big number, the word under it ("1 cheer", "23 cheers").
		between: { whosNext: "Who's next?", cheers: (n: number) => (n === 1 ? 'cheer' : 'cheers') },
		splash: { kick: "You're up", startsIn: 'Starts in' },

		// -- T-03 singer intro (T-03 section 9) --
		t03: {
			nowSinging: 'Now singing',
			together: 'Singing together',
			/** §5 Calling (DL-BLD-315, #5161): the singer has no Start to tap, so the TV calls them. */
			calling: 'Calling',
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

		// -- Next-gen TV header (ENC-NGTV-001, tv.md §5): one word, then the dim words a state carries --
		header: {
			label: 'Now',
			openMic: 'Open mic',
			upNext: 'Up next',
			niceOne: 'Nice one',
			singing: 'Singing',
			lastSong: 'Last song',
			getReady: 'Get ready',
			then: 'Then',
			reconnecting: 'Reconnecting',
			couldntPlay: "Couldn't play",
			paused: 'Paused',
			skipped: 'Skipped',
			lastCall: 'Last call',
			left: (n: number) => (n === 1 ? '1 song left' : `${n} songs left`),
			songOf: (a?: string) => (a ? `${a}'s song` : 'The song'),
			retry: (s: number) => `Trying again in ${s} s`,
			join: (code: string, n: number) => `Join ${code}, ${n} here`,
			cheers: 'Cheers'
		},
		// -- Next-gen Singing (ENC-NGTV-004, tv.md §5): the duet key's label --
		singing: { key: 'Who sings which mark' },

		// -- C14 TV QR block overlays --
		qr: {
			headline: 'Scan to sing',
			waiting: 'Not yet',
			expired: 'Code expired',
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
