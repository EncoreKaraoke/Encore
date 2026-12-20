// "Who can skip" (#1571) and the `skip` room control (D-02): someone else's skip needs Who can skip: everyone AND an
// unlocked `skip`; the room's host may skip under either (#4930). A refusal does nothing, and only the sender hears
// why. Removing the playing entry is held to the same rule.
import { test, expect } from 'bun:test';
import { handlePlayerCommand } from '$lib/server/realtime/player';
import { AuthoritativeState } from '$lib/server/state/store';
import { handleQueueCommand, type HubDeps } from '$lib/server/realtime/hub';
import { LOCKED_REFUSAL } from '$lib/server/realtime/queue-refusals';
import type { RoomGate } from '$lib/server/rooms/room-gate';
import {
	DEFAULT_EFFECTIVE_SETTINGS,
	EMPTY_SONG_PROFILE,
	type Media,
	type QueueEntry,
	type ServerEvent,
	type WhoCanSkip
} from '$lib/contract';

const media = (id: string): Media => ({
	id,
	source: 'youtube',
	sourceRef: id,
	title: id,
	durationSec: 100,
	stemStatus: 'ready',
	lyricsStatus: 'ready',
	instrumentalRef: `derived/stems/${id}-instrumental.flac`,
	songProfile: EMPTY_SONG_PROFILE
});
let seq = 0;
const entry = (id: string, mediaId: string, singerId: string): QueueEntry => ({
	id,
	mediaId,
	singerId,
	status: 'queued',
	rotationSeq: -1,
	addedAt: ++seq
});

/** Ana is the room's host. `skip` locked or open, decided by canRoom() as the server would. */
function gate(locked: boolean, actor: string | undefined): () => RoomGate {
	const host = { by: { singerId: 'ana' }, since: '', locks: locked ? (['skip'] as const).slice() : [], all: false };
	return () => (!locked || actor === 'ana' ? { ok: true } : { ok: false, code: 'locked', host });
}

/** Maya's song playing, Theo's waiting; the next frame comes from `actor`. */
function singing(whoCanSkip: WhoCanSkip, actor: string | undefined, locked = false): HubDeps {
	const state = new AuthoritativeState();
	const settings = { ...DEFAULT_EFFECTIVE_SETTINGS, room: { ...DEFAULT_EFFECTIVE_SETTINGS.room, whoCanSkip } };
	const deps: HubDeps = {
		state,
		publish: () => {},
		mediaById: new Map(['m1', 'm2'].map((id) => [id, media(id)])),
		getSettings: () => settings,
		actorSingerId: actor,
		roomGate: gate(locked, actor),
		isHost: () => actor === 'ana'
	};
	state.applyQueueOp({ op: 'line.add', entry: entry('maya-song', 'm1', 'maya') });
	state.applyQueueOp({ op: 'line.add', entry: entry('theo-song', 'm2', 'theo') });
	handlePlayerCommand({ cmd: 'play' }, deps);
	return deps;
}

function skip(whoCanSkip: WhoCanSkip, actor: string | undefined, locked = false) {
	const toOrigin: ServerEvent[] = [];
	const deps = singing(whoCanSkip, actor, locked);
	handlePlayerCommand({ cmd: 'skip', entryId: 'maya-song' }, deps, (e) => toOrigin.push(e));
	return { current: deps.state.playback.currentEntryId, toOrigin };
}

/** Removing the playing entry ends the song, so it is a skip by another name. */
function removePlaying(whoCanSkip: WhoCanSkip, actor: string, locked = false) {
	const toOrigin: ServerEvent[] = [];
	const deps = singing(whoCanSkip, actor, locked);
	handleQueueCommand({ clientOpId: 'op-1', op: { op: 'line.remove', id: 'maya-song' } }, deps, (e) => toOrigin.push(e));
	return { kept: deps.state.entries.some((e) => e.id === 'maya-song'), toOrigin };
}

test('by default anyone in the room skips the song', () => {
	expect(skip('everyone', 'theo').current).toBe('theo-song');
});

test('with "the singer", a guest’s skip of someone else’s song does nothing and only they hear why', () => {
	const { current, toOrigin } = skip('singer', 'theo');
	expect(current).toBe('maya-song');
	expect(toOrigin).toEqual([{ type: 'player:stale', cmd: 'skip', singerOnly: true }]);
	expect(skip('singer', 'maya').current).toBe('theo-song');
	// The room's host still skips (H-05 §5).
	expect(skip('singer', 'ana').current).toBe('theo-song');
});

test('D-02: with `skip` locked, a guest’s skip over WS does nothing and they hear it is locked', () => {
	const { current, toOrigin } = skip('everyone', 'theo', true);
	expect(current).toBe('maya-song');
	expect(toOrigin).toEqual([{ type: 'player:locked', cmd: 'skip' }]);
	// The host, and the singer of the song on stage, still skip.
	expect(skip('everyone', 'ana', true).current).toBe('theo-song');
	expect(skip('everyone', 'maya', true).current).toBe('theo-song');
});

test('someone else cannot end the song by removing it, under "the singer" or a locked `skip`', () => {
	const singerOnly = removePlaying('singer', 'theo');
	expect(singerOnly.kept).toBe(true);
	expect(singerOnly.toOrigin).toEqual([
		{ type: 'op:reject', clientOpId: 'op-1', reason: 'only the singer can skip this song' }
	]);
	const locked = removePlaying('everyone', 'theo', true);
	expect(locked.kept).toBe(true);
	expect(locked.toOrigin).toEqual([{ type: 'op:reject', clientOpId: 'op-1', reason: LOCKED_REFUSAL }]);
	expect(removePlaying('singer', 'maya').kept).toBe(false);
	expect(removePlaying('singer', 'ana').kept).toBe(false);
	expect(removePlaying('everyone', 'theo').kept).toBe(false);
	expect(removePlaying('everyone', 'ana', true).kept).toBe(false);
});
