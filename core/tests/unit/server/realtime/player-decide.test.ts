// #5852 PR 11: the gate a player command passes before it changes anything (`refusalOf`), one row per rule.
import { expect, test } from 'bun:test';
import { EMPTY_SONG_PROFILE, type Media, type PlayerCommand, type QueueEntry } from '$lib/contract';
import type { HubDeps } from '$lib/server/realtime/hub';
import { refusalOf } from '$lib/server/realtime/player-decide';
import type { RoomGate } from '$lib/server/rooms/room-gate';
import { AuthoritativeState } from '$lib/server/state/store';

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
const turn: QueueEntry = { id: 'q1', mediaId: 'm1', singerId: 'ana', status: 'queued', rotationSeq: 0, addedAt: 1 };

type Settings = ReturnType<NonNullable<HubDeps['getSettings']>>;
const LOCKED = { ok: false, code: 'locked', host: {} } as unknown as RoomGate;

/** A room with ana's song on stage, the sender `actor`. */
function room(opts: {
	actor?: string;
	whoCanSkip?: 'everyone' | 'singer';
	host?: boolean;
	locked?: boolean;
	held?: boolean;
	idle?: boolean;
}): HubDeps {
	const state = new AuthoritativeState();
	if (!opts.idle) {
		state.hydrate([{ ...turn, status: 'playing' }], null);
		state.setPlayback({ currentEntryId: 'q1', isPlaying: true });
	}
	return {
		state,
		publish: () => {},
		mediaById: new Map([['m1', media]]),
		actorSingerId: opts.actor,
		isHost: () => !!opts.host,
		getSettings: () => ({ room: { whoCanSkip: opts.whoCanSkip ?? 'everyone' } }) as unknown as Settings,
		roomGate: () => (opts.locked ? LOCKED : { ok: true }),
		stageHeld: () => !!opts.held
	};
}

const skip: PlayerCommand = { cmd: 'skip', entryId: 'q1' };
const pause: PlayerCommand = { cmd: 'pause' };
const restart: PlayerCommand = { cmd: 'restart', entryId: 'q1' };

const rows: [string, PlayerCommand, Parameters<typeof room>[0], string | null, unknown][] = [
	['a key naming no song is stale', { cmd: 'key', semitones: 1 } as PlayerCommand, {}, 'stale', 'player:stale'],
	['a skip naming another song is stale', { cmd: 'skip', entryId: 'gone' }, {}, 'stale', 'player:stale'],
	['play needs no entry id', { cmd: 'play' }, { idle: true }, null, null],
	['background needs no entry id', { cmd: 'background', style: null }, { actor: 'bo' }, null, null],
	['the singer skips their own song', skip, { actor: 'ana', whoCanSkip: 'singer' }, null, null],
	["another's skip under singer-only", skip, { actor: 'bo', whoCanSkip: 'singer' }, 'not_yours', 'player:stale'],
	["the host's skip under singer-only", skip, { actor: 'bo', whoCanSkip: 'singer', host: true }, null, null],
	["another's skip under everyone", skip, { actor: 'bo' }, null, null],
	["another's pause under a lock", pause, { actor: 'bo', locked: true }, 'locked', 'player:locked'],
	['your own pause under a lock', pause, { actor: 'ana', locked: true }, null, null],
	['play while the night is ending', { cmd: 'play' }, { actor: 'ana', held: true }, 'room_ended', null],
	['restart while the night is ending', restart, { actor: 'ana', held: true }, 'room_ended', null],
	['pause while the night is ending', pause, { actor: 'ana', held: true }, null, null]
];

for (const [name, cmd, opts, code, tell] of rows)
	test(name, () => {
		const r = refusalOf(cmd, room(opts));
		expect(r?.code ?? null).toBe(code as never);
		expect(r?.tell?.type ?? null).toBe(tell as never);
	});

test('a refused skip says only the singer may skip', () => {
	expect(refusalOf(skip, room({ actor: 'bo', whoCanSkip: 'singer' }))?.tell).toEqual({
		type: 'player:stale',
		cmd: 'skip',
		singerOnly: true
	});
});
