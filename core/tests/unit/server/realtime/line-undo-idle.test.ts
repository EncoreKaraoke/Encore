// #3951 review: a line Undo (line-undo.ts) holds only while the stage hasn't changed hands since its token was made
// (the store's `stageTurns`), as a skip's Undo does (#3886). Checked as the turn id on stage before, a token made on an
// idle stage (`null`) still undid after someone else's whole turn, once the stage read idle again.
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

test('a remove made on an idle stage: its Undo expires once another turn has played, though the stage is idle again', () => {
	const state = new AuthoritativeState();
	state.hydrate([entry('theo'), entry('ana')], null);
	const base: Omit<HubDeps, 'actorSingerId'> = {
		state,
		publish: () => {},
		mediaById: new Map([['m1', media]]),
		roomGate: () => ({ ok: true }),
		getSettings: () => ({ room: { whoCanSkip: 'everyone' } }) as ReturnType<NonNullable<HubDeps['getSettings']>>
	};
	const as = (actorSingerId: string): HubDeps => ({ ...base, actorSingerId });
	const now = 1_000_000;
	const signer = createSigner(undefined, () => now);
	const undo = createLineUndo(signer, () => now);
	const playback = createPlayback(signer, () => now);
	expect(state.playback.currentEntryId).toBeNull();

	// Theo takes Ana's turn out of the line while nothing plays.
	const was = { entries: [...state.entries], nowTurnId: state.playback.currentEntryId, stage: state.stageTurns };
	expect(runLineCmd('op-1', { op: 'line.remove', turnId: 'ana' }, as('theo'), { now })).toEqual({ ok: true });
	const token = undo.tokenFor('line.remove', 'ana', was, 'theo');
	if (!token) throw new Error('no token');

	// Theo sings his song start to finish, and the stage is idle again.
	handlePlayerCommand({ cmd: 'play' }, as('theo'));
	expect(state.playback.currentEntryId).toBe('theo');
	expect(playback.run({ op: 'play.end-mine', turnId: 'theo' }, as('theo'))).toMatchObject({ ok: true });
	expect(state.playback.currentEntryId).toBeNull();

	// A turn came and went since the remove: the Undo is too late, and Ana's turn stays out.
	expect(undo.undo(token, 'u1', as('theo'))).toEqual({ ok: false, code: 'undo_expired' });
	expect(state.entries.some((e) => e.id === 'ana')).toBe(false);
});
