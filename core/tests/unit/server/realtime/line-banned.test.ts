// D-49 on the line: `assertNotBanned` refuses `line.add` and `line.swap` to a banned song with `song_banned` and
// `detail.shame`, answered to the asking socket only (DL-BLD-44).
import { test, expect, spyOn } from 'bun:test';
import { migratedDb } from '$lib/server/db/test-db';
import { SettingsRepository } from '$lib/server/state/settings-repository';
import { BanList } from '$lib/server/banned';
import { handleQueueCommand, type HubDeps } from '$lib/server/realtime/hub';
import { runLineCmd, type LineOp } from '$lib/server/realtime/line-cmd';
import { AuthoritativeState } from '$lib/server/state/store';
import type { RoomNotice } from '$lib/contract/socket';
import { EMPTY_SONG_PROFILE, type Media, type QueueEntry, type ServerEvent } from '$lib/contract';

const song = (id: string, title: string, artist: string): Media => ({
	id,
	source: 'youtube',
	sourceRef: id,
	title,
	artist,
	durationSec: 100,
	stemStatus: 'ready',
	lyricsStatus: 'ready',
	instrumentalRef: `derived/stems/${id}-instrumental.flac`,
	songProfile: EMPTY_SONG_PROFILE
});

let seq = 0;
const entry = (id: string, singerId: string, mediaId: string): QueueEntry => ({
	id,
	mediaId,
	singerId,
	status: 'queued',
	rotationSeq: seq,
	addedAt: ++seq
});

/** Theo's phone; Ana has a turn whose song (Wonderwall) the admin banned after she picked it. */
function room() {
	const bans = new BanList(new SettingsRepository(migratedDb()));
	const mediaById = new Map(
		[
			song('caroline', 'Sweet Caroline (Live)', 'Neil Diamond'),
			song('wonderwall', 'Wonderwall', 'Oasis'),
			song('halo', 'Halo', 'Beyonce'),
			song('jolene', 'Jolene', 'Dolly Parton')
		].map((m) => [m.id, m])
	);
	const state = new AuthoritativeState();
	state.hydrate([entry('ana-1', 'ana', 'wonderwall'), entry('theo-1', 'theo', 'halo')], null);
	bans.add('Wonderwall', 'Oasis', 0);
	const published: ServerEvent[] = [];
	const notices: RoomNotice[] = [];
	const deps: HubDeps = {
		state,
		mediaById,
		publish: (e) => published.push(e),
		notice: (n) => notices.push(n),
		bannedShame: (id) => {
			const m = mediaById.get(id);
			return m ? bans.shameOf(m) : null;
		},
		actorSingerId: 'theo'
	};
	return { state, deps, published, notices };
}
let op = 0;
const run = (o: LineOp, deps: HubDeps) => runLineCmd(`op-${++op}`, o, deps, { now: 1_000 });

test('line.add of the built-in or a custom ban is song_banned with detail.shame; another song is added', () => {
	const { state, deps } = room();
	expect(run({ op: 'line.add', turnId: 't1', songId: 'caroline' }, deps)).toEqual({
		ok: false,
		code: 'song_banned',
		detail: { shame: 'builtin' }
	});
	expect(run({ op: 'line.add', turnId: 't2', songId: 'wonderwall' }, deps)).toEqual({
		ok: false,
		code: 'song_banned',
		detail: { shame: 'custom' }
	});
	expect(state.entries.some((e) => e.id === 't1' || e.id === 't2')).toBe(false);
	expect(run({ op: 'line.add', turnId: 't3', songId: 'jolene' }, deps)).toEqual({ ok: true });
});

test('line.swap TO a banned song is refused; AWAY from one is accepted; a turn already in the line stays', () => {
	const { state, deps } = room();
	expect(run({ op: 'line.swap', turnId: 'theo-1', songId: 'caroline' }, deps)).toEqual({
		ok: false,
		code: 'song_banned',
		detail: { shame: 'builtin' }
	});
	expect(state.entries.find((e) => e.id === 'theo-1')?.mediaId).toBe('halo');
	// Ana's turn was picked before the ban: it stays, and she may swap it away.
	expect(state.entries.find((e) => e.id === 'ana-1')?.mediaId).toBe('wonderwall');
	expect(run({ op: 'line.swap', turnId: 'ana-1', songId: 'halo' }, { ...deps, actorSingerId: 'ana' })).toEqual({
		ok: true
	});
	expect(state.entries.find((e) => e.id === 'ana-1')?.mediaId).toBe('halo');
});

test('an offline-queued line.add replayed after the ban is refused the same way, on both wires', () => {
	const { deps } = room();
	// The replay is a fresh `cmd` with the queued op's own opId (01 AR-23).
	expect(
		runLineCmd('queued-while-offline', { op: 'line.add', turnId: 'tq', songId: 'wonderwall' }, deps, { now: 5 })
	).toEqual({ ok: false, code: 'song_banned', detail: { shame: 'custom' } });
	const rejected: ServerEvent[] = [];
	const add = { op: 'line.add' as const, entry: { ...entry('old-wire', 'theo', 'caroline') } };
	handleQueueCommand({ clientOpId: 'old', op: add }, deps, (e) => rejected.push(e));
	expect(rejected).toEqual([{ type: 'op:reject', clientOpId: 'old', reason: 'that song is banned: builtin' }]);
});

test('privacy: a refused Add sends nothing to the room or the TV, and logs nothing', () => {
	const { deps, published, notices } = room();
	const logs = [spyOn(console, 'log'), spyOn(console, 'warn'), spyOn(console, 'error'), spyOn(console, 'info')];
	try {
		run({ op: 'line.add', turnId: 't1', songId: 'caroline' }, deps);
		run({ op: 'line.swap', turnId: 'theo-1', songId: 'wonderwall' }, deps);
		expect(published).toEqual([]);
		expect(notices).toEqual([]);
		for (const l of logs) expect(l).not.toHaveBeenCalled();
	} finally {
		for (const l of logs) l.mockRestore();
	}
});
