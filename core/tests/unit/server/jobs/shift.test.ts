// Keys made ahead (#4514): a key set on On deck is made on a worker, so the TV can play it without shifting live.
import { test, expect } from 'bun:test';
import { migratedDb, seedRows } from '$lib/server/db/test-db';
import { WorkerHub } from '$lib/server/jobs/worker-hub';
import { KEY_SETTLE_MS } from '$lib/server/jobs/key-shifts';
import { WorkerRegistry } from '$lib/server/jobs/registry';
import { JobRepository } from '$lib/server/jobs/repository';
import { assignParams, requiredCapability } from '$lib/server/jobs/dispatch';
import { keysAsked, keysWanted, type StageKey } from '$lib/server/jobs/shift';
import { applyMadeKeys, liveMadeKeys, parseMadeKeys, playableMadeKey } from '$lib/server/media/made-keys';
import { staleStemsOnDisk } from '$lib/server/media/retention';
import { stemOutputTag } from '$lib/server/media/paths';
import { queueSidecarTask } from '$lib/server/media/sidecar';
import { PROTOCOL, type Media, type ServerEvent, type WorkerCommand } from '$lib/contract';

const T0 = 1_700_000_000_000;
const INST = 'derived/stems/m1-instrumental.flac';
const MIX = 'derived/stems/m1-guidemix.flac';

const ready = (over: Partial<Media> = {}): Media => ({
	id: 'm1',
	source: 'youtube',
	sourceRef: 'vid-m1',
	title: 'm1',
	durationSec: 200,
	stemStatus: 'ready',
	lyricsStatus: 'ready',
	instrumentalRef: INST,
	vocalsRef: 'derived/stems/m1-vocals.flac',
	guideMixRef: MIX,
	...over
});

type Entry = { id: string; status: string; mediaId: string; keyShift?: number };

function harness(queue: Entry[], capabilities = ['stems', 'shift'], stage: { on: StageKey | null } = { on: null }) {
	const jobs = new JobRepository(seedRows(migratedDb(), { media: ['m1', 'm2'] }));
	const mediaById = new Map<string, Media>([['m1', ready()]]);
	const sent: WorkerCommand[] = [];
	const broadcasts: ServerEvent[] = [];
	const deleted: string[][] = [];
	const synced: string[] = [];
	const landed: string[] = [];
	const clock = { at: T0 };
	const hub = new WorkerHub({
		jobs,
		registry: new WorkerRegistry(),
		mediaById,
		toWorker: (_w, cmd) => sent.push(cmd),
		broadcast: (e) => broadcasts.push(e),
		persistMedia: () => {},
		deleteRefs: (refs) => void deleted.push(refs),
		now: () => clock.at,
		queueEntries: () => queue,
		currentEntryId: () => null,
		onMediaReady: (mediaId) => void synced.push(mediaId),
		stageKey: () => stage.on,
		onKeysMade: (id) => void landed.push(id)
	});
	hub.handle({ type: 'worker:hello', workerId: 'w1', capabilities, concurrency: 1, version: '1', protocol: PROTOCOL });
	return { hub, jobs, mediaById, sent, broadcasts, deleted, clock, synced, landed };
}

/** The reaper's ticks until the wanted keys have held still for KEY_SETTLE_MS (#5645), as a singer's last tap does. */
function ask(h: ReturnType<typeof harness>) {
	h.hub.makeKeys();
	h.clock.at += KEY_SETTLE_MS;
	h.hub.makeKeys();
}

const assigns = (sent: WorkerCommand[]) =>
	sent.filter((c) => c.type === 'job:assign') as Extract<WorkerCommand, { type: 'job:assign' }>[];

const made = (tag: string, key: number) => {
	const k = `${tag}k${key > 0 ? 'p' : 'm'}${Math.abs(key)}`;
	return {
		key,
		instrumental: `derived/stems/m1-${k}-instrumental.flac`,
		guideMix: `derived/stems/m1-${k}-guidemix.flac`
	};
};

function complete(h: ReturnType<typeof harness>, jobId: string, keys: unknown) {
	h.hub.handle({ type: 'job:accept', workerId: 'w1', jobId });
	h.hub.handle({ type: 'job:complete', workerId: 'w1', jobId, mediaUri: INST, artifacts: { keys } as never });
}

test('a waiting turn set off its key gets a shift job, sent the keys and the stems, and nobody is told', () => {
	const h = harness([
		{ id: 'e1', status: 'queued', mediaId: 'm1', keyShift: 2 },
		{ id: 'e2', status: 'queued', mediaId: 'm1', keyShift: -3 },
		{ id: 'e3', status: 'queued', mediaId: 'm1', keyShift: 2 }
	]);
	ask(h);
	h.hub.dispatch();
	const [a] = assigns(h.sent);
	expect(a?.jobType).toBe('shift');
	expect(a?.params).toEqual({
		instrumentalRef: INST,
		guideMixRef: MIX,
		keys: [-3, 2],
		outputTag: stemOutputTag(a!.jobId)
	});
	h.hub.handle({ type: 'job:accept', workerId: 'w1', jobId: a!.jobId });
	expect(h.broadcasts.filter((e) => e.type === 'media:status')).toEqual([]);
});

test('no shift job while no worker can make one, or the song is not ready, or every key is its own', () => {
	const turn = [{ id: 'e1', status: 'queued', mediaId: 'm1', keyShift: 2 }];
	const none = harness(turn, ['stems']);
	ask(none);
	expect(none.jobs.findLive('m1', 'shift')).toBeNull();

	const making = harness(turn);
	making.mediaById.get('m1')!.stemStatus = 'queued';
	ask(making);
	expect(making.jobs.findLive('m1', 'shift')).toBeNull();

	const flat = harness([{ id: 'e1', status: 'queued', mediaId: 'm1', keyShift: 0 }]);
	ask(flat);
	expect(flat.jobs.findLive('m1', 'shift')).toBeNull();
});

test('a completion names the keys the TV may play, and a key reset to 0 while queued cancels the job', () => {
	const queue: Entry[] = [{ id: 'e1', status: 'queued', mediaId: 'm1', keyShift: 2 }];
	const h = harness(queue);
	ask(h);
	h.hub.dispatch();
	const id = assigns(h.sent)[0]!.jobId;
	complete(h, id, { from: INST, made: [made(stemOutputTag(id), 2)] });
	expect(liveMadeKeys(h.mediaById.get('m1'))).toEqual([made(stemOutputTag(id), 2)]);
	expect(h.jobs.byId(id)?.status).toBe('ready');
	// Made: nothing more is asked for.
	ask(h);
	expect(h.jobs.findLive('m1', 'shift')?.id).toBe(id);

	queue[0]!.keyShift = 4;
	ask(h);
	const again = h.jobs.findLive('m1', 'shift')!;
	expect(again.status).toBe('queued');
	queue[0]!.keyShift = 0;
	h.hub.dispatch();
	expect(h.jobs.byId(again.id)?.status).toBe('canceled');
});

test('a key is asked for once per stems: one a worker failed is shifted live, not asked for every tick', () => {
	const h = harness([{ id: 'e1', status: 'queued', mediaId: 'm1', keyShift: 2 }]);
	ask(h);
	h.hub.dispatch();
	const id = assigns(h.sent)[0]!.jobId;
	h.hub.handle({ type: 'job:accept', workerId: 'w1', jobId: id });
	h.hub.handle({ type: 'job:failed', workerId: 'w1', jobId: id, error: 'no rubberband', retryable: false });
	expect(h.jobs.byId(id)?.status).toBe('failed');
	ask(h);
	expect(h.jobs.findLive('m1', 'shift')).toBeNull();
	expect(h.broadcasts.filter((e) => e.type === 'media:status')).toEqual([]);
});

test('keys made from stems since replaced are dropped, and their files retired', async () => {
	const queue: Entry[] = [{ id: 'e1', status: 'queued', mediaId: 'm1', keyShift: 2 }];
	const h = harness(queue);
	ask(h);
	h.hub.dispatch();
	const id = assigns(h.sent)[0]!.jobId;
	const tag = stemOutputTag(id);
	complete(h, id, { from: 'derived/stems/m1-old-instrumental.flac', made: [made(tag, 2)] });
	expect(h.mediaById.get('m1')!.madeKeys).toBeUndefined();
	// Deleted once the song is out of its turn, as any retired stem is.
	expect(h.deleted).toEqual([]);
	queue[0]!.status = 'played';
	h.hub.settlement.settle();
	await queueSidecarTask('m1', async () => {});
	expect(h.deleted.flat().sort()).toEqual([made(tag, 2).guideMix, made(tag, 2).instrumental].sort());
});

test('a key no waiting turn wants by the time it is made is not kept, and its files are deleted', async () => {
	const queue: Entry[] = [
		{ id: 'e1', status: 'queued', mediaId: 'm1', keyShift: 2 },
		{ id: 'e2', status: 'queued', mediaId: 'm1', keyShift: -1 }
	];
	const h = harness(queue);
	ask(h);
	h.hub.dispatch();
	const id = assigns(h.sent)[0]!.jobId;
	const tag = stemOutputTag(id);
	// The first singer moves to +3 while +2 and −1 are made; the second's −1 is still wanted.
	queue[0]!.keyShift = 3;
	complete(h, id, { from: INST, made: [made(tag, 2), made(tag, -1)] });
	expect(liveMadeKeys(h.mediaById.get('m1')).map((k) => k.key)).toEqual([-1]);
	await queueSidecarTask('m1', async () => {});
	expect(h.deleted.flat().sort()).toEqual([made(tag, 2).guideMix, made(tag, 2).instrumental].sort());
	expect(keysAsked('m1', queue)).toEqual([-1, 3]);
});

test('a stored or reported key is read, never trusted: another song’s file or a key its name does not say is dropped', () => {
	const tag = 'j1';
	const got = parseMadeKeys('m1', {
		from: INST,
		made: [
			made(tag, 2),
			{ key: 3, instrumental: 'derived/stems/m2-j1kp3-instrumental.flac' },
			{ key: 4, instrumental: 'derived/stems/m1-j1kp5-instrumental.flac' },
			{ key: 9, instrumental: 'derived/stems/m1-j1kp9-instrumental.flac' },
			{ key: -1, instrumental: 'derived/stems/m1-j1km1-instrumental.flac', guideMix: '../etc/passwd' }
		]
	});
	expect(got).toEqual({
		from: INST,
		made: [{ key: -1, instrumental: 'derived/stems/m1-j1km1-instrumental.flac' }, made(tag, 2)]
	});
	expect(parseMadeKeys('m1', { from: INST, made: [] })).toBeUndefined();
	expect(parseMadeKeys('m1', 'garbage')).toBeUndefined();
});

test('a key made again displaces only its own old files, and keys from other stems are not merged', () => {
	const m = ready({ madeKeys: { from: INST, made: [made('a', 2), made('a', -1)] } });
	const { applied, displaced } = applyMadeKeys(m, { from: INST, made: [made('b', 2)] });
	expect(applied).toBe(true);
	expect(m.madeKeys!.made).toEqual([made('a', -1), made('b', 2)]);
	expect(displaced.sort()).toEqual([made('a', 2).guideMix, made('a', 2).instrumental].sort());
	expect(applyMadeKeys(m, { from: 'derived/stems/m1-x-instrumental.flac', made: [made('c', 3)] }).applied).toBe(false);
});

test('the keys wanted are the waiting turns’ own, clamped, without the ones made, and none before the stems', () => {
	const m = ready({ madeKeys: { from: INST, made: [made('a', 2)] } });
	const turns = [
		{ mediaId: 'm1', status: 'queued', keyShift: 2 },
		{ mediaId: 'm1', status: 'queued', keyShift: 12 },
		{ mediaId: 'm1', status: 'played', keyShift: -4 },
		{ mediaId: 'm2', status: 'queued', keyShift: 1 }
	];
	expect(keysWanted(m, turns)).toEqual([7]);
	expect(keysWanted(ready({ stemStatus: 'queued' }), turns)).toEqual([]);
	// Made from stems since replaced: wanted again.
	expect(keysWanted(ready({ madeKeys: { from: 'old', made: [made('a', 2)] } }), turns)).toEqual([2, 7]);
});

test('a shift needs the `shift` capability, and a fresh assignment carries no keys it was not given', () => {
	expect(requiredCapability('shift')).toBe('shift');
	expect(assignParams('shift', ready(), undefined, 'J1', [1])).toEqual({
		instrumentalRef: INST,
		guideMixRef: MIX,
		keys: [1],
		outputTag: 'j1'
	});
});

test('at boot, a made key the song plays is kept and one a live shift job writes is not stale', async () => {
	const m = ready({ madeKeys: { from: INST, made: [made('a', 2)] } });
	const names = [
		'm1-akp2-instrumental.flac',
		'm1-akp2-guidemix.flac',
		'm1-jobkm3-instrumental.flac',
		'm1-zkp1-guidemix.flac'
	];
	const stale = await staleStemsOnDisk([m], () => ['job'], { list: async () => names });
	expect(stale.get('m1')).toEqual(['derived/stems/m1-zkp1-guidemix.flac']);
});

// #5645: a TV that can't change the key plays only a key made ahead, so these decide what the room hears.

test('a run of taps makes one job: none until the keys hold still for KEY_SETTLE_MS, then the last key', () => {
	const queue: Entry[] = [{ id: 'e1', status: 'queued', mediaId: 'm1', keyShift: 1 }];
	const h = harness(queue);
	for (const key of [1, 2, 3]) {
		queue[0]!.keyShift = key;
		h.hub.makeKeys();
		h.clock.at += KEY_SETTLE_MS / 2;
	}
	h.hub.makeKeys();
	expect(h.jobs.findLive('m1', 'shift')).toBeNull();
	h.clock.at += KEY_SETTLE_MS / 2;
	h.hub.makeKeys();
	h.hub.dispatch();
	expect(assigns(h.sent).map((a) => a.params?.keys)).toEqual([[3]]);
});

test('the next turn’s key goes before a later song still being made', () => {
	const queue: Entry[] = [
		{ id: 'e1', status: 'queued', mediaId: 'm1', keyShift: 2 },
		{ id: 'e2', status: 'queued', mediaId: 'm2' }
	];
	const h = harness(queue, [requiredCapability('stems'), 'shift']);
	h.mediaById.set('m2', ready({ id: 'm2', stemStatus: 'queued', instrumentalRef: undefined, guideMixRef: undefined }));
	h.jobs.enqueue('m2', 'stems', 0, T0);
	ask(h);
	h.hub.dispatch();
	expect(assigns(h.sent).map((a) => [a.jobType, a.mediaId])).toEqual([['shift', 'm1']]);
});

test('a key sent and failed reads as unmade, with nothing still making it; one being made or made does not', () => {
	const queue: Entry[] = [{ id: 'e1', status: 'queued', mediaId: 'm1', keyShift: 2 }];
	const h = harness(queue);
	ask(h);
	expect(h.hub.keyUnmade('m1', 2)).toBe(false); // queued, not yet sent
	h.hub.dispatch();
	const id = assigns(h.sent)[0]!.jobId;
	h.hub.handle({ type: 'job:accept', workerId: 'w1', jobId: id });
	expect(h.hub.keyUnmade('m1', 2)).toBe(false); // being made
	h.hub.handle({ type: 'job:failed', workerId: 'w1', jobId: id, error: 'no rubberband', retryable: false });
	expect(h.hub.keyUnmade('m1', 2)).toBe(true);
	expect([h.hub.keyUnmade('m1', 0), h.hub.keyUnmade('m1', 3)]).toEqual([false, false]);
});

test('a key that fails for good republishes the room, so On deck stops saying it is being made; a retry does not', () => {
	const h = harness([{ id: 'e1', status: 'queued', mediaId: 'm1', keyShift: 2 }]);
	ask(h);
	h.hub.dispatch();
	const id = assigns(h.sent)[0]!.jobId;
	h.hub.handle({ type: 'job:accept', workerId: 'w1', jobId: id });
	h.hub.handle({ type: 'job:failed', workerId: 'w1', jobId: id, error: 'busy', retryable: true });
	expect(h.synced).toEqual([]); // requeued: still making
	h.clock.at += 60_000;
	h.hub.dispatch();
	const again = assigns(h.sent).at(-1)!.jobId;
	h.hub.handle({ type: 'job:accept', workerId: 'w1', jobId: again });
	h.hub.handle({ type: 'job:failed', workerId: 'w1', jobId: again, error: 'no rubberband', retryable: false });
	expect(h.synced).toEqual(['m1']);
	expect(h.hub.keyUnmade('m1', 2)).toBe(true);
	expect(h.broadcasts.filter((e) => e.type === 'media:status')).toEqual([]); // the song itself stays ready
});

test('only the file the TV plays is made: a guide mix alone is a key the song plays, an instrumental alone is not', () => {
	const tag = 'j1';
	const mixOnly = { key: 2, guideMix: made(tag, 2).guideMix };
	const instOnly = { key: -1, instrumental: made(tag, -1).instrumental };
	expect(parseMadeKeys('m1', { from: INST, made: [mixOnly, instOnly] })?.made).toEqual([instOnly, mixOnly]);
	const m = ready({ madeKeys: { from: INST, made: [instOnly, mixOnly] } });
	expect(playableMadeKey(m, 2)).toEqual(mixOnly);
	expect(playableMadeKey(m, -1)).toBeUndefined(); // the song has a guide mix, which the TV plays
	const noMix = ready({ guideMixRef: undefined, madeKeys: { from: INST, made: [instOnly, mixOnly] } });
	expect(playableMadeKey(noMix, -1)).toEqual(instOnly);
	expect(playableMadeKey(noMix, 2)).toBeUndefined();
});

test('mid-song on a TV that can’t shift, the stage’s key is made first, kept at completion, and the stage told', () => {
	// The stage's song is m1 (its turn playing, so not waiting); m2's stems wait, and would go first otherwise.
	const queue: Entry[] = [
		{ id: 'e1', status: 'playing', mediaId: 'm1', keyShift: 0 },
		{ id: 'e2', status: 'queued', mediaId: 'm2' }
	];
	const stage = { on: { mediaId: 'm1', keyShift: 2 } as StageKey | null };
	const h = harness(queue, [requiredCapability('stems'), 'shift'], stage);
	h.mediaById.set('m2', ready({ id: 'm2', stemStatus: 'queued', instrumentalRef: undefined, guideMixRef: undefined }));
	h.jobs.enqueue('m2', 'stems', 0, T0);
	ask(h);
	h.hub.dispatch();
	const [a] = assigns(h.sent);
	expect([a?.jobType, a?.mediaId, a?.params?.keys]).toEqual(['shift', 'm1', [2]]);
	const own = { key: 2, guideMix: made(stemOutputTag(a!.jobId), 2).guideMix };
	complete(h, a!.jobId, { from: INST, made: [own] });
	expect(liveMadeKeys(h.mediaById.get('m1'))).toEqual([own]);
	expect(h.landed).toEqual(['m1']);
	// A TV that shifts live asks for nothing mid-song.
	stage.on = null;
	expect(keysAsked('m1', queue, stage.on)).toEqual([]);
});

test('a completion with the guide mix alone is kept, and a file not the job’s own is dropped from its key', () => {
	const queue: Entry[] = [{ id: 'e1', status: 'queued', mediaId: 'm1', keyShift: 2 }];
	const h = harness(queue);
	ask(h);
	h.hub.dispatch();
	const id = assigns(h.sent)[0]!.jobId;
	const own = made(stemOutputTag(id), 2).guideMix;
	complete(h, id, { from: INST, made: [{ key: 2, guideMix: own, instrumental: made('other', 2).instrumental }] });
	expect(liveMadeKeys(h.mediaById.get('m1'))).toEqual([{ key: 2, guideMix: own }]);
	expect(playableMadeKey(h.mediaById.get('m1'), 2)?.guideMix).toBe(own);
});
