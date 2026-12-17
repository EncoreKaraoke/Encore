// While a song plays, its key and guide are the room's `sound` control (#5674), as the transport is `playback`: open
// to everyone, and under the host's lock the singer's and the host's alone. A locked change does nothing, broadcasts
// nothing, and only the sender hears why (`player:locked`).
import { test, expect } from 'bun:test';
import { handlePlayerCommand } from '$lib/server/realtime/player';
import { AuthoritativeState } from '$lib/server/state/store';
import { type HubDeps } from '$lib/server/realtime/hub';
import { type ServerEvent, type Media, type QueueEntry, EMPTY_SONG_PROFILE } from '$lib/contract';

const media = (id: string): Media => ({
	id,
	source: 'youtube',
	sourceRef: id,
	title: id,
	durationSec: 100,
	stemStatus: 'ready',
	lyricsStatus: 'ready',
	instrumentalRef: `derived/stems/${id}-instrumental.flac`,
	guideMixRef: `derived/stems/${id}-guide-mix.flac`,
	songProfile: EMPTY_SONG_PROFILE
});
const HOST = { by: { singerId: 'ana' }, since: '', locks: ['sound' as const], all: false };
let seq = 0;
const entry = (id: string, mediaId: string, singerId: string): QueueEntry => ({
	id,
	mediaId,
	singerId,
	status: 'queued',
	rotationSeq: -1,
	addedAt: ++seq
});

/** Maya singing, Theo next. `actor` is whose socket the commands come from. */
function room(actor: string | undefined) {
	const published: ServerEvent[] = [];
	const toOrigin: ServerEvent[] = [];
	const state = new AuthoritativeState();
	const deps: HubDeps = {
		state,
		publish: (e) => published.push(e),
		mediaById: new Map(['m1', 'm2'].map((id) => [id, media(id)])),
		actorSingerId: actor
	};
	state.applyQueueOp({ op: 'line.add', entry: entry('maya-song', 'm1', 'maya') });
	state.applyQueueOp({ op: 'line.add', entry: entry('theo-song', 'm2', 'theo') });
	handlePlayerCommand({ cmd: 'play' }, deps);
	published.length = 0;
	const send = (e: ServerEvent) => toOrigin.push(e);
	return { state, deps, published, toOrigin, send };
}

test('the singer changes their own key and guide', () => {
	const { state, deps, published, toOrigin, send } = room('maya');
	handlePlayerCommand({ cmd: 'key', semitones: 2, entryId: 'maya-song' }, deps, send);
	handlePlayerCommand({ cmd: 'guide', level: 0.4, entryId: 'maya-song' }, deps, send);
	expect(state.playback).toMatchObject({ keyShift: 2, guideLevel: 0.4 });
	expect(published.filter((e) => e.type === 'playback:state')).toHaveLength(2);
	expect(toOrigin).toEqual([]);
});

test('another guest changes the key and guide of the song on stage while nothing is locked', () => {
	const { state, deps, published, toOrigin, send } = room('theo');
	handlePlayerCommand({ cmd: 'key', semitones: -1, entryId: 'maya-song' }, deps, send);
	handlePlayerCommand({ cmd: 'guide', level: 0.9, entryId: 'maya-song' }, deps, send);
	expect(state.playback).toMatchObject({ keyShift: -1, guideLevel: 0.9 });
	expect(published.filter((e) => e.type === 'playback:state')).toHaveLength(2);
	expect(toOrigin).toEqual([]);
});

test('under the host’s `sound` lock, another guest’s key and guide are refused, told to the sender only', () => {
	const { state, deps, published, toOrigin, send } = room('theo');
	const asked: string[] = [];
	const locked: HubDeps = {
		...deps,
		roomGate: (c) => (asked.push(c), c === 'sound' ? { ok: false, code: 'locked', host: HOST } : { ok: true })
	};
	const rev = state.rev;
	expect(handlePlayerCommand({ cmd: 'key', semitones: 2, entryId: 'maya-song' }, locked, send)).toBe('locked');
	expect(handlePlayerCommand({ cmd: 'guide', level: 0.9, entryId: 'maya-song' }, locked, send)).toBe('locked');
	expect(asked).toEqual(['sound', 'sound']);
	expect(state.playback).toMatchObject({ keyShift: 0, guideLevel: null });
	expect(state.rev).toBe(rev);
	expect(published).toEqual([]);
	expect(toOrigin).toEqual([
		{ type: 'player:locked', cmd: 'key' },
		{ type: 'player:locked', cmd: 'guide' }
	]);
	// The lock is `sound` alone: the transport stays open.
	handlePlayerCommand({ cmd: 'pause' }, locked, send);
	expect(state.playback.isPlaying).toBe(false);
});

test('#5674: someone else’s key and guide play live, but the turn ends remembering only the singer’s own', () => {
	const { state, deps, send } = room('theo');
	const ended: { keyShift: number; guideLevel: number | null }[] = [];
	const theo: HubDeps = { ...deps, onTurnEnded: (_e, _end, endedWith) => ended.push(endedWith) };
	const maya: HubDeps = { ...theo, actorSingerId: 'maya' };
	handlePlayerCommand({ cmd: 'key', semitones: 2, entryId: 'maya-song' }, maya, send);
	handlePlayerCommand({ cmd: 'key', semitones: -3, entryId: 'maya-song' }, theo, send);
	handlePlayerCommand({ cmd: 'guide', level: 0.9, entryId: 'maya-song' }, theo, send);
	handlePlayerCommand({ cmd: 'guide', level: 0.2, entryId: 'maya-song' }, maya, send);
	// Live: the last change, whoever made it.
	expect(state.playback).toMatchObject({ keyShift: -3, guideLevel: 0.2 });
	handlePlayerCommand({ cmd: 'skip', entryId: 'maya-song' }, maya, send);
	// Remembered: Maya's own key (+2, from before Theo's) and her own guide.
	expect(ended).toEqual([{ keyShift: 2, guideLevel: 0.2 }]);
	// The next turn starts clean: its singer's own change alone is what it ends with.
	handlePlayerCommand({ cmd: 'key', semitones: 1, entryId: 'theo-song' }, theo, send);
	handlePlayerCommand({ cmd: 'skip', entryId: 'theo-song' }, theo, send);
	expect(ended[1]).toEqual({ keyShift: 1, guideLevel: null });
});

test('#5674: the key and guide name who set them, the singer too, until the next song', () => {
	const { state, deps, send } = room('theo');
	const maya: HubDeps = { ...deps, actorSingerId: 'maya' };
	const admin: HubDeps = { ...deps, actorSingerId: undefined };
	expect(state.playback).toMatchObject({ keyBy: null, guideBy: null });
	handlePlayerCommand({ cmd: 'key', semitones: 2, entryId: 'maya-song' }, deps, send);
	handlePlayerCommand({ cmd: 'guide', level: 0.9, entryId: 'maya-song' }, deps, send);
	expect(state.playback).toMatchObject({ keyShift: 2, keyBy: 'theo', guideLevel: 0.9, guideBy: 'theo' });
	// A change that moves nothing names nobody new; the admin channel's names no person.
	handlePlayerCommand({ cmd: 'key', semitones: 2, entryId: 'maya-song' }, admin, send);
	expect(state.playback.keyBy).toBe('theo');
	handlePlayerCommand({ cmd: 'guide', level: 0.5, entryId: 'maya-song' }, admin, send);
	expect(state.playback.guideBy).toBeNull();
	// The singer's own change, an Undo included, names her: her sheet stops saying "Theo changed this.". The guide's
	// name stays apart.
	handlePlayerCommand({ cmd: 'guide', level: 0.7, entryId: 'maya-song' }, deps, send);
	handlePlayerCommand({ cmd: 'key', semitones: 0, entryId: 'maya-song' }, maya, send);
	expect(state.playback).toMatchObject({ keyShift: 0, keyBy: 'maya', guideBy: 'theo' });
	// The next song starts naming nobody.
	handlePlayerCommand({ cmd: 'skip', entryId: 'maya-song' }, maya, send);
	expect(state.playback).toMatchObject({ currentEntryId: 'theo-song', keyBy: null, guideBy: null });
});

test('#5674: a locked change names nobody', () => {
	const { state, deps, send } = room('theo');
	const locked: HubDeps = { ...deps, roomGate: () => ({ ok: false, code: 'locked', host: HOST }) };
	handlePlayerCommand({ cmd: 'key', semitones: 2, entryId: 'maya-song' }, locked, send);
	expect(state.playback).toMatchObject({ keyShift: 0, keyBy: null });
});

test('the singer’s own key and guide are never locked: the gate is not asked', () => {
	const { state, deps, toOrigin, send } = room('maya');
	const locked: HubDeps = { ...deps, roomGate: () => ({ ok: false, code: 'locked', host: HOST }) };
	handlePlayerCommand({ cmd: 'key', semitones: 2, entryId: 'maya-song' }, locked, send);
	handlePlayerCommand({ cmd: 'guide', level: 0.2, entryId: 'maya-song' }, locked, send);
	expect(state.playback).toMatchObject({ keyShift: 2, guideLevel: 0.2 });
	expect(toOrigin).toEqual([]);
});

test('the transport stays with everyone while nothing is locked: another guest pauses, restarts, seeks and skips', () => {
	const { state, deps, toOrigin, send } = room('theo');
	handlePlayerCommand({ cmd: 'pause' }, deps, send);
	expect(state.playback.isPlaying).toBe(false);
	handlePlayerCommand({ cmd: 'restart', entryId: 'maya-song' }, deps, send);
	expect(state.playback.isPlaying).toBe(true);
	// D-02: a seek is the `playback` control too, open to everyone while the room's host has not locked it.
	handlePlayerCommand({ cmd: 'seek', positionSec: 42, entryId: 'maya-song' }, deps, send);
	expect(state.playback.positionSec).toBe(42);
	handlePlayerCommand({ cmd: 'skip', entryId: 'maya-song' }, deps, send);
	expect(state.playback.currentEntryId).toBe('theo-song');
	expect(toOrigin).toEqual([]);
});

test('the rule follows the song: after a skip, the lock holds the last singer and not the new one', () => {
	const { state, deps, toOrigin, send } = room('maya');
	const locked = (actorSingerId: string): HubDeps => ({
		...deps,
		actorSingerId,
		roomGate: () => ({ ok: false, code: 'locked', host: HOST })
	});
	handlePlayerCommand({ cmd: 'skip', entryId: 'maya-song' }, deps);
	handlePlayerCommand({ cmd: 'key', semitones: 3, entryId: 'theo-song' }, locked('maya'), send);
	expect(state.playback.keyShift).toBe(0);
	expect(toOrigin).toEqual([{ type: 'player:locked', cmd: 'key' }]);
	handlePlayerCommand({ cmd: 'key', semitones: 3, entryId: 'theo-song' }, locked('theo'));
	expect(state.playback.keyShift).toBe(3);
});

test('a current id naming no entry has no singer to name: refused stale (#5755), not a singer-only notice', () => {
	const { state, deps, toOrigin, send } = room('theo');
	state.setPlayback({ currentEntryId: 'ghost' });
	expect(handlePlayerCommand({ cmd: 'key', semitones: 2, entryId: 'ghost' }, deps, send)).toBe('stale');
	expect(state.playback.keyShift).toBe(0);
	expect(toOrigin).toEqual([{ type: 'player:stale', cmd: 'key' }]);
});

test('a stale key tap is still told as stale, not as someone else’s song', () => {
	const { deps, toOrigin, send } = room('theo');
	handlePlayerCommand({ cmd: 'skip', entryId: 'maya-song' }, deps);
	handlePlayerCommand({ cmd: 'key', semitones: 1, entryId: 'maya-song' }, deps, send);
	expect(toOrigin).toEqual([{ type: 'player:stale', cmd: 'key' }]);
});
