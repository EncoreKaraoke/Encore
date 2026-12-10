// The pick-and-line pass: a song that failed on stage is `cant` for the night and can't come back in (#5324); only a
// ready song swaps in (#5325); one song once per singer (#5329); an invite names only someone Who with? lists (#5332).
import { expect, test } from 'bun:test';
import { runQueueCommand, type HubDeps } from '$lib/server/realtime/hub';
import { handlePlayerCommand } from '$lib/server/realtime/player';
import { AuthoritativeState } from '$lib/server/state/store';
import { failedTonight } from '$lib/server/songs/failed-tonight';
import { EMPTY_SONG_PROFILE, type Media, type QueueEntry, type QueueOp } from '$lib/contract';

const media = (id: string, over: Partial<Media> = {}): Media => ({
	id,
	source: 'youtube',
	sourceRef: 'x',
	title: id,
	durationSec: 100,
	stemStatus: 'ready',
	lyricsStatus: 'ready',
	instrumentalRef: `derived/stems/${id}-instrumental.flac`,
	songProfile: EMPTY_SONG_PROFILE,
	...over
});

const e = (id: string, singerId: string, i: number, over: Partial<QueueEntry> = {}): QueueEntry => ({
	id,
	mediaId: 'm1',
	singerId,
	status: 'queued',
	rotationSeq: i,
	addedAt: i + 1,
	...over
});

const cooking = media('cooking', { stemStatus: 'queued', instrumentalRef: undefined });

/** Maya sings `live` (m1); Ana waits with `ana1` (m2). `failed` songs failed tonight. */
function room(over: Partial<HubDeps> = {}, failed: string[] = []): HubDeps {
	const state = new AuthoritativeState();
	state.hydrate([e('live', 'maya', 0), e('ana1', 'ana', 1, { mediaId: 'm2' })], null);
	const mediaById = new Map(['m1', 'm2', 'm3', 'valerie'].map((id) => [id, media(id)]));
	mediaById.set('cooking', cooking);
	const deps: HubDeps = { state, publish: () => {}, mediaById, actorSingerId: 'maya' };
	handlePlayerCommand({ cmd: 'play' }, deps);
	return {
		...deps,
		actorSingerId: 'ana',
		failedTonight: (id) => failed.includes(id),
		songReady: (id) => mediaById.get(id) !== cooking,
		...over
	};
}

let n = 0;
const run = (op: QueueOp, deps: HubDeps) => runQueueCommand({ clientOpId: `c${++n}`, op }, deps);
const add = (mediaId: string, over: Partial<QueueEntry> = {}): QueueOp => ({
	op: 'line.add',
	entry: e(`new${++n}`, 'ana', 9, { mediaId, ...over })
});
const swap = (mediaId: string): QueueOp => ({ op: 'line.swap', id: 'ana1', mediaId, keyShift: 0 });
const code = (r: ReturnType<typeof runQueueCommand>) =>
	typeof r === 'object' && r && 'refused' in r ? r.refused.code : null;

test('#5324: a song that failed on stage tonight is failed tonight; one that finished since is not', () => {
	const playFailures = new Map<string, number>([['valerie', 1_000]]);
	const app = { now: () => 2_000, playFailures, jobs: { songFailed: () => false } };
	expect(failedTonight(app as never, 'valerie')).toBe(true);
	expect(failedTonight(app as never, 'm1')).toBe(false);
	expect(failedTonight({ ...app, now: () => 1_000 + 13 * 3_600_000 } as never, 'valerie')).toBe(false);
});

test('#5324: Add and swap refuse a song that failed tonight as cant_make', () => {
	expect(code(run(add('valerie'), room({}, ['valerie'])))).toBe('cant_make');
	expect(code(run(swap('valerie'), room({}, ['valerie'])))).toBe('cant_make');
	expect(code(run(add('m3'), room({}, ['valerie'])))).toBeNull();
});

test('#5325: only a ready song swaps in; the turn keeps its song', () => {
	const deps = room();
	expect(code(run(swap('cooking'), deps))).toBe('cant_make');
	expect(deps.state.entries.find((x) => x.id === 'ana1')?.mediaId).toBe('m2');
	expect(code(run(swap('m3'), deps))).toBeNull();
	expect(deps.state.entries.find((x) => x.id === 'ana1')?.mediaId).toBe('m3');
});

test('#5329: a song you already have waiting is refused as duplicate; someone else may still add it', () => {
	expect(code(run(add('m2'), room()))).toBe('duplicate');
	expect(
		code(run({ op: 'line.add', entry: e('theo1', 'theo', 9, { mediaId: 'm2' }) }, room({ actorSingerId: 'theo' })))
	).toBeNull();
});

test('#5332: an invite names only someone online and not singing now', () => {
	const roster = { listOnline: () => ['ana', 'maya', 'theo'], listAway: () => ['jo'] } as Partial<HubDeps>;
	const ask = (to: string) => code(run(add('m3', { duet: { state: 'invited', to } }), room(roster)));
	expect(ask('jo')).toBe('stale');
	expect(ask('maya')).toBe('stale');
	expect(ask('theo')).toBeNull();
});
