// Admin dev fixtures (00-shell §7, GAP-A10, D-32): `?state=` names equal the prototype's `?dev=` names, and combine
// comma-separated (`?state=offline,storagelow`). Pure; only a dev or ENCORE_FIXTURES=1 build loads this module
// (channel.ts), and fixture-registry.ts accepts the same names. Data follows prototypes/app/shared/admin-data.js.
import type { AdminSnapshot, JobBrief, NeedsYouItem, Slot, Worker } from '$lib/contract/state';
import { DEFAULT_MODEL_PROFILE, effectiveProfile, type ModelOverrides } from '$lib/contract';
import type {
	AccountDetail,
	NetworkInfo,
	ProfileUsage,
	SourcesInfo,
	StorageInfo,
	WorkerSettings
} from '$lib/contract/admin-http';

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
	'nolog',
	// The app's own, with no prototype `?dev=`: the kitchen laptop speaks an older protocol than core's (#4134).
	'outdated'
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
			machine: { host: 'Linux x86_64', platform: 'linux', cpus: 16, memGb: 32, container: 'docker' },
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
			machine: { host: 'Linux x86_64', platform: 'linux', cpus: 8, memGb: 16, container: 'docker' },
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
			machine: { host: 'Linux x86_64', platform: 'linux', cpus: 4, memGb: 8, container: 'docker' },
			device: { kind: 'cpu' },
			status: 'offline',
			lastSeen: iso(now - 126 * MIN),
			does: { fetch: false, stems: false, align: true },
			// Its jobs turned off aren't model overrides, so none differ (admin.js `overrides`, saved-workers `differs`).
			differs: 0,
			version: '0.1.0'
		}
	];
}

function job(now: number, pct: number): JobBrief {
	return {
		jobId: 'job-livin-prayer',
		mediaId: 'livin-prayer',
		title: "Livin' on a Prayer",
		kind: 'stems',
		status: 'running',
		workerId: 'stage-gpu',
		stage: 'stems',
		pct,
		since: iso(now - 2 * MIN),
		for: { singerId: 'kai' },
		forName: 'Kai',
		signColour: 'orange'
	};
}

/** The prototype's moments (party.js `M`), as far as Admin reads them: Kai's song being made and how far, and from
 *  the duet Alex is host. At `late` that song has failed (owner decision 3) and nothing is being made. */
const MOMENTS: Record<string, { pct: number | null; host: boolean }> = {
	theo: { pct: 20, host: false },
	jo: { pct: 55, host: false },
	duet: { pct: 90, host: true },
	late: { pct: null, host: true },
	finale: { pct: null, host: true }
};

/** The AdminSnapshot for `states` at `nowMs` and the prototype's moment `at` (default `theo`): three workers, one
 *  offline, then each state. `nolog` changes no snapshot field: it is A-24's fetched song log, which reads the name
 *  when it lands. */
export function adminFixture(states: readonly AdminState[], nowMs: number, at = 'theo'): AdminSnapshot {
	const on = new Set(states);
	const moment = MOMENTS[at] ?? MOMENTS.theo!;
	// The prototype's "warning hidden for the room" is the storage one, so it brings low storage with it.
	if (on.has('hidden')) on.add('storagelow');
	const first = on.has('first');
	const https = !on.has('plainhttp');
	const ws = first ? [] : workers(nowMs);
	const gpu = ws.find((w) => w.id === 'stage-gpu');
	const laptop = ws.find((w) => w.id === 'kitchen-laptop');
	const making = moment.pct === null ? null : job(nowMs, moment.pct);
	const queue: AdminSnapshot['queue'] = { running: [], waiting: [] };
	if (gpu && on.has('offline')) {
		Object.assign(gpu, { status: 'offline', lastSeen: iso(nowMs - 4 * MIN) });
		if (making)
			queue.waiting.push({ ...making, status: 'queued', workerId: null, stage: null, pct: null, why: 'busy' });
	} else if (gpu && making) {
		gpu.now = making;
		queue.running.push(making);
	} else if (gpu) gpu.status = 'idle';
	const failed = !first && moment.pct === null;
	// Its missing model is an override (admin.js `lap.over.stemsModel`), so it differs once (workerSettingsFixture).
	if (laptop && on.has('missing')) Object.assign(laptop, { status: 'problem', differs: 1 });
	if (laptop && on.has('outdated')) Object.assign(laptop, { outdated: true, version: '0.1.0' });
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
	if (low) need({ id: 'storage-low', level: 'no', kind: 'storage-low', checkId: 'space', params: {} });
	if (!https) need({ id: 'plain-http', level: 'warn', kind: 'plain-http', checkId: 'join', params: {} });
	// party.js `failures`: after the duet, Livin' on a Prayer failed at stems on Stage GPU, then hung twice on Kitchen
	// laptop (fixture-job-log.ts); the line names the last try, as the box's own (`failedSongs`) does. Kai kept their spot
	// and picked Wonderwall (party.js `swap`).
	if (failed)
		need({
			id: 'failed-song-livin-prayer',
			level: 'info',
			kind: 'failed-song',
			params: {
				song: "Livin' on a Prayer",
				mediaId: 'livin-prayer',
				job: 'stems',
				worker: 'Kitchen laptop',
				reason: 'hung',
				singer: 'Kai',
				swap: 'Wonderwall'
			}
		});
	if (on.has('asked'))
		need({ id: 'ask-make', level: 'info', kind: 'ask', checkId: 'make', params: { name: 'Sam' } }, nowMs - 2 * MIN);
	// admin-data.js `hiddenDemo`: hidden by tonight's host, or with no host yet by the admin.
	const hider = moment.host
		? { by: { singerId: 'alex' }, byName: 'Alex', role: 'host' as const }
		: { by: { singerId: 'ruth' }, byName: 'Ruth', role: 'admin' as const };

	return {
		// A session that ran out reads as ended a minute ago; the channel then reports `expired` (ADM-SH-13).
		session: { until: on.has('expired') ? iso(nowMs - MIN) : '2027-01-01T00:00:00.000Z', via: 'key' },
		box: {
			version: '2.4.1',
			joinUrl: https ? 'https://encore.example.local' : 'http://192.168.1.20:3000',
			https,
			adminName: 'Ruth',
			workerTokenTail: '7f3a',
			songsMade: !first
		},
		workers: ws,
		blocked: first ? ['fetch', 'stems', 'align'] : [],
		queue,
		needsYou,
		hidden: on.has('hidden') ? [{ checkId: 'space', ...hider, at: iso(nowMs - 9 * MIN) }] : [],
		// party.js `box.storage`, the same numbers the phones' "Room for new songs" check reads.
		storage: {
			capGb: 150,
			usedGb: low ? 148.1 : 127.2,
			freeGb: low ? 1.9 : 22.8,
			songsRoom: low ? 30 : 400,
			diskFreeGb: 214,
			stopGb: 1,
			low
		},
		// admin-data.js's attempts, the same at every moment: Bohemian Rhapsody's stems failed once, then hung twice on
		// Kitchen laptop, and Uptown Funk's hung once before its retry made it. A first run keeps them, as A-07's pill does.
		failedToday: { attempts: 4, newest: [] },
		// admin-data.js `reports`: three still open (none on a first run).
		openReports: first ? 0 : 3,
		room: {
			id: 'room-pine42',
			code: 'PINE42',
			name: "Alex's living room",
			here: 8,
			cap: 20,
			host: moment.host
				? { by: { singerId: 'alex' }, since: iso(nowMs - 30 * MIN), locks: ['skip'], all: false }
				: null,
			...(moment.host ? { hostName: 'Alex' } : {})
		},
		// None here: A-25 reads the real core's extras (its GET) on a fixture box.
		tvExtras: { defs: [], state: [], screens: [], connected: 0 }
	};
}

/** A-16's bulk re-make preview for a fixture box: the prototype's 15 songs made with the default HT-Demucs. */
export function remakeFixture(): import('$lib/contract/admin-http').RemakeGroup[] {
	return [{ oldModel: { id: 'htdemucs', label: 'HT-Demucs', downloaded: true, rank: 10 }, count: 15 }];
}

/** A-20's page for a fixture box (admin-data.js `box`): this browser is in with the key until the snapshot's date,
 *  Ruth's login is this phone's and opens Admin, three admin sessions are open, and the key is minted (a link). */
export interface AccessFixture {
	via: 'key';
	until: string | null;
	fixed: boolean;
	masked: string;
	me: { name: string; admin: boolean };
	open: number;
}
export function accessFixture(until: string | null): AccessFixture {
	return {
		via: 'key',
		until,
		fixed: false,
		masked: 'http://192.168.1.20:3000/admin#k=ADMIN-KEY-••••',
		me: { name: 'Ruth', admin: true },
		open: 3
	};
}

/** A-13's `GET /api/admin/storage` for a fixture box: the snapshot's numbers and admin-data.js's parts, with 4.3 GB
 *  of made files (12 songs) to clear. */
export function storageFixture(box: AdminSnapshot['storage']): StorageInfo {
	return {
		...box,
		freeGb: box.freeGb ?? 0,
		parts: [
			{ id: 'audio', bytes: 52_200_000_000, keep: true },
			{ id: 'derived', bytes: 74_500_000_000, clearableGb: 4.1, keep: false },
			{ id: 'meta', bytes: 320_000_000, keep: true },
			{ id: 'thumbs', bytes: 180_000_000, clearableGb: 0.18, keep: false }
		],
		clearPreview: { gb: 4.3, songs: 12, bytes: 4_300_000_000 }
	};
}

/** A-14's `GET /api/admin/network` for a fixture box: the prototype's https proxy and Wi-Fi addresses, the snapshot's
 *  pick, and a box that reached itself. */
export function networkFixture(box: AdminSnapshot['box'], nowMs: number): NetworkInfo {
	return {
		joinOrigin: box.joinUrl,
		options: [
			{ origin: 'https://encore.example.local', kind: 'proxy' },
			{ origin: 'http://192.168.1.20:3000', kind: 'lan' }
		],
		https: box.https,
		lastCheck: { ok: true, at: iso(nowMs) }
	};
}

/** A-17/A-18's saved accounts (admin-data.js `accounts`, names and slots from party.js): Ruth's is the one login that
 *  opens Admin and is this browser's; on the `?at=duet` box Alex is tonight's host. */
export function accountsFixture(nowMs: number, at: string | null): AccountDetail[] {
	const row = (
		personId: string,
		name: string,
		slot: Slot,
		phones: number,
		hasPassword: boolean,
		seenMin: number,
		nightsKept: number,
		admin = false
	): AccountDetail => ({
		personId,
		name,
		slot,
		phones,
		hasPassword,
		nightsKept,
		lastSeen: iso(nowMs - seenMin * MIN),
		admin,
		isHostNow: personId === 'alex' && at === 'duet',
		isMe: personId === 'ruth',
		lastAdminLogin: admin,
		pending: false
	});
	return [
		row('alex', 'Alex', 1, 2, true, 4, 9),
		row('priya', 'Priya', 5, 1, true, 6, 7),
		row('mina', 'Mina', 6, 1, false, 8, 3),
		row('theo', 'Theo', 3, 3, true, 2, 5),
		row('jo', 'Jo', 4, 1, false, 12, 1),
		row('ruth', 'Ruth', 9, 2, true, 3, 6, true)
	];
}

/** A-08's `GET …/workers/{id}/settings` for a fixture worker, which the real core never saw: Stage GPU has the
 *  prototype's two model overrides, Demucs fine-tuned and Whisper medium. Old mini's two differences are its jobs
 *  turned off, so it has none to reset (admin-data.js `over`). At `?state=missing` Kitchen laptop has the one stem
 *  model it lacks (admin.js `S.dev.missing`). */
export function workerSettingsFixture(worker: Worker): WorkerSettings {
	const overrides: ModelOverrides =
		worker.id === 'stage-gpu' && worker.differs
			? { stems: { model: 'htdemucs_ft' }, align: { asrModel: 'medium' } }
			: worker.id === 'kitchen-laptop' && worker.status === 'problem'
				? { stems: { engine: 'roformer', model: 'bs-roformer-1297' } }
				: {};
	return {
		effective: effectiveProfile(DEFAULT_MODEL_PROFILE, overrides),
		overrides,
		does: worker.does,
		catalogue: null
	};
}

/** A-09's usage counts for a fixture box, which the real core never saw: each field's workers, less those whose
 *  settings above override it (Stage GPU's stem model and Whisper size). */
export function profileUsageFixture(
	workers: readonly Worker[],
	paths: readonly string[]
): Record<string, ProfileUsage> {
	const overrides = workers.map((w) => workerSettingsFixture(w).overrides as Record<string, object | undefined>);
	return Object.fromEntries(
		paths.map((path) => {
			const [job, field] = path.split('.') as [string, string];
			const changed = overrides.filter((o) => field in (o[job] ?? {})).length;
			return [path, { using: workers.length - changed, of: workers.length, changed }];
		})
	);
}

/** A-15's `GET /api/admin/sources` for a fixture box: its online workers checked at start, YouTube refused one fetch a
 *  day ago (the prototype's 429), and every worker runs the prototype's settings (MusicBrainz on, offline mode off, the
 *  default lyrics providers). */
export function sourcesFixture(workers: readonly Worker[], nowMs: number): SourcesInfo {
	const online = workers.filter((w) => w.status !== 'offline' && w.status !== 'problem').map((w) => w.name);
	const each = (v: string) => Object.fromEntries(workers.map((w) => [w.id, v]));
	return {
		audio: [{ id: 'ytdlp', label: 'YouTube (yt-dlp)' }],
		checks: {
			youtube: { ok: online.length > 0, by: online, lastRefusalAt: iso(nowMs - 24 * 60 * MIN) },
			lyrics: { ok: online.length > 0, providers: ['LRCLIB'] }
		},
		env: [
			{ key: 'ENCORE_ANNOTATE', perWorker: each('1') },
			{ key: 'ENCORE_OFFLINE', perWorker: each('0') },
			{ key: 'ENCORE_LRCMUX_URL', perWorker: each('') },
			{ key: 'ENCORE_LRCLIB_URL', perWorker: each('') }
		]
	};
}
