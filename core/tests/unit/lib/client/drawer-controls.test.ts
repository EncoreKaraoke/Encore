import { expect, test } from 'bun:test';
import { capOf, cardCompact, hostStateOf, opensInMin, skipActionOf } from '$lib/client/drawer/controls';

// ENC-NOW-305 (H-05 §4-§6): the drawer's room controls read off the party store.

test('H-05-AT-15 C-DRW-05: compact only at The line on a short screen, until ▾', () => {
	const base = { at: 'line', on: true, expanded: false, innerHeight: 640 } as const;
	expect(cardCompact(base)).toBe(true);
	// Only a song's card: nothing on, or before the party starts, it stays whole (app.js `cmp`).
	expect(cardCompact({ ...base, on: false })).toBe(false);
	expect(cardCompact({ ...base, innerHeight: 719 })).toBe(true);
	expect(cardCompact({ ...base, innerHeight: 720 })).toBe(false);
	expect(cardCompact({ ...base, innerHeight: 844 })).toBe(false);
	expect(cardCompact({ ...base, expanded: true })).toBe(false);
	// Never when opened at the song card.
	expect(cardCompact({ ...base, at: 'song' })).toBe(false);
});

test('H-05 §4 cap(): offline, then nothing on or pre-party, then canRoom; your own song’s controls are yours', () => {
	const base = {
		online: true,
		playing: true,
		started: true,
		part: null,
		caps: { playback: 'locked', skip: 'yes', sound: 'locked' }
	} as const;
	expect(capOf('playback', base)).toBe('locked');
	expect(capOf('skip', base)).toBe('yes');
	expect(capOf('playback', { ...base, part: 'singer' })).toBe('yes');
	// #5852: the server never locks a singer's own key and guide, nor a joined partner's (DL-BLD-188).
	expect(capOf('sound', { ...base, part: 'singer' })).toBe('yes');
	expect(capOf('sound', { ...base, part: 'partner' })).toBe('yes');
	expect(capOf('playback', { ...base, part: 'partner' })).toBe('locked');
	expect(capOf('sound', base)).toBe('locked');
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
