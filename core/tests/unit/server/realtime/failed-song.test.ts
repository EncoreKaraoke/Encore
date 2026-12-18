// ENC-API-035 (D-11): the failed-song rule. The singer keeps their spot: a failed turn is `picking` in its own place, and
// the TV names it next as "Picking another song" when it leads (T-02 §5, #4305); phones pass over it. A swap to a ready song while the failure still holds the stage plays in the same turn.
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { RoomSnapshot } from '$lib/contract/state';
import { EMPTY_SONG_PROFILE, type Media, type QueueEntry } from '$lib/contract';
import { buildTvSnapshot, type TvFacts } from '$lib/server/tv/tv-snapshot';
import { handlePlayerCommand, handleTelemetry, reconcileOnReady } from '$lib/server/realtime/player';
import type { HubDeps } from '$lib/server/realtime/hub';
import { runLineCmd } from '$lib/server/realtime/line-cmd';
import { AuthoritativeState } from '$lib/server/state/store';
import { at } from '$test';

// party.js `failures`: Kai's Livin' on a Prayer failed after the duet; Kai keeps place 2 behind Sam.
const duet = (): RoomSnapshot =>
	JSON.parse(readFileSync(join(at('tests/fixtures/party'), 'duet.json'), 'utf8')).snapshot as RoomSnapshot;
const facts: TvFacts = {
	now: Date.parse('2026-12-05T22:41:00Z'),
	screen: { id: 'tv-1', role: 'main', status: 'ok', name: null, limit: 4, audioBlocked: false },
	joinOrigin: 'http://192.168.1.20:3000',
	typed: (o) => o,
	stage: (songId) => ({ stemsUrl: `/media/${songId}.flac`, lyricsUrl: '' })
};
const KAI = 'turn-kai-livin-prayer';
const SAM = 'turn-sam-valerie';

test('D-11: at the failures fixture the picking turn keeps its place, and the TV names it when it leads', () => {
	const room = duet();
	expect(room.turns.find((t) => t.id === KAI)).toMatchObject({ status: 'picking', place: 2 });
	const tv = buildTvSnapshot(room, facts);
	expect(tv.line.turns.map((t) => [t.id, t.place])).toEqual([
		[SAM, 1],
		[KAI, 2]
	]);
	expect(tv.nextUp?.id).toBe(SAM);
	// Kai first in line is named, still picking (the TV says "Picking another song"), and alone too.
	// The room's turns come in line order (#5675: the TV reads that order, later rounds included).
	const kaiFirst = [...room.turns].sort((a, b) => +(b.id === KAI) - +(a.id === KAI));
	const first = { ...room, turns: kaiFirst.map((t) => ({ ...t, place: t.id === KAI ? 1 : 2 })) };
	expect(buildTvSnapshot(first, facts).nextUp).toMatchObject({ id: KAI, status: 'picking' });
	const alone = buildTvSnapshot({ ...room, turns: room.turns.filter((t) => t.id === KAI) }, facts);
	expect(alone.nextUp).toMatchObject({ id: KAI, status: 'picking' });
	expect(alone.line.turns.map((t) => t.id)).toEqual([KAI]);
});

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

/** Maya singing, then Theo, then Ana. Theo's phone is the actor; Theo's song fails as it starts. */
function failedTheo() {
	const state = new AuthoritativeState();
	state.hydrate(
		['maya', 'theo', 'ana'].map((id, i): QueueEntry => ({
			id,
			mediaId: 'm1',
			singerId: id,
			status: 'queued',
			rotationSeq: i,
			addedAt: i + 1
		})),
		null
	);
	const mediaById = new Map([
		['m1', media('m1')],
		['m2', media('m2')]
	]);
	const deps: HubDeps = { state, publish: () => {}, mediaById, actorSingerId: 'theo' };
	handlePlayerCommand({ cmd: 'play' }, deps);
	handleTelemetry({ entryId: 'maya', positionSec: 100, ended: true }, deps);
	handleTelemetry({ entryId: 'theo', positionSec: 0, failed: true }, deps);
	return { state, deps };
}
const swap = (deps: HubDeps, songId: string) => {
	const r = runLineCmd('op1', { op: 'line.swap', turnId: 'theo', songId }, deps, { now: 0 });
	reconcileOnReady(deps);
	return r;
};

test('D-11: swapping to a ready song while the failure holds the stage starts it in the same turn', () => {
	const { state, deps } = failedTheo();
	// The failure holds the stage: Ana's song waits, paused, for the notice.
	expect(state.playback).toMatchObject({ currentEntryId: 'ana', isPlaying: false });
	const seq = state.entries.find((e) => e.id === 'theo')!.rotationSeq;
	expect(swap(deps, 'm2')).toEqual({ ok: true });
	expect(state.playback).toMatchObject({ currentEntryId: 'theo', isPlaying: true });
	expect(state.entries.find((e) => e.id === 'theo')).toMatchObject({
		mediaId: 'm2',
		status: 'playing',
		rotationSeq: seq
	});
	// Ana never started: she is back in the line, next.
	expect(state.entries.find((e) => e.id === 'ana')).toMatchObject({ status: 'queued' });
	handleTelemetry({ entryId: 'theo', positionSec: 100, ended: true }, deps);
	expect(state.playback.currentEntryId).toBe('ana');
});

test('D-11: once the held song has started, a swap waits in the turn’s place; a Try again never jumps the stage', () => {
	const late = failedTheo();
	handleTelemetry({ entryId: 'ana', positionSec: 0, resume: true }, late.deps);
	expect(late.state.playback).toMatchObject({ currentEntryId: 'ana', isPlaying: true });
	swap(late.deps, 'm2');
	expect(late.state.playback.currentEntryId).toBe('ana');
	expect(late.state.entries.find((e) => e.id === 'theo')).toMatchObject({ mediaId: 'm2', status: 'queued' });

	const retry = failedTheo();
	expect(runLineCmd('r1', { op: 'turn.retry', turnId: 'theo' }, retry.deps, { now: 0 })).toEqual({ ok: true });
	reconcileOnReady(retry.deps);
	expect(retry.state.playback.currentEntryId).toBe('ana');
});

/** Theo's failed turn plus a later one of his holding `m2`, and Ana's holding `m2` too. */
function withLaterTurn() {
	const room = failedTheo();
	const later = (id: string, singerId: string): QueueEntry => ({
		id,
		mediaId: 'm2',
		singerId,
		status: 'queued',
		rotationSeq: 10,
		addedAt: 10
	});
	room.state.applyQueueOp({ op: 'line.add', entry: later('theo2', 'theo') });
	room.state.applyQueueOp({ op: 'line.add', entry: later('ana2', 'ana') });
	return room;
}
const singInstead = (deps: HubDeps, dropTurnId: string) =>
	runLineCmd('si', { op: 'line.swap', turnId: 'theo', songId: 'm2', dropTurnId }, deps, { now: 0 });
const lineOf = (state: AuthoritativeState) => state.entries.map((e) => [e.id, e.mediaId, e.status]);

test('#5439: Sing instead swaps the song in and takes the later turn out in one op', () => {
	const { state, deps } = withLaterTurn();
	expect(singInstead(deps, 'theo2')).toEqual({ ok: true });
	expect(state.entries.find((e) => e.id === 'theo')).toMatchObject({ mediaId: 'm2' });
	expect(state.entries.some((e) => e.id === 'theo2')).toBe(false);
	expect(state.entries.filter((e) => e.singerId === 'theo' && e.mediaId === 'm2')).toHaveLength(1);
});

test('#5439: a refused drop leaves the line unchanged: no swap, no duplicate', () => {
	for (const [drop, code] of [
		['ana2', 'bad_request'], // someone else's turn
		['gone', 'stale'], // already left the line
		['theo', 'stale'] // the failed turn itself
	] as const) {
		const { state, deps } = withLaterTurn();
		const before = lineOf(state);
		expect(singInstead(deps, drop)).toMatchObject({ ok: false, code });
		expect(lineOf(state)).toEqual(before);
	}
	// Only a failed turn's swap drops: a waiting turn's Swap it in can't take another turn with it.
	const { state, deps } = withLaterTurn();
	const before = lineOf(state);
	const r = runLineCmd('w', { op: 'line.swap', turnId: 'ana2', songId: 'm1', dropTurnId: 'theo2' }, deps, { now: 0 });
	expect(r).toMatchObject({ ok: false });
	expect(lineOf(state)).toEqual(before);
});
