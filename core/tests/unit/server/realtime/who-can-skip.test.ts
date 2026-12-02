// "Who can skip" (#1571): everyone by default; with "the singer", a skip from anyone but the singer or the host does
// nothing, and only the sender hears why (`player:stale` with `singerOnly`). Removing the playing entry is held to the same rule.
import { test, expect } from 'bun:test';
import { handlePlayerCommand } from '$lib/server/realtime/player';
import { AuthoritativeState } from '$lib/server/state/store';
import { handleQueueCommand, type HubDeps } from '$lib/server/realtime/hub';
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

/** Maya singing, Theo next; the skip comes from `actor`, or from the host. */
function room(whoCanSkip: WhoCanSkip, actor: string | undefined, host = false) {
	const toOrigin: ServerEvent[] = [];
	const deps = singing(whoCanSkip, actor, host);
	handlePlayerCommand({ cmd: 'skip', entryId: 'maya-song' }, deps, (e) => toOrigin.push(e));
	return { current: deps.state.playback.currentEntryId, toOrigin };
}

/** Maya's song playing, Theo's waiting; the next frame comes from `actor`. */
function singing(whoCanSkip: WhoCanSkip, actor: string | undefined, host = false): HubDeps {
	const state = new AuthoritativeState();
	const settings = { ...DEFAULT_EFFECTIVE_SETTINGS, room: { ...DEFAULT_EFFECTIVE_SETTINGS.room, whoCanSkip } };
	const deps: HubDeps = {
		state,
		publish: () => {},
		mediaById: new Map(['m1', 'm2'].map((id) => [id, media(id)])),
		getSettings: () => settings,
		actorSingerId: actor,
		actorIsHost: () => host
	};
	state.applyQueueOp({ op: 'add', entry: entry('maya-song', 'm1', 'maya') });
	state.applyQueueOp({ op: 'add', entry: entry('theo-song', 'm2', 'theo') });
	handlePlayerCommand({ cmd: 'play' }, deps);
	return deps;
}

/** Removing the playing entry ends the song, so it is a skip by another name. */
function removePlaying(whoCanSkip: WhoCanSkip, actor: string, host = false) {
	const toOrigin: ServerEvent[] = [];
	const deps = singing(whoCanSkip, actor, host);
	handleQueueCommand({ clientOpId: 'op-1', op: { op: 'remove', id: 'maya-song' } }, deps, (e) => toOrigin.push(e));
	return { kept: deps.state.entries.some((e) => e.id === 'maya-song'), toOrigin };
}

test('by default anyone in the room skips the song', () => {
	expect(room('everyone', 'theo').current).toBe('theo-song');
});

test('with "the singer", someone else’s skip does nothing and only they hear why', () => {
	const { current, toOrigin } = room('singer', 'theo');
	expect(current).toBe('maya-song');
	expect(toOrigin).toEqual([{ type: 'player:stale', cmd: 'skip', singerOnly: true }]);
});

test('with "the singer", the singer and the host still skip', () => {
	expect(room('singer', 'maya').current).toBe('theo-song');
	expect(room('singer', 'theo', true).current).toBe('theo-song');
	expect(room('singer', undefined, true).current).toBe('theo-song');
});

test('with "the singer", someone else cannot end the song by removing it', () => {
	const { kept, toOrigin } = removePlaying('singer', 'theo');
	expect(kept).toBe(true);
	expect(toOrigin).toEqual([{ type: 'op:reject', clientOpId: 'op-1', reason: 'only the singer can skip this song' }]);
	expect(removePlaying('singer', 'maya').kept).toBe(false);
	expect(removePlaying('singer', 'theo', true).kept).toBe(false);
	expect(removePlaying('everyone', 'theo').kept).toBe(false);
});
