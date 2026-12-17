import { expect, test } from 'bun:test';
import { capOf, cardCompact, hostStateOf, opensInMin, skipActionOf } from '$lib/client/drawer/controls';

// ENC-NOW-305 (H-05 §4-§6): the drawer's room controls read off the party store.

test('H-05-AT-15 C-DRW-05: compact only at The line on a short or 130 % screen, until ▾', () => {
	const base = { at: 'line', on: true, expanded: false, innerHeight: 640, textSize: 100 } as const;
	expect(cardCompact(base)).toBe(true);
	// Only a song's card: nothing on, or before the party starts, it stays whole (app.js `cmp`).
	expect(cardCompact({ ...base, on: false })).toBe(false);
	expect(cardCompact({ ...base, innerHeight: 844, textSize: 130 })).toBe(true);
	expect(cardCompact({ ...base, innerHeight: 844 })).toBe(false);
	expect(cardCompact({ ...base, expanded: true })).toBe(false);
	// Never when opened at the song card.
	expect(cardCompact({ ...base, at: 'song' })).toBe(false);
});

test('H-05 §4 cap(): offline, then nothing on or pre-party, then canRoom; your own song’s Restart and Pause are yours', () => {
	const base = {
		online: true,
		playing: true,
		started: true,
		mine: false,
		caps: { playback: 'locked', skip: 'yes' }
	} as const;
	expect(capOf('playback', base)).toBe('locked');
	expect(capOf('skip', base)).toBe('yes');
	expect(capOf('playback', { ...base, mine: true })).toBe('yes');
	// #5674: your own song's key and guide are yours too; anyone else's follows the `sound` lock.
	expect(capOf('sound', { ...base, caps: { sound: 'locked' } })).toBe('locked');
	expect(capOf('sound', { ...base, caps: { sound: 'locked' }, mine: true })).toBe('yes');
	expect(capOf('skip', { ...base, online: false })).toBe('offline');
	expect(capOf('skip', { ...base, playing: false })).toBe('none');
	expect(capOf('skip', { ...base, started: false })).toBe('none');
	expect(capOf('night', base)).toBe('none');
});

test('H-05-AT-10, AT-11: Skip on your song ends it; "Only the singer" tells everyone but the host; else it skips', () => {
	expect(skipActionOf({ mine: true, whoCanSkip: 'singer', isHost: false })).toBe('end');
	expect(skipActionOf({ mine: false, whoCanSkip: 'singer', isHost: false })).toBe('rule');
	expect(skipActionOf({ mine: false, whoCanSkip: 'singer', isHost: true })).toBe('skip');
	expect(skipActionOf({ mine: false, whoCanSkip: 'everyone', isHost: false })).toBe('skip');
});

test('H-05 Room sheet host row and a quiet host’s minutes', () => {
	const name = () => 'Alex';
	expect(hostStateOf(null, 's-me', name)).toEqual({ kind: 'none' });
	expect(hostStateOf({ by: { singerId: 's-me' } }, 's-me', name)).toEqual({ kind: 'me' });
	expect(hostStateOf({ by: { singerId: 's-alex' }, away: {} }, 's-me', name)).toEqual({
		kind: 'other',
		name: 'Alex',
		quiet: true
	});
	const t0 = Date.parse('2026-12-04T21:00:00Z');
	expect(opensInMin({ opensAt: '2026-12-04T21:04:10Z' }, t0)).toBe(5);
	expect(opensInMin({ opensAt: '2026-12-04T20:59:00Z' }, t0)).toBe(1);
	expect(opensInMin(undefined, t0)).toBeNull();
});
