// ENC-NGTV-001 (next-gen tv.md §4, AT-TV-02..04): the header's word, colour and state, for every moment and state.
import { describe, expect, test } from 'bun:test';
import type { PersonView } from '$lib/party/types';
import { t } from '$lib/copy/en-tv';
import { headerOf, stateOf, type HeaderState } from '$lib/tv/header/header';

const sam: PersonView = {
	id: 'p-sam',
	name: 'Sam',
	firstName: 'Sam',
	slot: 2,
	here: true,
	away: false,
	isHost: false,
	joinedAt: '2026-12-22T20:00:00Z',
	sungTonight: 0
};
const africa = { title: 'Africa', artist: 'Toto' };

describe('the moment', () => {
	test('Open mic in the lead colour, Up next in cyan, no singer', () => {
		expect(headerOf({ kind: 'open-mic' }, null)).toMatchObject({
			word: 'openMic',
			tone: 'var(--enc-color-accent-primary)'
		});
		const next = headerOf({ kind: 'up-next' }, null);
		expect(next).toMatchObject({ word: 'upNext', tone: 'var(--enc-color-accent-add)', dim: false, state: null });
		expect(next.who).toBeUndefined();
	});

	test('Nice one takes the last singer, unlit, in their colour', () => {
		const h = headerOf({ kind: 'nice-one', who: sam, song: africa }, null);
		expect(h).toMatchObject({ word: 'niceOne', tone: 'var(--enc-color-singer-2)', song: africa });
		expect(h.who).toEqual({ person: sam, partner: undefined, lit: false });
	});

	test('Singing and Get ready light the singer', () => {
		for (const kind of ['singing', 'get-ready'] as const) {
			const h = headerOf({ kind, who: sam, song: africa }, null);
			expect(h.who?.lit).toBe(true);
			expect(h.tone).toBe('var(--enc-color-accent-add)');
		}
	});

	test("#6054: the night's last song reads Last song, the singer and the song as Singing", () => {
		const h = headerOf({ kind: 'singing', who: sam, song: africa, last: true }, null);
		expect(h).toMatchObject({ word: 'lastSong', song: africa });
		expect(h.who?.lit).toBe(true);
		expect(t.tv.header.lastSong).toBe('Last song');
		expect(headerOf({ kind: 'singing', who: sam, song: africa }, null).word).toBe('singing');
	});
});

describe('header states', () => {
	test('AT-TV-02: Reconnecting in warn, with the retry, and the stage dims', () => {
		const h = headerOf({ kind: 'up-next' }, { kind: 'offline', retryInSec: 8 });
		expect(h).toMatchObject({ word: 'reconnecting', tone: 'var(--enc-color-status-warn-fg)', dim: true });
		expect(h.detail).toEqual({ kind: 'retry', sec: 8 });
		expect(t.tv.header.retry(8)).toBe('Trying again in 8 s');
	});

	test('AT-TV-03: Last call in lilac with the songs left', () => {
		const h = headerOf({ kind: 'up-next' }, { kind: 'last-call', left: 3 });
		expect(h).toMatchObject({ word: 'lastCall', tone: 'var(--enc-color-accent-late)', dim: false });
		expect(t.tv.header.left(3)).toBe('3 songs left');
		expect(t.tv.header.left(1)).toBe('1 song left');
	});

	test("AT-TV-04: Couldn't play names whose song", () => {
		const h = headerOf({ kind: 'up-next' }, { kind: 'couldnt-play', name: 'Sam' });
		expect(h).toMatchObject({ word: 'couldntPlay', tone: 'var(--enc-color-status-error-fg)' });
		expect(t.tv.header.songOf('Sam')).toBe("Sam's song");
	});

	test('one state at a time: the link, then a failed song, then the room', () => {
		const all: HeaderState[] = [
			{ kind: 'last-call', left: 2 },
			{ kind: 'couldnt-play', name: 'Sam' },
			{ kind: 'offline', retryInSec: 4 }
		];
		expect(stateOf(all, 'between')?.kind).toBe('offline');
		expect(stateOf(all.slice(0, 2), 'between')?.kind).toBe('couldnt-play');
		expect(stateOf(all.slice(0, 1), 'between')?.kind).toBe('last-call');
	});

	test('last call is Between only, and never with no songs left', () => {
		expect(stateOf([{ kind: 'last-call', left: 2 }], 'singing')).toBeNull();
		expect(stateOf([{ kind: 'last-call', left: 0 }], 'between')).toBeNull();
	});
});
