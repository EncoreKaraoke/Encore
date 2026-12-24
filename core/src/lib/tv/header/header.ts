// ENC-NGTV-001 (next-gen tv.md §4, DL-BLD-328/329): what the one TV header says. Pure, so every moment and state is
// tested without a page. Only the left slot and the thread's colour change; the cheers column and the anchor never move.
import type { PersonView, SongView } from '$lib/party/types';
import { slotColour } from '$lib/components/enc/singer/singer';

/** The screen's own moment, when no header state is up. */
export type Moment =
	| { kind: 'open-mic' }
	| { kind: 'up-next' }
	| { kind: 'nice-one'; who: PersonView; partner?: PersonView; song?: Pick<SongView, 'title' | 'artist'> }
	| {
			kind: 'singing';
			who: PersonView;
			partner?: PersonView;
			song: Pick<SongView, 'title' | 'artist'>;
			/** The night's last song (#6054 ruling): the word reads Last song. */
			last?: boolean;
	  }
	| { kind: 'get-ready'; who: PersonView; partner?: PersonView; song?: Pick<SongView, 'title' | 'artist'> };

/** A header state over the moment (tv.md §4 Header states). `paused` and `skipped` keep T-06's two other bands. */
export type HeaderState =
	| { kind: 'offline'; retryInSec: number }
	| { kind: 'couldnt-play'; name?: string }
	| { kind: 'paused'; by?: PersonView }
	| { kind: 'skipped'; by?: PersonView }
	| { kind: 'last-call'; left: number };

export type Word = 'openMic' | 'upNext' | 'niceOne' | 'singing' | 'lastSong' | 'getReady' | HeaderStateWord;
type HeaderStateWord = 'reconnecting' | 'couldntPlay' | 'paused' | 'skipped' | 'lastCall';

export interface Header {
	word: Word;
	/** The moment's colour: the word and the thread. */
	tone: string;
	/** The singer chip after the word, lit while they sing. */
	who?: { person: PersonView; partner?: PersonView; lit: boolean };
	song?: Pick<SongView, 'title' | 'artist'>;
	/** The dim words after a state's word ("3 songs left", "Sam's song", "Trying again in 8 s"). */
	detail?: { kind: 'left'; n: number } | { kind: 'song-of'; name?: string } | { kind: 'retry'; sec: number };
	/** Whether the stage and the anchor dim (Reconnecting). */
	dim: boolean;
	state: HeaderState['kind'] | null;
}

const TONE = {
	primary: 'var(--enc-color-accent-primary)',
	add: 'var(--enc-color-accent-add)',
	late: 'var(--enc-color-accent-late)',
	warn: 'var(--enc-color-status-warn-fg)',
	error: 'var(--enc-color-status-error-fg)'
} as const;

/** Which state wins when several are true: the link first, then a song that failed, then the room's own. */
const ORDER: HeaderState['kind'][] = ['offline', 'couldnt-play', 'paused', 'skipped', 'last-call'];

/** The one state the header shows, or none. Last call is Between's only: mid-song the header keeps the singer. */
export function stateOf(states: readonly HeaderState[], screen: 'between' | 'singing'): HeaderState | null {
	const live = states.filter((s) => !(s.kind === 'last-call' && (screen === 'singing' || s.left < 1)));
	return ORDER.map((k) => live.find((s) => s.kind === k)).find((s) => !!s) ?? null;
}

export function headerOf(moment: Moment, state: HeaderState | null): Header {
	if (state) return stateHeader(state);
	switch (moment.kind) {
		case 'open-mic':
			return { word: 'openMic', tone: TONE.primary, dim: false, state: null };
		case 'up-next':
			return { word: 'upNext', tone: TONE.add, dim: false, state: null };
		case 'nice-one':
			return {
				word: 'niceOne',
				tone: slotColour(moment.who.slot),
				who: { person: moment.who, partner: moment.partner, lit: false },
				song: moment.song,
				dim: false,
				state: null
			};
		case 'singing':
		case 'get-ready':
			return {
				word: moment.kind === 'get-ready' ? 'getReady' : moment.last ? 'lastSong' : 'singing',
				tone: TONE.add,
				who: { person: moment.who, partner: moment.partner, lit: true },
				song: moment.song,
				dim: false,
				state: null
			};
	}
}

function stateHeader(s: HeaderState): Header {
	switch (s.kind) {
		case 'offline':
			return {
				word: 'reconnecting',
				tone: TONE.warn,
				detail: { kind: 'retry', sec: s.retryInSec },
				dim: true,
				state: s.kind
			};
		case 'couldnt-play':
			return {
				word: 'couldntPlay',
				tone: TONE.error,
				detail: { kind: 'song-of', name: s.name },
				dim: false,
				state: s.kind
			};
		case 'paused':
		case 'skipped':
			return {
				word: s.kind,
				tone: TONE.warn,
				who: s.by ? { person: s.by, lit: false } : undefined,
				dim: false,
				state: s.kind
			};
		case 'last-call':
			return { word: 'lastCall', tone: TONE.late, detail: { kind: 'left', n: s.left }, dim: false, state: s.kind };
	}
}
