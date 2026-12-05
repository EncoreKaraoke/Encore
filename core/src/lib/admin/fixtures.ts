// Admin dev fixtures (00-shell §7, GAP-A10, D-32): `?state=` names equal the prototype's `?dev=` names, and combine
// comma-separated (`?state=offline,storagelow`). Pure; only a dev or ENCORE_FIXTURES=1 build loads this module
// (channel.ts), and fixture-registry.ts accepts the same names. Data follows prototypes/app/shared/admin-data.js.
import type { AdminSnapshot, JobBrief, NeedsYouItem, Worker } from '$lib/contract/state';
import { DEFAULT_MODEL_PROFILE, effectiveProfile, type ModelOverrides } from '$lib/contract';
import type { WorkerSettings } from '$lib/contract/admin-http';

export const ADMIN_STATES = [
	'first',
	'offline',
	'missing',
	'testfail',
	'storagelow',
	'plainhttp',
	'hidden',
	'asked',
	'expired',
	'nolog'
] as const;
export type AdminState = (typeof ADMIN_STATES)[number];

export const isAdminState = (v: string): v is AdminState => (ADMIN_STATES as readonly string[]).includes(v);

/** The admin names in a page's `?state=`, in the order given; any other name is the party loader's. */
export function adminStatesOf(search: URLSearchParams): AdminState[] {
	return search
		.getAll('state')
		.flatMap((s) => s.split(','))
		.map((s) => s.trim())
		.filter(isAdminState);
}

const MIN = 60_000;
const iso = (ms: number) => new Date(ms).toISOString();

function workers(now: number): Worker[] {
	const all = { fetch: true, stems: true, align: true };
	return [
		{
			id: 'stage-gpu',
			name: 'Stage GPU',
			machine: { host: 'Linux x86_64', platform: 'linux', cpus: 16, memGb: 32 },
			device: { kind: 'gpu', gpu: 'NVIDIA RTX 3060', gpuMemGb: 12 },
			status: 'working',
			lastSeen: iso(now),
			does: all,
			differs: 2,
			version: '0.1.0'
		},
		{
			id: 'kitchen-laptop',
			name: 'Kitchen laptop',
			machine: { host: 'Linux x86_64', platform: 'linux', cpus: 8, memGb: 16 },
			device: { kind: 'cpu' },
			status: 'idle',
			lastSeen: iso(now),
			does: all,
			differs: 0,
			version: '0.1.0'
		},
		{
			id: 'old-mini',
			name: 'Old mini',
			machine: { host: 'Linux x86_64', platform: 'linux', cpus: 4, memGb: 8 },
			device: { kind: 'cpu' },
			status: 'offline',
			lastSeen: iso(now - 126 * MIN),
			does: { fetch: false, stems: false, align: true },
			differs: 2,
			version: '0.1.0'
		}
	];
}

function job(now: number, over: Partial<JobBrief>): JobBrief {
	return {
		jobId: 'job-valerie',
		mediaId: 'media-valerie',
		title: 'Valerie',
		kind: 'stems',
		status: 'running',
		workerId: 'stage-gpu',
		stage: 'stems',
		pct: 42,
		since: iso(now - 2 * MIN),
		for: { singerId: 'theo' },
		forName: 'Theo',
		...over
	};
}

/** The AdminSnapshot for `states` at `nowMs`: the `?at=theo` box (three workers, one offline), then each state.
 *  `nolog` changes no snapshot field: it is A-24's fetched song log, which reads the name when it lands. */
export function adminFixture(states: readonly AdminState[], nowMs: number): AdminSnapshot {
	const on = new Set(states);
	// The prototype's "warning hidden for the room" is the storage one, so it brings low storage with it.
	if (on.has('hidden')) on.add('storagelow');
	const first = on.has('first');
	const https = !on.has('plainhttp');
	const ws = first ? [] : workers(nowMs);
	const gpu = ws.find((w) => w.id === 'stage-gpu');
	const laptop = ws.find((w) => w.id === 'kitchen-laptop');
	const valerie = job(nowMs, {});
	const queue: AdminSnapshot['queue'] = { running: [], waiting: [] };
	if (gpu && on.has('offline')) {
		Object.assign(gpu, { status: 'offline', lastSeen: iso(nowMs - 4 * MIN) });
		queue.waiting.push({ ...valerie, status: 'queued', workerId: null, stage: null, pct: null, why: 'busy' });
	} else if (gpu) {
		gpu.now = valerie;
		queue.running.push(valerie);
	}
	if (laptop && on.has('missing')) laptop.status = 'problem';
	if (gpu && on.has('testfail'))
		gpu.lastTest = { at: iso(nowMs - MIN), ok: false, failedJob: 'stems', testId: 'test-stage-gpu' };

	const needsYou: NeedsYouItem[] = [];
	const need = (i: Omit<NeedsYouItem, 'at'>, at = nowMs - 5 * MIN) => needsYou.push({ ...i, at: iso(at) });
	// A-06's order, as the server's needsYouOf builds it: no maker, offline workers, model missing, storage, http, asks.
	if (first) need({ id: 'no-worker', level: 'no', kind: 'no-worker', checkId: 'make', params: {} });
	for (const w of ws.filter((x) => x.status === 'offline'))
		need({ id: `worker-offline-${w.id}`, level: 'warn', kind: 'worker-offline', params: { name: w.name } });
	if (laptop && on.has('missing'))
		need({
			id: 'model-missing-kitchen-laptop',
			level: 'warn',
			kind: 'model-missing',
			params: { name: laptop.name, model: 'bs-roformer-1297' }
		});
	const low = on.has('storagelow');
	if (low) need({ id: 'storage-low', level: 'warn', kind: 'storage-low', checkId: 'space', params: {} });
	if (!https) need({ id: 'plain-http', level: 'info', kind: 'plain-http', checkId: 'join', params: {} });
	if (on.has('asked'))
		need({ id: 'ask-make', level: 'warn', kind: 'ask', checkId: 'make', params: {} }, nowMs - 2 * MIN);

	return {
		// A session that ran out reads as ended a minute ago; the channel then reports `expired` (ADM-SH-13).
		session: { until: on.has('expired') ? iso(nowMs - MIN) : '2027-01-01T00:00:00.000Z', via: 'key' },
		box: {
			version: '2.4.1',
			joinUrl: https ? 'https://encore.example.local' : 'http://192.168.1.20:3000',
			https,
			adminName: 'Ruth',
			workerTokenTail: '7f3a'
		},
		workers: ws,
		blocked: first ? ['fetch', 'stems', 'align'] : [],
		queue,
		needsYou,
		hidden: on.has('hidden')
			? [{ checkId: 'space', by: { singerId: 'ruth' }, byName: 'Ruth', role: 'admin', at: iso(nowMs - 9 * MIN) }]
			: [],
		storage: {
			capGb: 40,
			usedGb: low ? 38.1 : 18.4,
			freeGb: low ? 1.9 : 21.6,
			songsRoom: low ? 40 : 460,
			diskFreeGb: low ? 1.9 : 120,
			stopGb: 1,
			low
		},
		failedToday: { attempts: 0, newest: [] },
		openReports: 0,
		room: { id: 'room-pine42', code: 'PINE42', name: "Alex's living room", here: 8, cap: 20, host: null },
		tvExtras: { defs: [], state: [] }
	};
}

/** A-16's bulk re-make preview for a fixture box: the prototype's 15 songs made with the default HT-Demucs. */
export function remakeFixture(): import('$lib/contract/admin-http').RemakeGroup[] {
	return [{ oldModel: { id: 'htdemucs', label: 'HT-Demucs', downloaded: true, rank: 10 }, count: 15 }];
}

/** A-08's `GET …/workers/{id}/settings` for a fixture worker, which the real core never saw: a worker with overrides
 *  (`differs`) has the prototype's Stage GPU two, Demucs fine-tuned and Whisper medium. */
export function workerSettingsFixture(worker: Worker): WorkerSettings {
	const overrides: ModelOverrides = worker.differs
		? { stems: { model: 'htdemucs_ft' }, align: { asrModel: 'medium' } }
		: {};
	return {
		effective: effectiveProfile(DEFAULT_MODEL_PROFILE, overrides),
		overrides,
		does: worker.does,
		catalogue: null
	};
}
