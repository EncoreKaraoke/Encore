// #5740: an Undo whose command throws is rolled back with it (#5428 slice 6), so its token is not spent and its kept
// turn is still kept: the next tap undoes. Before, the token was spent and the kept row dropped, so the second tap
// read `undo_expired` and the turn stayed out.
import { expect, test } from 'bun:test';
import type { HubDeps } from '$lib/server/realtime/hub';
import { runLineCmd } from '$lib/server/realtime/line-cmd';
import { createLineUndo } from '$lib/server/realtime/line-undo';
import { handlePlayerCommand } from '$lib/server/realtime/player';
import { createPlayback } from '$lib/server/realtime/playback-cmd';
import { createSigner } from '$lib/server/signed-token';
import { AuthoritativeState } from '$lib/server/state/store';
import { EMPTY_SONG_PROFILE, type Media, type QueueEntry } from '$lib/contract';

const media: Media = {
	id: 'm1',
	source: 'youtube',
	sourceRef: 'x',
	title: 'm1',
	durationSec: 100,
	stemStatus: 'ready',
	lyricsStatus: 'ready',
	instrumentalRef: 'derived/stems/m1-instrumental.flac',
	songProfile: EMPTY_SONG_PROFILE
};
let seq = 0;
const entry = (id: string): QueueEntry => ({
	id,
	mediaId: 'm1',
	singerId: id,
	status: 'queued',
	rotationSeq: seq,
	addedAt: ++seq
});

function room() {
	const state = new AuthoritativeState();
	const base: Omit<HubDeps, 'actorSingerId'> = {
		state,
		publish: () => {},
		mediaById: new Map([['m1', media]]),
		roomGate: () => ({ ok: true }),
		getSettings: () => ({ room: { whoCanSkip: 'everyone' } }) as ReturnType<NonNullable<HubDeps['getSettings']>>
	};
	const as = (actorSingerId: string, over: Partial<HubDeps> = {}): HubDeps => ({ ...base, actorSingerId, ...over });
	const now = 1_000_000;
	const signer = createSigner(undefined, () => now);
	const undo = createLineUndo(
		signer,
		() => now,
		(u) => state.onRollback(u)
	);
	return { state, as, now, undo, playback: createPlayback(signer, () => now) };
}

/** The undo's last hook throws, as a write that fails after the line moved does. */
const failing: Partial<HubDeps> = {
	onEntryAdded: () => {
		throw new Error('SQLITE_FULL: database or disk is full');
	}
};

test('a line Undo whose command throws can be tapped again, and the turn comes back', () => {
	const { state, as, now, undo } = room();
	state.hydrate([entry('theo'), entry('ana')], null);
	const was = { entries: [...state.entries], nowTurnId: state.playback.currentEntryId, stage: state.stageTurns };
	expect(runLineCmd('op-1', { op: 'line.remove', turnId: 'ana' }, as('theo'), { now })).toEqual({ ok: true });
	const token = undo.tokenFor('line.remove', 'ana', was, 'theo');
	if (!token) throw new Error('no token');

	expect(() => state.atomically(() => undo.undo(token, 'u1', as('theo', failing)))).toThrow('SQLITE_FULL');
	expect(state.entries.some((e) => e.id === 'ana')).toBe(false);

	expect(state.atomically(() => undo.undo(token, 'u2', as('theo')))).toEqual({ ok: true });
	expect(state.entries.some((e) => e.id === 'ana')).toBe(true);
});

test('#5774: a remove whose command threw keeps no row, so its token undoes nothing', () => {
	const { state, as, now, undo } = room();
	state.hydrate([entry('theo'), entry('ana')], null);
	const was = { entries: [...state.entries], nowTurnId: state.playback.currentEntryId, stage: state.stageTurns };
	let token: ReturnType<typeof undo.tokenFor>;
	expect(() =>
		state.atomically(() => {
			runLineCmd('op-1', { op: 'line.remove', turnId: 'ana' }, as('theo'), { now });
			token = undo.tokenFor('line.remove', 'ana', was, 'theo');
			throw new Error('part-way');
		})
	).toThrow('part-way');
	if (!token) throw new Error('no token');
	expect(state.entries.some((e) => e.id === 'ana')).toBe(true);
	// Removed for real, with no Undo of its own: the token that never went out must not bring it back.
	state.atomically(() => runLineCmd('op-2', { op: 'line.remove', turnId: 'ana' }, as('theo'), { now }));
	expect(state.atomically(() => undo.undo(token!, 'u1', as('theo')))).toEqual({ ok: false, code: 'undo_expired' });
	expect(state.entries.some((e) => e.id === 'ana')).toBe(false);
});

test("a skip's Undo whose command throws can be tapped again, and the song is back on stage", () => {
	const { state, as, playback } = room();
	state.hydrate([entry('theo'), entry('ana')], null);
	handlePlayerCommand({ cmd: 'play' }, as('theo'));
	expect(state.playback.currentEntryId).toBe('theo');
	// Bo, whose own turn is not the next, skips Theo's song.
	const skipped = playback.run({ op: 'play.skip', turnId: 'theo' }, as('bo'));
	if (!skipped.ok || !skipped.undo) throw new Error('no skip Undo');
	expect(state.playback.currentEntryId).not.toBe('theo');

	expect(() => state.atomically(() => playback.undo(skipped.undo!, 'u1', as('bo', failing)))).toThrow('SQLITE_FULL');
	expect(state.playback.currentEntryId).not.toBe('theo');

	expect(state.atomically(() => playback.undo(skipped.undo!, 'u2', as('bo')))).toEqual({ ok: true });
	expect(state.playback.currentEntryId).toBe('theo');
});

test("#5743: a skip's Undo puts the song back in the key and guide the room had set, not the turn's own", () => {
	const { state, as, playback } = room();
	state.hydrate([entry('theo'), entry('ana')], null);
	handlePlayerCommand({ cmd: 'play' }, as('theo'));
	// Bo changes the key of Theo's song on stage (#5674), then skips it. (This song has no guide track to turn.)
	expect(handlePlayerCommand({ cmd: 'key', semitones: 2, entryId: 'theo' }, as('bo'))).toBeNull();
	const skipped = playback.run({ op: 'play.skip', turnId: 'theo' }, as('bo'));
	if (!skipped.ok || !skipped.undo) throw new Error('no skip Undo');
	expect(state.atomically(() => playback.undo(skipped.undo!, 'u1', as('bo')))).toEqual({ ok: true });
	expect(state.playback).toMatchObject({ currentEntryId: 'theo', keyShift: 2 });
});

test('a skip whose command throws leaves the skip before it as the one to take back', () => {
	const { state, as, playback } = room();
	state.hydrate([entry('theo'), entry('ana'), entry('cy')], null);
	handlePlayerCommand({ cmd: 'play' }, as('theo'));
	const first = playback.run({ op: 'play.skip', turnId: 'theo' }, as('bo'));
	if (!first.ok || !first.undo) throw new Error('no skip Undo');
	const next = state.playback.currentEntryId!;

	// A second skip, of the song after it, whose command then throws: the stage is as the first skip left it.
	expect(() =>
		state.atomically(() => {
			playback.run({ op: 'play.skip', turnId: next }, as('bo'));
			throw new Error('part-way');
		})
	).toThrow('part-way');
	expect(state.playback.currentEntryId).toBe(next);

	expect(state.atomically(() => playback.undo(first.undo!, 'u1', as('bo')))).toEqual({ ok: true });
	expect(state.playback.currentEntryId).toBe('theo');
});
