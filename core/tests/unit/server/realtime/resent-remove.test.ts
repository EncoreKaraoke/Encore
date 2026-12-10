// #4603: the op ledger is memory only, so a Remove resent after a core restart is new to it. Its turn is gone, so the
// line is already as the phone asked: it is re-acked, not refused stale. A turn still in the line keeps its checks.
import { expect, test } from 'bun:test';
import { handlePlayerCommand } from '$lib/server/realtime/player';
import type { HubDeps } from '$lib/server/realtime/hub';
import { runLineCmd } from '$lib/server/realtime/line-cmd';
import { OpLedger } from '$lib/server/realtime/op-ledger';
import { AuthoritativeState } from '$lib/server/state/store';
import { EMPTY_SONG_PROFILE, type Media, type QueueEntry } from '$lib/contract';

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
const turn = (id: string, singerId: string, rotationSeq: number): QueueEntry => ({
	id,
	mediaId: 'm1',
	singerId,
	status: 'queued',
	rotationSeq,
	addedAt: rotationSeq + 1
});

function room() {
	const state = new AuthoritativeState();
	state.hydrate([turn('maya1', 'maya', 0), turn('theo1', 'theo', 1)], null);
	let ledger = new OpLedger(() => 0);
	const published: string[] = [];
	const as = (actorSingerId: string): HubDeps => ({
		state,
		publish: (e) => published.push(e.type),
		mediaById: new Map([['m1', media('m1')]]),
		actorSingerId,
		seenOp: (id) => ledger.record(id, actorSingerId),
		hasOp: (id) => ledger.has(id)
	});
	handlePlayerCommand({ cmd: 'play' }, as('maya'));
	const remove = (turnId: string) => runLineCmd('op-1', { op: 'line.remove', turnId }, as('theo'), { now: 0 });
	return { state, remove, as, published, restart: () => (ledger = new OpLedger(() => 0)) };
}

test('a Remove resent after a restart, whose turn it already removed, is acked and changes nothing', () => {
	const r = room();
	expect(r.remove('theo1')).toEqual({ ok: true });
	r.restart();
	const rev = r.state.rev;
	r.published.length = 0;
	expect(r.remove('theo1')).toEqual({ ok: true });
	expect(r.state.rev).toBe(rev);
	// The ack is the sender's alone: nothing moved, so the room isn't re-synced.
	expect(r.published).toEqual([]);
	expect(r.state.entries.map((e) => e.id)).toEqual(['maya1']);
});

test('a socket that never joined is still refused, gone turn or not', () => {
	const r = room();
	const deps = { ...r.as('theo'), actorSingerId: undefined };
	expect(runLineCmd('op-2', { op: 'line.remove', turnId: 'nobody' }, deps, { now: 0 })).toMatchObject({
		ok: false,
		code: 'not_joined'
	});
});
