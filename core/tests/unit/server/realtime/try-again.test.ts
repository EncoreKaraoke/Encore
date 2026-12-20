// Proposal 11, PR 2, and D-11: the singer's way back from a song the TV could not play. The turn goes `picking`;
// `turn.retry` puts it back `queued`, playing next from the spot it kept, until it has spent `MAX_RETRIES`; `line.swap`
// with a ready song sets it `queued` in the same place, and a new song starts the count again.
import { test, expect, jest } from 'bun:test';
import { HOLD_FALLBACK_MS, handlePlayerCommand, handleTelemetry, reconcileOnReady } from '$lib/server/realtime/player';
import { handleQueueCommand, type HubDeps } from '$lib/server/realtime/hub';
import { validateCommand } from '$lib/server/realtime/queue-refusals';
import { nextPlayable } from '$lib/server/rotation';
import { AuthoritativeState } from '$lib/server/state/store';
import { openDb } from '$lib/server/db/index';
import { runMigrations, hydrate } from '$lib/server/db/migrate';
import { seedRows } from '$lib/server/db/test-db';
import { sqlitePersistence } from '$lib/server/state/persistence-repository';
import { EMPTY_SONG_PROFILE, MAX_RETRIES, canRetry, type Media, type QueueEntry } from '$lib/contract';

const media = (id: string): Media => ({
	id,
	source: 'youtube',
	sourceRef: 'x',
	title: id,
	durationSec: 100,
	stemStatus: 'ready',
	lyricsStatus: 'ready',
	instrumentalRef: `derived/stems/${id}-instrumental.flac`,
	songProfile: EMPTY_SONG_PROFILE
});

let _seq = 0;
const entry = (id: string, singerId: string, over: Partial<QueueEntry> = {}): QueueEntry => ({
	id,
	mediaId: 'm1',
	singerId,
	status: 'queued',
	rotationSeq: _seq,
	addedAt: ++_seq,
	...over
});

/** Maya singing, then Theo, then Ana, then Maya's second song. Theo's phone is the actor. */
function room(ids = ['maya', 'theo', 'ana', 'maya2']) {
	const state = new AuthoritativeState();
	state.hydrate(
		ids.map((id) => entry(id, id.replace(/\d$/, ''))),
		null
	);
	const mediaById = new Map([
		['m1', media('m1')],
		['m2', media('m2')]
	]);
	const deps: HubDeps = { state, publish: () => {}, mediaById, actorSingerId: 'theo' };
	handlePlayerCommand({ cmd: 'play' }, deps);
	return { state, deps };
}
const byId = (state: AuthoritativeState, id: string) => state.entries.find((e) => e.id === id)!;
let op = 0;
/** A queue command as server.ts runs it: the hub, then `reconcileOnReady`. */
function send(deps: HubDeps, o: Parameters<typeof handleQueueCommand>[0]['op']) {
	const patch = handleQueueCommand({ clientOpId: `c${++op}`, op: o }, deps);
	reconcileOnReady(deps);
	return patch;
}
/** Theo's song fails, is retried, and fails again, `n` times over: the retries a turn has spent. */
function failAndRetry(state: AuthoritativeState, deps: HubDeps, n: number) {
	for (let i = 0; i < n; i++) {
		handleTelemetry({ entryId: 'theo', positionSec: 0, failed: true }, deps);
		send(deps, { op: 'turn.retry', id: 'theo' });
		handleTelemetry({ entryId: 'ana', positionSec: 100, ended: true }, deps);
		expect(state.playback.currentEntryId).toBe('theo');
	}
	handleTelemetry({ entryId: 'theo', positionSec: 0, failed: true }, deps);
}
/** Run `body` on a fake clock, restoring the real one whatever happens. */
function withFakeTimers(body: () => void): void {
	jest.useFakeTimers();
	try {
		body();
	} finally {
		jest.useRealTimers();
	}
}

test('Try again puts the turn back in the line, and it plays straight after the current one, from the spot it kept', () => {
	const { state, deps } = room();
	handleTelemetry({ entryId: 'maya', positionSec: 100, ended: true }, deps); // Theo's song starts
	handleTelemetry({ entryId: 'theo', positionSec: 0, failed: true }, deps); // and fails: Ana is current
	expect(nextPlayable(state.entries, deps.mediaById).next?.id).toBe('maya2');
	expect(send(deps, { op: 'turn.retry', id: 'theo' })).toBe(true);
	expect(byId(state, 'theo')).toMatchObject({ status: 'queued', retries: 1 });
	expect(nextPlayable(state.entries, deps.mediaById).next?.id).toBe('theo');
	// Ana sings on: the retry moved nobody.
	expect(state.playback.currentEntryId).toBe('ana');
	handleTelemetry({ entryId: 'ana', positionSec: 100, ended: true }, deps);
	expect(state.playback.currentEntryId).toBe('theo');
});

test('Try again in an idle room starts the song at once', () => {
	const { state, deps } = room(['theo']);
	handleTelemetry({ entryId: 'theo', positionSec: 0, failed: true }, deps);
	expect(state.playback.currentEntryId).toBeNull();
	send(deps, { op: 'turn.retry', id: 'theo' });
	expect(state.playback).toMatchObject({ currentEntryId: 'theo', isPlaying: true });
});

test('DL-BLD-69: two plays; turn.retry is refused once retries reaches 1; Pick another is still offered', () => {
	expect(MAX_RETRIES).toBe(1);
	const { state, deps } = room(['theo', 'ana']);
	// The first try fails: one Try this one again is offered.
	handleTelemetry({ entryId: 'theo', positionSec: 0, failed: true }, deps);
	expect(byId(state, 'theo')).toMatchObject({ status: 'picking' });
	expect(byId(state, 'theo').retries ?? 0).toBe(0);
	expect(canRetry(byId(state, 'theo'))).toBe(true);
	// The second play fails too: that was the last.
	send(deps, { op: 'turn.retry', id: 'theo' });
	handleTelemetry({ entryId: 'ana', positionSec: 100, ended: true }, deps);
	handleTelemetry({ entryId: 'theo', positionSec: 0, failed: true }, deps);
	expect(byId(state, 'theo')).toMatchObject({ status: 'picking', retries: 1 });
	expect(canRetry(byId(state, 'theo'))).toBe(false);
	expect(validateCommand({ clientOpId: 'x', op: { op: 'turn.retry', id: 'theo' } }, deps)).toBe(
		'this song failed twice; pick another'
	);
	expect(
		validateCommand({ clientOpId: 'y', op: { op: 'line.swap', id: 'theo', mediaId: 'm2', keyShift: 0 } }, deps)
	).toBeNull();
});

test('line.swap with a ready song sets a picking turn queued in the same place, and starts the count again', () => {
	const { state, deps } = room();
	handleTelemetry({ entryId: 'maya', positionSec: 100, ended: true }, deps);
	handleTelemetry({ entryId: 'theo', positionSec: 0, failed: true }, deps);
	const seq = byId(state, 'theo').rotationSeq;
	const order = state.entries.map((e) => e.id);
	send(deps, { op: 'line.swap', id: 'theo', mediaId: 'm2', keyShift: 0 });
	expect(byId(state, 'theo')).toMatchObject({ mediaId: 'm2', status: 'queued', retries: 0, rotationSeq: seq });
	expect(state.entries.map((e) => e.id)).toEqual(order);
	expect(nextPlayable(state.entries, deps.mediaById).next?.id).toBe('theo');
});

test('Try again is refused on a turn that is not picking', () => {
	const { deps } = room();
	expect(validateCommand({ clientOpId: 'x', op: { op: 'turn.retry', id: 'theo' } }, deps)).toBe(
		'this turn is not held'
	);
	expect(validateCommand({ clientOpId: 'x', op: { op: 'turn.retry', id: 'ghost' } }, deps)).toBe(
		'unknown entry: ghost'
	);
});

test('Try again is the singer’s own: another phone, the TV and a cookieless socket are refused', () => {
	// From the #1047 review: it was gated on `queue:reorder-any`, which every joined singer holds, so Ana could spend
	// Theo's one Try again. It is owner-only now, like the On deck ops.
	const { state, deps } = room();
	handleTelemetry({ entryId: 'maya', positionSec: 100, ended: true }, deps);
	handleTelemetry({ entryId: 'theo', positionSec: 0, failed: true }, deps);
	const retry = { op: 'turn.retry' as const, id: 'theo' };
	// Ana's phone: her own session, not Theo's turn.
	expect(send({ ...deps, actorSingerId: 'ana' }, retry)).toBe(false);
	expect(validateCommand({ clientOpId: 'a', op: retry }, { ...deps, actorSingerId: 'ana' })).toBe(
		'only the singer can change this entry'
	);
	// The TV's socket and a cookieless one both reach the hub with no singer session.
	expect(validateCommand({ clientOpId: 't', op: retry }, { ...deps, actorSingerId: undefined })).toBe(
		'join the room first'
	);
	expect(byId(state, 'theo')).toMatchObject({ status: 'picking' });
	// Theo's own is accepted.
	expect(send(deps, retry)).toBe(true);
	expect(byId(state, 'theo').status).toBe('queued');
});

test('Pick another on a picking turn is the singer’s own too: nobody else can put it back with a swap', () => {
	// From the #1047 r2 review: the swap puts the turn back in the line, so Ana could "pick" Theo's own dead song for
	// him (a Try again by another name), or any other song, and put him ahead of whoever is On deck.
	const { state, deps } = room();
	handleTelemetry({ entryId: 'maya', positionSec: 100, ended: true }, deps);
	handleTelemetry({ entryId: 'theo', positionSec: 0, failed: true }, deps);
	const ana = { ...deps, actorSingerId: 'ana' };
	for (const mediaId of ['m1', 'm2']) {
		const swap = { op: 'line.swap' as const, id: 'theo', mediaId, keyShift: 0 };
		expect(validateCommand({ clientOpId: `s-${mediaId}`, op: swap }, ana)).toBe(
			'only the singer can change this entry'
		);
		expect(send(ana, swap)).toBe(false);
		expect(validateCommand({ clientOpId: `n-${mediaId}`, op: swap }, { ...deps, actorSingerId: undefined })).toBe(
			'join the room first'
		);
	}
	expect(byId(state, 'theo')).toMatchObject({ mediaId: 'm1', status: 'picking' });
	// A turn that is NOT picking keeps #970's rule: another singer may still swap it (`canRoom('line')`).
	expect(
		validateCommand({ clientOpId: 'm', op: { op: 'line.swap', id: 'maya2', mediaId: 'm2', keyShift: 0 } }, ana)
	).toBeNull();
	// Theo's own swap puts it back.
	expect(send(deps, { op: 'line.swap', id: 'theo', mediaId: 'm2', keyShift: 0 })).toBe(true);
	expect(byId(state, 'theo').status).toBe('queued');
});

test('#5132 (G-25 §5): a joined duet partner may Try again or Pick another on the failed turn; the first op wins', () => {
	const { state, deps } = room();
	state.hydrate(
		state.entries.map((e) => (e.id === 'theo' ? { ...e, partnerId: 'ana', duet: { state: 'joined' as const } } : e)),
		null
	);
	handlePlayerCommand({ cmd: 'play' }, deps);
	handleTelemetry({ entryId: 'maya', positionSec: 100, ended: true }, deps);
	handleTelemetry({ entryId: 'theo', positionSec: 0, failed: true }, deps);
	const ana = { ...deps, actorSingerId: 'ana' };
	const swap = { op: 'line.swap' as const, id: 'theo', mediaId: 'm2', keyShift: 0 };
	expect(validateCommand({ clientOpId: 's', op: swap }, ana)).toBeNull();
	expect(send(ana, { op: 'turn.retry', id: 'theo' })).toBe(true);
	expect(byId(state, 'theo')).toMatchObject({ status: 'queued', retries: 1 });
	// Theo's own Try again, a moment later, lands on a turn that is no longer picking.
	expect(validateCommand({ clientOpId: 't', op: { op: 'turn.retry', id: 'theo' } }, deps)).toBe(
		'this turn is not held'
	);
});

test('Try again passes the singer’s own turn ahead of whoever is On deck: it moves nothing', () => {
	const { state, deps } = room(['maya', 'theo', 'ana', 'bo']);
	handleTelemetry({ entryId: 'maya', positionSec: 100, ended: true }, deps);
	handleTelemetry({ entryId: 'theo', positionSec: 0, failed: true }, deps); // Ana sings, Bo is On deck
	const before = state.entries.map((e) => `${e.id}:${e.rotationSeq}`);
	expect(send(deps, { op: 'turn.retry', id: 'theo' })).toBe(true);
	expect(state.entries.map((e) => `${e.id}:${e.rotationSeq}`)).toEqual(before);
	expect(nextPlayable(state.entries, deps.mediaById).next?.id).toBe('theo');
});

test('Pick another with the SAME song spends a retry: it is a Try again, under the same limit', () => {
	const { state, deps } = room(['maya', 'theo', 'ana']);
	// Maya sings; Theo's turn is picking, its first try failed.
	state.hydrate(
		state.entries.map((e) => (e.id === 'theo' ? { ...e, status: 'picking' as const, retries: 0 } : e)),
		state.playback
	);
	send(deps, { op: 'line.swap', id: 'theo', mediaId: 'm1', keyShift: 0 });
	expect(byId(state, 'theo')).toMatchObject({ status: 'queued', retries: 1 });
	// It fails again: now at the limit, the same song again is refused, and a different one is a new chance.
	state.hydrate(
		state.entries.map((e) => (e.id === 'theo' ? { ...e, status: 'picking' as const } : e)),
		state.playback
	);
	expect(
		validateCommand({ clientOpId: 's', op: { op: 'line.swap', id: 'theo', mediaId: 'm1', keyShift: 0 } }, deps)
	).toBe('this song failed twice; pick another');
	send(deps, { op: 'line.swap', id: 'theo', mediaId: 'm2', keyShift: 0 });
	expect(byId(state, 'theo')).toMatchObject({ mediaId: 'm2', status: 'queued', retries: 0 });
});

test('a re-sent add cannot buy back a spent Try again', () => {
	const { state, deps } = room(['theo', 'ana']);
	failAndRetry(state, deps, 1);
	const held = byId(state, 'theo');
	send(deps, { op: 'line.add', entry: { ...held, status: 'queued', retries: 0 } });
	expect(byId(state, 'theo')).toMatchObject({ status: 'picking', retries: 1 });
});

test('the retry count survives a reboot', () => {
	const { db } = openDb(':memory:');
	runMigrations(db);
	seedRows(db, { media: ['m1'], rooms: ['room1'] });
	const state = new AuthoritativeState(sqlitePersistence(db, 'room1'));
	state.hydrate([entry('a', 'theo', { status: 'picking', retries: 2 }), entry('b', 'ana')], null);
	state.flushNow();
	const rows = hydrate(db, 'room1').entries;
	expect(rows.find((e) => e.id === 'a')).toMatchObject({ status: 'picking', retries: 2 });
	expect(rows.find((e) => e.id === 'b')).toMatchObject({ retries: 0 });
});

test('the hold fallback is keyed by the hold: an earlier timer never starts the same song held again', () => {
	// From the r3 code review of #994. Try again lets one entry be held twice inside one fallback window, and a timer
	// keyed by the entry would start the second hold early, under the TV's Skipped notice.
	withFakeTimers(() => {
		const { state, deps } = room(['maya', 'theo', 'ana']);
		handleTelemetry({ entryId: 'maya', positionSec: 0, failed: true }, deps); // t0: Theo held (1st)
		jest.advanceTimersByTime(1_000);
		handlePlayerCommand({ cmd: 'play' }, deps); // a phone starts Theo
		jest.advanceTimersByTime(1_000);
		handleTelemetry({ entryId: 'theo', positionSec: 0, failed: true }, deps); // Ana held
		jest.advanceTimersByTime(500);
		send(deps, { op: 'turn.retry', id: 'theo' });
		jest.advanceTimersByTime(500);
		handlePlayerCommand({ cmd: 'play' }, deps); // a phone starts Ana
		jest.advanceTimersByTime(1_000);
		handleTelemetry({ entryId: 'ana', positionSec: 0, failed: true }, deps); // t0+4 s: Theo held (2nd)
		expect(state.playback).toMatchObject({ currentEntryId: 'theo', isPlaying: false });
		jest.advanceTimersByTime(2_000); // t0+6 s: the FIRST hold's timer
		expect(state.playback.isPlaying).toBe(false);
		jest.advanceTimersByTime(HOLD_FALLBACK_MS - 2_000); // the second hold's own
		expect(state.playback).toMatchObject({ currentEntryId: 'theo', isPlaying: true });
	});
});
