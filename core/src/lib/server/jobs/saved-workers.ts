// Saved workers (D-15 B1): every worker that said hello, kept so A-07 lists it offline after a restart. The live
// registry stays the routing truth; this table is what the admin reads and renames. See docs/SERVER.md#saved-workers.
import { and, count, eq, inArray, isNotNull, isNull, lte, notInArray } from 'drizzle-orm';
import type { DB } from '../db/index';
import { workers } from '../db/schema';
import {
	overrideCount,
	type JobType,
	type ModelOverrides,
	type ProcessSettings,
	type Worker,
	type WorkerHost,
	type WorkerProfile
} from '../../contract';
import { isOlder, type WorkerSession } from './registry';
import { requiredCapability } from './dispatch';
import { isGpuAccelerator } from './accelerator';

/** What a hello leaves in `workers.last_hello`: named fields only, so no hostname can ride in (DL-OWN-09). */
export interface SavedHello {
	capabilities: string[];
	version: string;
	host: Pick<
		WorkerHost,
		| 'platform'
		| 'machine'
		| 'cpuCount'
		| 'accelerator'
		| 'deviceName'
		| 'memoryBytes'
		| 'vramBytes'
		| 'container'
		| 'containerEngine'
	>;
	profile?: WorkerProfile;
	/** Its last catalogue's aligner and speech-to-text ids (D-15 B4), so a pick for it can be checked offline.
	 *  Ids only: the stems list can run to the zoo's hundreds. Absent until its first catalogue. */
	models?: SavedModels;
}

export interface SavedModels {
	aligners: string[];
	asr: string[];
}

export const WORKER_NAME_MAX = 24;
/** D-46: Forget's Undo window, and the signed token's use. */
export const FORGET_UNDO_MS = 10_000;
export const FORGET_USE = 'worker.forget';
export interface ForgetUndo {
	id: string;
}
export const WORKER_ROWS_MAX = 64;
const DAY_MS = 86_400_000;
const JOB_TYPES: readonly JobType[] = ['fetch', 'stems', 'align'];

const str = (v: unknown, max = 128) => (typeof v === 'string' && v.length <= max ? v : undefined);
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : undefined);

export function savedHello(session: WorkerSession): SavedHello {
	const h: Partial<WorkerHost> = session.host ?? {};
	const host: SavedHello['host'] = {};
	const platform = str(h.platform);
	const machine = str(h.machine, 32);
	const deviceName = str(h.deviceName);
	if (platform) host.platform = platform;
	if (machine) host.machine = machine;
	if (deviceName) host.deviceName = deviceName;
	if (num(h.cpuCount) !== undefined) host.cpuCount = h.cpuCount;
	if (num(h.memoryBytes) !== undefined) host.memoryBytes = h.memoryBytes;
	if (num(h.vramBytes) !== undefined) host.vramBytes = h.vramBytes;
	if (typeof h.container === 'boolean') host.container = h.container;
	if (h.containerEngine === 'docker' || h.containerEngine === 'podman') host.containerEngine = h.containerEngine;
	if (h.accelerator && (isGpuAccelerator(h.accelerator) || h.accelerator === 'cpu')) host.accelerator = h.accelerator;
	return {
		capabilities: session.capabilities.slice(0, 64).filter((c) => str(c, 64)),
		version: str(session.version, 64) ?? '',
		host,
		...(session.profile ? { profile: session.profile } : {})
	};
}

/** `workers.settings`: its overrides of the model profile (D-15 B2) and the job types turned off for it (B3, which
 *  routing honours from ENC-API-083). Stored as `{ stems?, align?, fetch?, off? }`. */
export interface StoredWorkerSettings {
	overrides: ModelOverrides;
	off: JobType[];
}

export function storedSettings(json: string): StoredWorkerSettings {
	let parsed: unknown = null;
	try {
		parsed = JSON.parse(json);
	} catch {
		// An unreadable row is no settings at all, never an error.
	}
	const raw = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
	const { off, ...overrides } = raw;
	return {
		overrides: overrides as ModelOverrides,
		off: Array.isArray(off) ? JOB_TYPES.filter((t) => off.includes(t)) : []
	};
}

/** What it can do and was not turned off for. "Can do" is dispatch's own test, the capability `requiredCapability` asks
 *  for (`fetch:ytdlp`, the stem engine's), so a row never says "off" for a job the box routes to it (#2971). */
export function workerDoes(
	capabilities: readonly string[],
	off: readonly JobType[],
	settings?: ProcessSettings
): Record<JobType, boolean> {
	return Object.fromEntries(
		JOB_TYPES.map((t) => [t, capabilities.includes(requiredCapability(t, settings)) && !off.includes(t)])
	) as Record<JobType, boolean>;
}

// GiB (1024³), the unit the worker's own boot log and RAM picks use, so the admin view and the log agree.
const gb = (bytes: number | null | undefined) => (bytes ? Math.round((bytes / 1024 ** 3) * 10) / 10 : null);

/** A row's last hello, or an empty one when it does not parse: one bad row must not take the whole A-07 list down
 *  (#4786), as `model-settings.ts` already guards its own read. */
function savedHelloOf(raw: string): SavedHello {
	try {
		const hello = JSON.parse(raw) as Partial<SavedHello> | null;
		return { capabilities: [], version: '', ...hello, host: { ...hello?.host } };
	} catch {
		return { capabilities: [], version: '', host: {} };
	}
}

/** One A-07 row. `session` is the live registry entry, null when the worker is offline. */
export function workerView(
	row: typeof workers.$inferSelect,
	session: WorkerSession | null,
	busy: boolean,
	settings?: ProcessSettings
): Worker {
	const hello = savedHelloOf(row.lastHello);
	const caps = session?.capabilities ?? hello.capabilities;
	const platform = [hello.host.platform, hello.host.machine].filter(Boolean).join(' ') || 'unknown';
	const gpu = isGpuAccelerator(hello.host.accelerator);
	const fromEnv = session?.profile?.handSet?.includes('device') ? { fromEnv: true as const } : {};
	return {
		id: row.id,
		name: row.name,
		machine: {
			host: platform,
			platform,
			cpus: hello.host.cpuCount ?? null,
			memGb: gb(hello.host.memoryBytes),
			// A worker that says it's in a container but not which engine predates the field, and was Docker's.
			...(hello.host.container === undefined
				? {}
				: { container: hello.host.container && (hello.host.containerEngine ?? 'docker') })
		},
		device: gpu
			? {
					kind: 'gpu',
					...(hello.host.deviceName ? { gpu: hello.host.deviceName } : {}),
					...(hello.host.vramBytes ? { gpuMemGb: gb(hello.host.vramBytes)! } : {}),
					...fromEnv
				}
			: { kind: 'cpu', ...fromEnv },
		status: !session ? 'offline' : busy ? 'working' : 'idle',
		lastSeen: new Date(session?.lastSeen ?? row.lastSeen).toISOString(),
		does: workerDoes(caps, storedSettings(row.settings).off, settings),
		differs: overrideCount(storedSettings(row.settings).overrides),
		version: session?.version ?? hello.version,
		...(session && isOlder(session) ? { outdated: true as const } : {}),
		...(session?.catalogue ? { catalogue: session.catalogue } : {}),
		...(session?.profile ? { profile: session.profile } : {})
	};
}

/** Every saved worker as A-07 reads it: live from the registry when connected, from its last hello when not. */
export function listWorkers(
	saved: SavedWorkers,
	registry: { get(id: string): WorkerSession | null },
	busy: ReadonlySet<string>,
	/** The box's job settings, which name the capability each job needs (as dispatch reads them). */
	settings?: ProcessSettings
): Worker[] {
	return saved.all().map((row) => workerView(row, registry.get(row.id), busy.has(row.id), settings));
}

export class SavedWorkers {
	#db: DB;
	constructor(db: DB) {
		this.#db = db;
	}

	/** A hello: the first one names the worker after its id; later ones refresh what it said and when. A new worker
	 *  past `WORKER_ROWS_MAX` saved ones is not saved (DL-BLD-35): false, and it still works, just unlisted. */
	seen(session: WorkerSession, now: number): boolean {
		const lastHello = JSON.stringify(savedHello(session));
		return this.#db.transaction((tx) => {
			const known = tx.select({ id: workers.id }).from(workers).where(eq(workers.id, session.workerId)).get();
			if (known) {
				// A forgotten worker that says hello again is back, its settings with it (D-46).
				tx.update(workers)
					.set({ lastSeen: now, lastHello, forgottenAt: null })
					.where(eq(workers.id, session.workerId))
					.run();
				return true;
			}
			const n = tx.select({ n: count() }).from(workers).get()?.n ?? 0;
			if (n >= WORKER_ROWS_MAX) return false;
			const name = [...session.workerId].slice(0, WORKER_NAME_MAX).join('');
			tx.insert(workers).values({ id: session.workerId, name, firstSeen: now, lastSeen: now, lastHello }).run();
			return true;
		});
	}

	/** A catalogue: keeps its aligner and speech-to-text ids in `last_hello` (at most 32 each). A worker never
	 *  saved is left unsaved. */
	catalogued(workerId: string, models: SavedModels): void {
		const row = this.get(workerId);
		if (!row) return;
		const hello = savedHelloOf(row.lastHello);
		hello.models = { aligners: models.aligners.slice(0, 32), asr: models.asr.slice(0, 32) };
		this.#db
			.update(workers)
			.set({ lastHello: JSON.stringify(hello) })
			.where(eq(workers.id, workerId))
			.run();
	}

	/** Its socket closed: the time A-07 shows as "last seen". */
	left(workerId: string, now: number): void {
		this.#db.update(workers).set({ lastSeen: now }).where(eq(workers.id, workerId)).run();
	}

	/** Every saved worker but the forgotten ones, which are gone from A-07 at once (D-46). */
	all() {
		return this.#db.select().from(workers).where(isNull(workers.forgottenAt)).all();
	}

	get(workerId: string) {
		return (
			this.#db
				.select()
				.from(workers)
				.where(and(eq(workers.id, workerId), isNull(workers.forgottenAt)))
				.get() ?? null
		);
	}

	rename(workerId: string, name: string): boolean {
		// A forgotten worker (inside its Undo window) is not renamed or reconfigured, as `get` does not see it (#4786).
		const hit = this.#db
			.update(workers)
			.set({ name })
			.where(and(eq(workers.id, workerId), isNull(workers.forgottenAt)));
		return hit.returning({ id: workers.id }).all().length > 0;
	}

	/** Its own settings as stored, or null for a worker never saved. Read the overrides through `normalizeOverrides`
	 *  against the current profile: a profile change can make a stored field match it. */
	settings(workerId: string): StoredWorkerSettings | null {
		const row = this.get(workerId);
		return row ? storedSettings(row.settings) : null;
	}

	/** Replaces its own settings; false for a worker never saved. */
	setSettings(workerId: string, settings: StoredWorkerSettings): boolean {
		const { overrides, off } = settings;
		const stored = JSON.stringify({ ...overrides, ...(off.length ? { off } : {}) });
		const hit = this.#db
			.update(workers)
			.set({ settings: stored })
			.where(and(eq(workers.id, workerId), isNull(workers.forgottenAt)));
		return hit.returning({ id: workers.id }).all().length > 0;
	}

	/** D-46 Forget: hidden now; `purge` deletes the row once the 10 s Undo window is over. */
	forget(workerId: string, now: number): boolean {
		const hit = this.#db
			.update(workers)
			.set({ forgottenAt: now })
			.where(and(eq(workers.id, workerId), isNull(workers.forgottenAt)));
		return hit.returning({ id: workers.id }).all().length > 0;
	}

	/** D-46 Restore: back as it was, settings and all; false once the row is gone. */
	restore(workerId: string): boolean {
		const hit = this.#db
			.update(workers)
			.set({ forgottenAt: null })
			.where(and(eq(workers.id, workerId), isNotNull(workers.forgottenAt)));
		return hit.returning({ id: workers.id }).all().length > 0;
	}

	/** Deletes the workers forgotten at or before `before` (each Forget's timer, and boot for a restart in the window). */
	purge(before: number): number {
		return this.#db
			.delete(workers)
			.where(and(isNotNull(workers.forgottenAt), lte(workers.forgottenAt, before)))
			.returning({ id: workers.id })
			.all().length;
	}

	/** #3668: stamps every connected worker seen at `now`, so a crash (no `left`) leaves it at most a day stale, then
	 *  deletes the others last seen `WORKER_OFFLINE_KEEP_MS` ago. A forgotten row is left to `purge` and its Undo. */
	pruneOffline(now: number, live: (workerId: string) => boolean): number {
		return this.#db.transaction((tx) => {
			const kept = isNull(workers.forgottenAt);
			const ids = tx.select({ id: workers.id }).from(workers).where(kept).all();
			const liveIds = ids.map((w) => w.id).filter(live);
			if (liveIds.length) tx.update(workers).set({ lastSeen: now }).where(inArray(workers.id, liveIds)).run();
			return tx
				.delete(workers)
				.where(and(kept, notInArray(workers.id, liveIds), lte(workers.lastSeen, now - WORKER_OFFLINE_KEEP_MS)))
				.returning({ id: workers.id })
				.all().length;
		});
	}
}

/** How long an offline worker stays on A-07 before the daily prune drops it (#3668). */
export const WORKER_OFFLINE_KEEP_MS = 30 * DAY_MS;

/** For the periodic tick: `pruneOffline` at most once a day, the first a day after `since`, so a worker online across a
 *  core restart has said hello again first (its `last_seen` is its old hello until then). */
export function dailyWorkerPrune(
	saved: Pick<SavedWorkers, 'pruneOffline'>,
	live: (workerId: string) => boolean,
	since: number,
	now: () => number
): () => void {
	let last = since;
	return () => {
		if (now() - last < DAY_MS) return;
		last = now();
		const n = saved.pruneOffline(last, live);
		if (n) console.log(`[core] dropped ${n} saved worker(s) offline for 30 days`);
	};
}
