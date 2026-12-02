// "Who can skip" (#1571): everyone by default; with "the singer", a skip from anyone but the singer or the host does
// nothing, and only the sender hears why (`player:stale` with `singerOnly`).
import { test, expect } from 'bun:test';
import { handlePlayerCommand } from '$lib/server/realtime/player';
import { AuthoritativeState } from '$lib/server/state/store';
import { type HubDeps } from '$lib/server/realtime/hub';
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
	handlePlayerCommand({ cmd: 'skip', entryId: 'maya-song' }, deps, (e) => toOrigin.push(e));
	return { current: state.playback.currentEntryId, toOrigin };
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
