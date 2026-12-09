// #4172: the op ledger keeps an applied opId for 10 min and in memory only. An Add resent after that, or after a core
// restart, whose turn has been on stage since, is re-acked from the play log rather than booked as a second turn.
import { expect, test } from 'bun:test';
import { handlePlayerCommand } from '$lib/server/realtime/player';
import type { HubDeps } from '$lib/server/realtime/hub';
import { runLineCmd } from '$lib/server/realtime/line-cmd';
import { OpLedger, OP_TTL_MS } from '$lib/server/realtime/op-ledger';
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
const turn = (id: string, singerId: string, mediaId = 'm1'): QueueEntry => ({
	id,
	mediaId,
	singerId,
	status: 'queued',
	rotationSeq: 0,
	addedAt: 1
});

function room() {
	let now = 1_000_000;
	const ledger = new OpLedger(() => now);
	const staged = new Set<string>();
	const state = new AuthoritativeState();
	state.hydrate([turn('maya1', 'maya')], null);
	const as = (actorSingerId: string): HubDeps => ({
		state,
		publish: () => {},
		mediaById: new Map(['m1', 'm2'].map((id) => [id, media(id)])),
		actorSingerId,
		seenOp: (id) => ledger.record(id, actorSingerId),
		hasOp: (id) => ledger.has(id),
		wasStaged: (id) => staged.has(id)
	});
	handlePlayerCommand({ cmd: 'play' }, as('maya'));
	staged.add('maya1');
	const add = { op: 'line.add', turnId: 'theo1', songId: 'm2' } as const;
	const send = () => runLineCmd('op-1', add, as('theo'), { now });
	const theos = () => state.entries.filter((e) => e.singerId === 'theo').map((e) => [e.id, e.status]);
	return { state, staged, send, theos, later: () => (now += OP_TTL_MS + 60_000) };
}

test('an Add resent after the ledger forgot it, once its turn was sung and left the line, is acked and adds nothing', () => {
	const r = room();
	expect(r.send().ok).toBe(true);
	r.staged.add('theo1');
	r.state.hydrate([turn('maya2', 'maya')], null); // sung, and pruned off the line by the next op
	r.later();
	expect(r.send()).toEqual({ ok: true });
	expect(r.theos()).toEqual([]);
});

test('an Add resent while its turn is on stage is acked, not refused as an id taken', () => {
	const r = room();
	expect(r.send().ok).toBe(true);
	r.staged.add('theo1');
	r.state.hydrate([{ ...turn('theo1', 'theo', 'm2'), status: 'playing' }], null);
	r.later();
	expect(r.send()).toEqual({ ok: true });
	expect(r.theos()).toEqual([['theo1', 'playing']]);
});

test('an Add whose turn never went on stage is still booked', () => {
	const r = room();
	r.later();
	expect(r.send().ok).toBe(true);
	expect(r.theos()).toEqual([['theo1', 'queued']]);
});
