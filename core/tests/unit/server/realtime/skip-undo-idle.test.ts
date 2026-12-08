// #3886: a skip's Undo (playback-cmd.ts `undo`) is valid only while the stage hasn't changed hands since the skip
// (the store's `stageTurns`). Checked as `currentEntryId === successorId` before, a skip of the LAST song (successor
// `null`) still undid after someone else's whole turn, once the stage read idle again.
import { expect, test } from 'bun:test';
import type { HubDeps } from '$lib/server/realtime/hub';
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

test('a skip of the last song: its Undo expires once another turn has played, though the stage is idle again', () => {
	const state = new AuthoritativeState();
	state.hydrate([entry('maya')], null);
	const base: Omit<HubDeps, 'actorSingerId'> = {
		state,
		publish: () => {},
		mediaById: new Map([['m1', media]]),
		roomGate: () => ({ ok: true }),
		getSettings: () => ({ room: { whoCanSkip: 'everyone' } }) as ReturnType<NonNullable<HubDeps['getSettings']>>
	};
	const as = (actorSingerId: string): HubDeps => ({ ...base, actorSingerId });
	const now = 1_000_000;
	const playback = createPlayback(
		createSigner(undefined, () => now),
		() => now
	);
	handlePlayerCommand({ cmd: 'play' }, as('maya'));
	expect(state.playback.currentEntryId).toBe('maya');

	// Ana skips Maya's song; nothing else waits, so the stage goes idle.
	const skipped = playback.run({ op: 'play.skip', turnId: 'maya' }, as('ana'));
	if (!skipped.ok || !skipped.undo) throw new Error('no undo');
	expect(state.playback.currentEntryId).toBeNull();

	// Theo adds a song, sings it start to finish, and the stage is idle again.
	state.applyQueueOp({ op: 'line.add', entry: entry('theo') });
	handlePlayerCommand({ cmd: 'play' }, as('theo'));
	expect(state.playback.currentEntryId).toBe('theo');
	expect(playback.run({ op: 'play.end-mine', turnId: 'theo' }, as('theo'))).toMatchObject({ ok: true });
	expect(state.playback.currentEntryId).toBeNull();

	// The stage moved on since the skip (Theo's turn came and went): the Undo is too late, as with a successor.
	expect(playback.undo(skipped.undo, 'u1', as('ana'))).toEqual({ ok: false, code: 'undo_expired' });
	expect(state.playback.currentEntryId).toBeNull();
});
