// The I/O side of the dial-home protocol: WorkerRegistry + dispatch.ts + JobRepository + lease policy.
// Decoupled from Bun.serve via the `toWorker`/`broadcast` sinks, so it unit-tests with no socket.
// See docs/ARCHITECTURE.md §7.

import type {
	WorkerMessage,
	WorkerCommand,
	ServerEvent,
	MediaStatus,
	Media,
	Job,
	JobEvent,
	JobType,
	MediaStoreConfig,
	ProcessSettings,
	EffectiveSettings,
	WorkerConfig,
	WorkerProfile
} from '../../contract';
import { PROTOCOL, capText, isWaiting, workerCatalogue, workerNotes } from '../../contract';
import { DEFAULT_MODEL_PROFILE, normalizeOverrides, processSettingsOf } from '../../contract';
import { releaseVersion } from '../release-version';
import { publishStemFormat, toRelativeKey, stemOutputTag, stemTagOf, lyricsTagOf } from '../media/paths';
import { queueSidecarTask } from '../media/sidecar';
import {
	applyMadeKeys,
	isShiftTagOf,
	liveMadeKeyRefsOf,
	liveMadeKeys,
	parseMadeKeys,
	refsOfKey
} from '../media/made-keys';
import { PRESENT_BOUND_MS } from '../media/present';
import { ASR_COMPUTE_TYPES, LYRICS_NOTES, PROFILE_SETTINGS, isTerminalJob, WORKER_STAGES } from '../../contract';
import { OUTSTANDING_CHAIN, type JobRepository, type TakenBy } from './repository';
import { readinessOf } from '../media/readiness';
import type { AttemptFacts, AttemptLedger } from './attempts-repository';
import { WorkerRegistry, isOlder, laneOf, leases, workerLanes, type WorkerSession } from './registry';
import { WORKER_ROWS_MAX } from './saved-workers';
import type { SavedWorkers } from './saved-workers-repository';
import {
	planAssignments,
	routeFactsFor,
	type RouteFacts,
	assignParams,
	assignSourceUri,
	dispatchSettings,
	followUps,
	requiredCapability,
	separatorFor,
	publishesInstrumental,
	reSeparates,
	waitsForTurn,
	inTurn,
	inheritsProcess,
	hasCapableWorker,
	settingsFor,
	settingsOn,
	type CapabilityFor
} from './dispatch';
import {
	markMediaReady,
	setMediaLyrics,
	remakeMediaLyrics,
	setMediaOriginal,
	setMediaVocals,
	setMediaGuideMix,
	setMediaSongProfile,
	applyAnnotation,
	settleLyricsGate,
	reportTerminalFailure,
	markLyricsQueued,
	NO_QUEUE_PRIORITY,
	type TerminalFailureDeps
} from './process';
import { cleanJobWork } from '../media/migrate-layout';
import { keysAsked, keysWanted, songsWithKeys, type StageKey } from './shift';
import {
	ackDeadline,
	progressDeadline,
	attemptsExhausted,
	lostLease,
	DEFAULT_LEASE_CONFIG,
	type LeaseConfig
} from './leases';
import { LOUDNESS_PROBE_TIMEOUT_MS } from '../media/loudness';
import { completedStatusFor, mediaStatusFor, shouldBroadcastProcess } from './media-status';
import {
	ETA_SAMPLE,
	ETA_WINDOW,
	etaSec,
	laterSteps,
	makeRate,
	overrunAfterSec,
	promiseOf,
	readyInSec,
	sameEngine,
	workPerAudioSec,
	type BoxSong,
	type FinishedRun,
	type ReadyPromise
} from './eta';
import { waitPhrase } from '../../phrasing/process-phrasing';
import { WorkerTests } from './worker-test';
import { guarded } from '../guarded';

/** What a worker is told when core takes its job (#3845): a cancel is `job:cancel`, anything else `job:revoked`,
 *  with the reasons the reaper always sent. */
export function revokeFrame(held: Job, event: JobEvent): WorkerCommand {
	if (event === 'CANCEL') return { type: 'job:cancel', jobId: held.id, reason: 'cancelled' };
	const expired = held.status === 'assigned' ? 'ack-timeout' : 'progress-lease-expired';
	const reason = event === 'RECOVER' ? 'core restarted' : event === 'LEASE_EXPIRED' ? expired : 'failed';
	return { type: 'job:revoked', jobId: held.id, reason };
}

/** The stem files a song names now, the keys made from them included (#4514). */
function stemRefsOf(m: Media | undefined): string[] {
	return [m?.instrumentalRef, m?.vocalsRef, m?.guideMixRef, ...liveMadeKeyRefsOf(m)].filter((r): r is string => !!r);
}

/** The stem files a completion says it wrote, as store refs: a separation's, or a `shift`'s keys. */
function reportedStemRefs(msg: Extract<WorkerMessage, { type: 'job:complete' }>): string[] {
	const s = msg.artifacts?.stems;
	const made = msg.artifacts?.keys?.made;
	const keys = Array.isArray(made) ? made.flatMap((k) => [k?.instrumental, k?.guideMix]) : [];
	return [s?.instrumental, s?.vocals, s?.guideMix, ...keys]
		.map((u) => (typeof u === 'string' ? toRelativeKey(u) : undefined))
		.filter((r): r is string => !!r);
}

const STEMS_DIR = 'derived/stems/';
const LYRICS_DIR = 'derived/lyrics/';

/** The reported refs that are job `jobId`'s own output: in `derived/stems/`, named `<mediaId>-<its tag>-…`. The only
 *  worker-named files core deletes, so a worker cannot point it at another song's files. */
function ownStemOutput(
	refs: string[],
	jobId: string,
	mediaId?: string,
	[dir, tagOf] = [STEMS_DIR, stemTagOf]
): { mediaId: string; ref: string }[] {
	const tag = stemOutputTag(jobId);
	return refs.flatMap((ref) => {
		const name = ref.startsWith(dir) ? ref.slice(dir.length) : '';
		const owner = name.slice(0, Math.max(0, name.indexOf(`-${tag}`)));
		// A `shift` job's files carry its tag and the key (`isShiftTagOf`, #4514).
		const its = owner ? tagOf(owner, name) : null;
		if (!owner || (mediaId && owner !== mediaId) || !its || (its !== tag && !isShiftTagOf(tag, its))) return [];
		return [{ mediaId: owner, ref }];
	});
}

/** A completion's lyrics documents, as store refs. */
function reportedLyricsRefs(msg: Extract<WorkerMessage, { type: 'job:complete' }>): string[] {
	const l = msg.artifacts?.lyrics;
	return [l?.uri, ...(l?.candidates ?? []).map((c) => c.ref)]
		.map((u) => toRelativeKey(u))
		.filter((r): r is string => !!r);
}

/** Why a job ends when every worker that could run it refused it as an unknown action. */
const UPDATE_WORKER = 'update the worker to the same version as core';
const unknownToFleet = (jobType: string) => `this worker does not know '${jobType}' jobs yet — ${UPDATE_WORKER}`;

/** A bound on the lease-less log's memory; past it the log starts over. */
const LEASELESS_LOGGED_MAX = 256;

/** The wire revision a hello names: 0 for a worker that predates the field, or sends no whole number. */
const helloProtocol = (p: unknown): number => (typeof p === 'number' && Number.isInteger(p) && p >= 0 ? p : 0);

export type ToWorker = (workerId: string, cmd: WorkerCommand) => void;

/** How long `configure` waits for a settings change, and for a model load, which may first download it. */
export const CONFIG_TIMEOUT_MS = 15_000;
export const MODEL_LOAD_TIMEOUT_MS = 120_000;

/** A worker's answer to `configure`: applied, or the line saying why not (`worker:config-ack`, D-15 B7). */
export interface ConfigAnswer {
	ok: boolean;
	error?: string;
	/** Not asked: the worker wasn't connected (A-08's "{worker} went offline", #4868). */
	offline?: true;
	restarting?: boolean;
}
export type Broadcast = (event: ServerEvent) => void;

/** Ceiling on continuous unservability before terminal `failed`; without it the job parks `queued`
 *  forever. Two minutes rides out a worker restart or a fleet coming up, without hanging a job that is
 *  genuinely unservable. `ENCORE_UNSERVABLE_TTL_MS` shortens it for a probe that films what follows it (the
 *  ui:review row of a Try again after the TTL), which would otherwise wait two minutes per run. */
const UNSERVABLE_TTL_MS = positiveMs(process.env.ENCORE_UNSERVABLE_TTL_MS) ?? 120_000;

/** A retryable failure, or a lost lease, waits this long per attempt spent before it is offered again (#4684,
 *  #4786): offered at once, a download that hit a network blip, or a job that crashes its worker, spent all three
 *  attempts within seconds. Capped at RETRY_BACKOFF_MAX_MS. The reaper's 3 s tick dispatches it.
 *  shortcut: a fixed linear step, unmeasured; tune it when the ledger shows which failures a wait cures. */
export const RETRY_BACKOFF_MS = 5_000;
export const RETRY_BACKOFF_MAX_MS = 30_000;
const retryDelayMs = (attempts: number) => Math.min(RETRY_BACKOFF_MS * attempts, RETRY_BACKOFF_MAX_MS);

/** A positive whole number of milliseconds, or undefined: a 0 or negative TTL would fail every job on first sight. */
export function positiveMs(raw: string | undefined): number | undefined {
	const n = Math.floor(Number(raw));
	return Number.isFinite(n) && n > 0 ? n : undefined;
}

/** How long the fleet may lack a maker before the room is told it cannot make karaoke, counted from the loss or from
 *  boot. A worker redials 0.5, 1, 2 s apart, then every 3 s, ±50 % jitter (`transport/client.py` BACKOFF_SEC), so it
 *  is back within 4.5 s of core listening, inside this grace for a blip and for a core restart. */
export const MAKER_GRACE_MS = 10_000;

/** #5645: how long a song's wanted keys hold still before a `shift` is filed. Checked on the 3 s tick. */
export const KEY_SETTLE_MS = 2_000;

/** The steps EVERY song needs before it can be sung (both gates in `contract/queue/gates.ts`). Not `fetch`: a library
 *  upload needs none, so a fleet without a fetcher still makes those; a search result it cannot fetch is told per turn,
 *  by `unservable`, as before. */
const MAKES_KARAOKE: readonly JobType[] = ['stems', 'align'];

/** The room verdicts `queue:sync` carries, each a boolean with its own grace clock. `canShift`: something connected
 *  makes keys ahead (#5645), so a TV that can't change the key live still plays the singer's key. */
type MakerVerdict = 'canMake' | 'canFetch' | 'canShift';

/** How the TTL's failure names its cause in `jobs.error`, read back by /api/library so a client that loads after
 *  the failure still says "no maker" rather than "that song didn't work". */
export const UNSERVABLE_ERROR_PREFIX = 'no connected worker advertised capability';

/**
 * THE ONE ANSWER to "which waiting songs died for want of a maker that is still missing?", shared by /api/library (a
 * client that loads now) and the hub's re-tell (clients already listening), so the two cannot drift.
 *
 * A song counts when it waits in a QUEUED turn, nothing of it is made yet, and its last chain job died at the TTL. It
 * stays "no maker" while ANY step from the one that died to the end of the chain has no connected worker: a worker
 * that only fetches does not make the song singable, so it must not clear the verdict.
 */
export function noMakerMedia(
	entries: readonly { status: string; mediaId: string }[],
	deps: { mediaById: Map<string, Media>; jobs: Pick<JobRepository, 'lastChainJob'>; settings?: ProcessSettings },
	offered: ReadonlySet<string>
): string[] {
	return [...new Set(entries.filter(isWaiting).map((e) => e.mediaId))].filter((id) => {
		const m = deps.mediaById.get(id);
		if (!m || readinessOf(m) !== 'unacquired') return false;
		const last = deps.jobs.lastChainJob(id);
		if (last?.status !== 'failed' || !last.error?.startsWith(UNSERVABLE_ERROR_PREFIX)) return false;
		return OUTSTANDING_CHAIN.slice(OUTSTANDING_CHAIN.indexOf(last.jobType)).some(
			(step) => !offered.has(requiredCapability(step, deps.settings))
		);
	});
}

export interface WorkerHubDeps {
	jobs: JobRepository;
	/** Per-attempt history. Optional so the hub still unit-tests bare; app.ts wires it. */
	attempts?: AttemptLedger;
	registry: WorkerRegistry;
	/** Saved workers (D-15 B1), written on every hello. Optional so the hub still unit-tests bare. */
	savedWorkers?: Pick<SavedWorkers, 'seen' | 'catalogued' | 'settings'>;
	mediaById: Map<string, Media>;
	/** Deletes the guide-mix FILE when a completion carries no mix. Without it the stale-but-valid mix
	 *  survives and the next boot's backfill re-adopts it, pinning the room to superseded stems. */
	discardGuideMix?: (mediaId: string) => void | Promise<void>;
	/** `'silent'` REFUSES the completion; `'unknown'` still PUBLISHES — an unmeasurable file (no ffmpeg
	 *  on the host) is not silence, and refusing on it would be a self-inflicted outage. `'missing'`: core cannot find
	 *  the instrumental or one of `others` (the completion's other stems), so the song would 404 on the TV. */
	verifyInstrumental?: (ref: string, others?: string[]) => Promise<'audible' | 'silent' | 'unknown' | 'missing'>;
	toWorker: ToWorker; // send a WorkerCommand to ONE worker session
	broadcast: Broadcast; // media:status to the whole room
	/** Fired AFTER a media flips ready, so a held song plays at its fair slot if the room idled. */
	onMediaReady?: (mediaId: string) => void;
	/** Optional so the hub unit-tests with no DB; app.ts wires it to MediaRepository.upsert. */
	persistMedia?: (mediaId: string) => void;
	/** EFFECTIVE, not just global: the room's downward-only quality ceiling must reach both the engine a
	 *  stems job is dispatched with AND the capability it is routed by. */
	getSettings?: () => EffectiveSettings;
	now: () => number;
	config?: LeaseConfig;
	mediaStore?: MediaStoreConfig;
	/** The room's queue, read when what the fleet offers changes: whose "no maker" that change just flipped. REQUIRED,
	 *  so a construction that forgets it fails typecheck: nothing else would notice, the re-tell would just go quiet. */
	queueEntries: () => readonly { id?: string; status: string; mediaId: string; keyShift?: number }[];
	/** The playing entry, so a re-separation waits until the song's turn is over (`waitsForTurn`). */
	currentEntryId?: () => string | null;
	/** #5645: the song on stage and the key it is set to, while the room's TV can't shift live; null otherwise. Its key is
	 *  made first, as the room is waiting to hear it. */
	stageKey?: () => StageKey | null;
	/** #5645: a `shift` result was kept for this song, so the stage may swap to it (`landMadeKey`). */
	onKeysMade?: (mediaId: string) => void;
	/** Deletes stem files a re-separation replaced, or wrote and lost, once no screen needs them (`settle`). Optional
	 *  so the hub unit-tests bare. */
	deleteRefs?: (refs: string[]) => void | Promise<void>;
	/** Writes a test's sample into the store (D-15 B8). Optional so the hub unit-tests bare. */
	writeRef?: (ref: string, bytes: Uint8Array) => void | Promise<void>;
	/** Fired when `canMake()` or `canFetch()` flips, so app.ts can re-send the room its `queue:sync`. */
	onMakerChange?: () => void;
	/** Runs `fn` once the running room command commits, never if it throws, and at once outside one
	 *  (`state.afterCommit`). Optional so the hub unit-tests bare. */
	afterCommit?: (fn: () => void) => void;
	/** The live settings the admin set for this worker (D-15 B7), sent after its hello, since a worker forgets them on
	 *  a restart. Null when there are none. Optional so the hub unit-tests bare. */
	configFor?: (workerId: string) => WorkerConfig | null;
}

/** Validates an inbound frame BEFORE anything reads a field off it. This family carries DISPATCH
 *  AUTHORITY and any token holder can send it, so a malformed
 *  frame must never throw out of the socket handler. Returns an error string, or null when shape-safe. */
/** A trail EXPLAINS an outcome, so the most recent decisions are the ones worth keeping. Bounded because a
 *  pathological worker could otherwise stream `job:state` until the process runs out of memory. */
const TRAIL_CAP = 200;

/**
 * Prefix of the per-model capability token a worker advertises for each separator it can run.
 *
 * Mirrored in the worker's `adapters/zoo.MODEL_CAPABILITY_PREFIX`. Routing a job to a box that has a
 * particular checkpoint needs no new machinery because of this: `planAssignments` already matches one
 * capability string against a worker's list.
 */
export const MODEL_CAPABILITY_PREFIX = 'stems:model:';

/** A device or backend NAME as a worker reports it (`cpu`, `cuda:1`, `torch`, `mlx`): short, and nothing a
 *  path or a hostname could hide in, since it is stored and shown on /metrics verbatim. */
const PROFILE_NAME = /^[a-z0-9][a-z0-9_:.-]{0,31}$/i;
/** A resolved fact (`htdemucs`, `bs-roformer-1297`, `large-v3`): stored verbatim, so bounded. */
const FACT_MAX = 128;

const isProfileName = (v: unknown): v is string => typeof v === 'string' && PROFILE_NAME.test(v);
const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 4096;

/** The well-shaped part of a hello's profile. A bad field is DROPPED rather than refusing the frame: the
 *  profile is a diagnostic, and a diagnostic must never fail a handshake. */
export function workerProfile(
	msg: Partial<
		Record<
			| 'backend'
			| 'device'
			| 'threads'
			| 'vadThreads'
			| 'emissionThreads'
			| 'demucsJobs'
			| 'concurrency'
			| 'asrCompute'
			| 'asrThreads'
			| 'asrBatch'
			| 'warmup'
			| 'warmSeparator'
			| 'handSet',
			unknown
		>
	>
): WorkerProfile {
	const out: WorkerProfile = {};
	if (isProfileName(msg.backend)) out.backend = msg.backend;
	if (isProfileName(msg.device)) out.device = msg.device;
	if (isCount(msg.threads)) out.threads = msg.threads;
	if (isCount(msg.vadThreads)) out.vadThreads = msg.vadThreads;
	if (isCount(msg.emissionThreads)) out.emissionThreads = msg.emissionThreads;
	if (isCount(msg.demucsJobs)) out.demucsJobs = msg.demucsJobs;
	if (isCount(msg.concurrency)) out.concurrency = msg.concurrency;
	if ((ASR_COMPUTE_TYPES as readonly unknown[]).includes(msg.asrCompute)) out.asrCompute = msg.asrCompute as string;
	if (isCount(msg.asrThreads)) out.asrThreads = msg.asrThreads;
	if (isCount(msg.asrBatch)) out.asrBatch = msg.asrBatch;
	if (typeof msg.warmup === 'boolean') out.warmup = msg.warmup;
	if (typeof msg.warmSeparator === 'boolean') out.warmSeparator = msg.warmSeparator;
	// Known names only, once each and in one order, so the stored list is short and can be shown as is.
	const handSet = msg.handSet;
	if (Array.isArray(handSet) && handSet.length <= 32)
		out.handSet = PROFILE_SETTINGS.filter((name) => handSet.includes(name));
	return out;
}

/** The string facts of a completion that are actually strings. Anything else (a null, an object, a number)
 *  is dropped, so it can neither blank what dispatch already recorded nor land in a text column unchecked.
 *  The facts that overwrite what hello stamped are taken only from a job kind that runs them (#1113):
 *  `backend` and `device` from align or stems, whose model may run off the process's device (a Mac's `mps`
 *  worker transcribes on `cpu`; a separator that will not load falls back to CPU), never from a fetch, which
 *  runs none; both held to hello's `PROFILE_NAME`. `threads` and `demucsJobs` from a stems job only: its
 *  separator's share. `vadThreads` from an align job only: the count its voice detection ran at. */
export function resolvedFacts(facts: unknown, jobType: JobType): AttemptFacts {
	// An align job's English bundle is what the worker SAYS it ran (D-15 B5): one that names none ran the device
	// default, so the bundle asked for at assignment is cleared rather than kept as though it had run.
	const aligning = jobType === 'align' || jobType === 'align-remake';
	if (!facts || typeof facts !== 'object' || Array.isArray(facts)) return aligning ? { aligner: null } : {};
	const f = facts as Record<string, unknown>;
	const out: AttemptFacts = {};
	for (const k of ['engine', 'model', 'asrModel', 'syncMode'] as const) {
		const v = f[k];
		if (typeof v === 'string' && v.length > 0 && v.length <= FACT_MAX) out[k] = v;
	}
	if (aligning)
		out.aligner =
			typeof f.aligner === 'string' && f.aligner.length > 0 && f.aligner.length <= FACT_MAX ? f.aligner : null;
	if (jobType !== 'fetch') {
		for (const k of ['backend', 'device'] as const) {
			const v = f[k];
			if (isProfileName(v)) out[k] = v;
		}
	}
	// What this job's separator got once the cores were split between the jobs running, which a lone song
	// and two at once differ on; it overwrites the boot profile dispatch stamped. Held to hello's bounds.
	if (publishesInstrumental(jobType)) {
		for (const k of ['threads', 'demucsJobs'] as const) {
			const v = f[k];
			if (isCount(v)) out[k] = v;
		}
	}
	// The voice detection's threads an align job ran at: the boot measurement's pick once it has run (#1417).
	if ((jobType === 'align' || jobType === 'align-remake') && isCount(f.vadThreads)) out.vadThreads = f.vadThreads;
	// A known reason only: it reaches the song page, so free text from a worker never does.
	if ((LYRICS_NOTES as readonly unknown[]).includes(f.lyricsNote)) out.lyricsNote = f.lyricsNote as string;
	return out;
}

/** Stages read from one completion; the worker sends about a dozen. */
const STAGES_MAX = 32;
/** A stage's longest believable run: a day, longer than any job's ceiling. */
const STAGE_MS_MAX = 86_400_000;

/** `job:complete`'s `stages` as the attempt row may store them, or undefined for none. A worker's list is held to
 *  `STAGES_MAX` entries, each `ms` a finite count from 0 to `STAGE_MS_MAX` (anything else is dropped), and the
 *  known names only (`WORKER_STAGES`, each with a speed-page label): an unknown name, a newer worker's step, is
 *  summed into one `other` row, so it neither reaches the page as raw text nor grows the list. An older worker
 *  sends none. */
export function attemptStagesJson(stages: unknown): string | undefined {
	if (!Array.isArray(stages)) return undefined;
	const spent = new Map<string, number>();
	for (const s of stages.slice(0, STAGES_MAX)) {
		if (!s || typeof s !== 'object') continue;
		const { stage, ms } = s as { stage?: unknown; ms?: unknown };
		if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0 || ms > STAGE_MS_MAX) continue;
		const name = (WORKER_STAGES as readonly unknown[]).includes(stage) ? (stage as string) : 'other';
		spent.set(name, (spent.get(name) ?? 0) + Math.round(ms));
	}
	return spent.size ? JSON.stringify([...spent].map(([stage, ms]) => ({ stage, ms }))) : undefined;
}

/** DL-BLD-35: the longest worker id core accepts, and the largest `worker:hello` frame. */
export const WORKER_ID_MAX = 64;
export const HELLO_MAX_BYTES = 16 * 1024;
/** #4664: a `job:failed` error and a `job:reject` reason (one line each from a real worker) are cut to these, not
 *  refused: a dropped `job:failed` would leave its job waiting out the lease. A stage is a name, so a longer one is
 *  refused. */
export const WORKER_ERROR_MAX = 2000;
export const WORKER_REASON_MAX = 500;
const STAGE_MAX = 64;

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const optRef = (v: unknown) => v == null || typeof v === 'string';

/** #3804: the refs a completion applies must be strings, checked before the job is readied, so a bad frame is
 *  refused rather than half-applied. */
function artifactsOk(a: unknown): boolean {
	if (a == null) return true;
	if (!isObj(a)) return false;
	const { stems, lyrics, keys } = a;
	if (stems != null && !(isObj(stems) && [stems.instrumental, stems.vocals, stems.guideMix].every(optRef)))
		return false;
	// A `shift`'s keys: each entry is read again by `parseMadeKeys`, which drops any that names another song's files.
	if (keys != null && !(isObj(keys) && typeof keys.from === 'string' && Array.isArray(keys.made))) return false;
	if (keys != null && !(keys.made as unknown[]).every((k) => isObj(k) && optRef(k.instrumental) && optRef(k.guideMix)))
		return false;
	if (lyrics == null) return true;
	if (!isObj(lyrics) || !optRef(lyrics.uri)) return false;
	const c = lyrics.candidates;
	return c == null || (Array.isArray(c) && c.every((x) => isObj(x) && typeof x.ref === 'string'));
}

/** Why a worker frame is refused, or null. A frame it passes has its free-text fields cut to their bounds. */
export function validateWorkerMessage(msg: unknown): string | null {
	if (!msg || typeof msg !== 'object' || Array.isArray(msg)) return 'malformed worker frame';
	const m = msg as Record<string, unknown>;
	if (typeof m.type !== 'string') return 'missing worker frame type';
	if (typeof m.workerId !== 'string' || m.workerId.length === 0) return 'missing workerId';
	if (m.workerId.length > WORKER_ID_MAX) return `workerId over ${WORKER_ID_MAX} chars`;
	// Every log line that names a worker prints its id, so a newline in one could forge a line.
	// eslint-disable-next-line no-control-regex
	if (/[\x00-\x1f\x7f]/.test(m.workerId)) return 'control character in workerId';
	if (m.lease !== undefined && typeof m.lease !== 'string') return 'malformed lease';
	switch (m.type) {
		case 'worker:hello':
			if (!Array.isArray(m.capabilities) || !m.capabilities.every((c) => typeof c === 'string'))
				return 'malformed capabilities';
			if (typeof m.concurrency !== 'number' || !Number.isFinite(m.concurrency)) return 'malformed concurrency';
			if (typeof m.version !== 'string') return 'malformed version';
			return null;
		case 'worker:warnings':
			return Array.isArray(m.warnings) ? null : 'malformed warnings';
		case 'worker:config-ack':
			return typeof m.configId === 'string' && typeof m.ok === 'boolean' ? null : 'malformed config-ack';
		case 'worker:catalogue':
			if (!Array.isArray(m.capabilities) || !m.capabilities.every((c) => typeof c === 'string'))
				return 'malformed capabilities';
			// Each offer must carry a usable token, because that token is what a job will name and what lands
			// in `job_attempts.model`. Everything else is display and may be absent.
			if (
				!Array.isArray(m.separators) ||
				!m.separators.every(
					(o) =>
						!!o &&
						typeof o === 'object' &&
						typeof (o as Record<string, unknown>).token === 'string' &&
						((o as Record<string, unknown>).token as string).length > 0
				)
			)
				return 'malformed separators';
			return null;
		case 'worker:heartbeat':
			if (typeof m.slotsFree !== 'number' || !Number.isFinite(m.slotsFree)) return 'malformed slotsFree';
			if (!Array.isArray(m.runningJobIds) || !m.runningJobIds.every((j) => typeof j === 'string'))
				return 'malformed runningJobIds';
			return null;
		case 'job:accept':
			if (typeof m.jobId !== 'string' || m.jobId.length === 0) return 'missing jobId';
			return null;
		case 'job:reject':
			if (typeof m.jobId !== 'string' || m.jobId.length === 0) return 'missing jobId';
			if (typeof m.reason !== 'string') return 'malformed reason';
			m.reason = capText(m.reason, WORKER_REASON_MAX);
			return null;
		case 'job:progress':
			if (typeof m.jobId !== 'string' || m.jobId.length === 0) return 'missing jobId';
			if (typeof m.stage !== 'string' || m.stage.length > STAGE_MAX) return 'malformed stage';
			if (typeof m.pct !== 'number' || !Number.isFinite(m.pct)) return 'malformed pct';
			return null;
		case 'job:complete':
			if (typeof m.jobId !== 'string' || m.jobId.length === 0) return 'missing jobId';
			if (typeof m.mediaUri !== 'string') return 'malformed mediaUri';
			if (!artifactsOk(m.artifacts)) return 'malformed artifacts';
			return null;
		case 'job:failed':
			if (typeof m.jobId !== 'string' || m.jobId.length === 0) return 'missing jobId';
			if (typeof m.error !== 'string') return 'malformed error';
			if (typeof m.retryable !== 'boolean') return 'malformed retryable';
			m.error = capText(m.error, WORKER_ERROR_MAX);
			return null;
		case 'job:state':
			if (typeof m.jobId !== 'string' || m.jobId.length === 0) return 'missing jobId';
			if (typeof m.state !== 'string' || m.state.length === 0) return 'malformed state';
			if (typeof m.attempt !== 'number' || !Number.isFinite(m.attempt)) return 'malformed attempt';
			return null;
		case 'job:claim':
			if (!Array.isArray(m.jobIds) || !m.jobIds.every((j) => typeof j === 'string')) return 'malformed jobIds';
			if (
				m.leases !== undefined &&
				(!m.leases ||
					typeof m.leases !== 'object' ||
					Array.isArray(m.leases) ||
					!Object.values(m.leases).every((l) => typeof l === 'string'))
			)
				return 'malformed leases';
			return null;
		default:
			return 'unknown worker frame type';
	}
}

export class WorkerHub {
	#d: WorkerHubDeps;
	#config: LeaseConfig;
	/** First-unservable stamps, so the loop neither reprints its warning every pass nor loses the clock
	 *  UNSERVABLE_TTL_MS measures. Pruned on every terminal path or an id for a job that died while
	 *  queued leaks. */
	#unservableSince = new Map<string, number>();
	/** When a job requeued after a retryable failure or a lost lease may be offered again (`backOff`). In memory: a restart's
	 *  boot recovery requeues everything anyway. */
	#retryAt = new Map<string, number>();
	/** `makeSecPerAudioSec` per source, at most a minute old: a search runs on every debounced keystroke. */
	#makeRates = new Map<string, { at: number; rate: number }>();
	/** Per-job decision trails from `job:state`, bounded. Flushed to the attempt ledger on completion. */
	#trails = new Map<string, Array<Record<string, unknown>>>();
	/** What the room was last told by `canMake()` and `canFetch()`. TRUE at boot, inside the grace: after a core restart
	 *  the worker redials within seconds, and starting false flashed "can't make" on the TV until its hello landed. A
	 *  box with no worker says so once the grace runs out. */
	#verdict: Record<MakerVerdict, boolean> = { canMake: true, canFetch: true, canShift: true };
	/** Armed while the fleet lacks one and the room still reads it true (MAKER_GRACE_MS). */
	#grace: Record<MakerVerdict, ReturnType<typeof setTimeout> | null> = {
		canMake: null,
		canFetch: null,
		canShift: null
	};
	/** #5645: per song, the keys its waiting turns want and since when, so a run of ± taps makes one job. */
	#keysSince = new Map<string, { keys: string; at: number }>();
	/** Stem files a re-separation replaced or lost, by song, deleted once the song is out of its turn (`settle`). */
	#stale = new Map<string, Set<string>>();
	/** Re-separations that finished while their song was playing: the TV reloads a changed src from 0, so the new
	 *  stems go in when the turn ends. Mirrored in `held_completions` (`jobs.hold`), so a restart keeps it (#1317). */
	#held: { job: Job; msg: Extract<WorkerMessage, { type: 'job:complete' }> }[] = [];
	/** The keys a `shift` was sent, by song and the instrumental it was made from (#4514): a key is asked for once
	 *  per stems, so one a worker failed or left out is shifted live rather than asked for on every tick. */
	#keysTried = new Map<string, Set<number>>();
	/** The pair each stems job's last assignment was sent (#4060), so its completion is ranked by what ran even when
	 *  its worker has gone or an override or the profile changed meanwhile. A requeue's next assignment replaces it. */
	#sentPair = new Map<string, Pick<ProcessSettings, 'defaultEngine' | 'defaultModel'>>();
	/** Workers that refused a job as an action they do not know, so it is offered to another. */
	#unknownTo = new Map<string, Set<string>>();
	/** The version each refuser said hello with when it refused: a hello with another one forgets its refusals. */
	#refusedAs = new Map<string, string>();
	/** Completions whose instrumental is being probed: the worker has already let them go, so a heartbeat without
	 *  them is not a lost job. */
	#verifying = new Set<string>();
	/** Workers already logged as speaking an older protocol, so a reconnecting one is not logged again. */
	#warnedOlder = new Set<string>();
	/** `worker job` pairs already logged for a lease-less frame: a refused run keeps ticking progress. */
	#leaseless = new Set<string>();
	/** "Test this worker" (D-15 B8): its frames are taken before any handler here, so a test never touches a job row. */
	readonly tests: WorkerTests;
	constructor(deps: WorkerHubDeps) {
		this.#d = deps;
		this.#config = deps.config ?? DEFAULT_LEASE_CONFIG;
		this.tests = new WorkerTests({
			toWorker: (workerId, cmd) => deps.toWorker(workerId, cmd),
			capabilities: (workerId) => deps.registry.get(workerId)?.capabilities ?? null,
			off: (workerId) => deps.savedWorkers?.settings(workerId)?.off ?? [],
			settings: () => this.#processSettings(),
			busy: (workerId) => deps.jobs.listByStatus('assigned', 'running').some((j) => j.workerId === workerId),
			// What this worker's jobs are sent, so a Mac's test runs melband as its songs do (#4060).
			params: (jobType, media, jobId, workerId) =>
				assignParams(jobType, media, this.#settingsOn(this.#processSettings(), { jobType }, workerId), jobId),
			writeRef: async (ref, bytes) => deps.writeRef?.(ref, bytes),
			deleteRefs: async (refs) => deps.deleteRefs?.(refs),
			now: () => deps.now()
		});
		// Slot release is EVENT-keyed and covers REJECT/COMPLETE only; FAIL releases explicitly at its
		// own call site (#onFailed). See docs/SERVER.md#idempotency-and-the-process-cap.
		this.#d.jobs.setSlotReleaseHook((workerId, jobType) => this.#d.registry.releaseSlot(workerId, laneOf(jobType)));
		// The PUSH half of the ownership guard, for every path that takes a job from its worker (#3845): the worker may
		// be 40 minutes into a separation and must stop it and not publish.
		this.#d.jobs.setRevokeHook((held, event) => this.#d.toWorker(held.workerId!, revokeFrame(held, event)));
		// Boot counts as a loss: nothing is connected yet. Armed directly, not via #reviewVerdicts, because app.ts's
		// settings sink is not wired until the hub is constructed.
		this.#armGrace('canMake');
		this.#armGrace('canFetch');
		this.#armGrace('canShift');
	}

	/** The model profile's job settings, with its downward-only quality ceiling resolved INTO
	 *  `defaultEngine`/`defaultModel`, because dispatch.ts reads those fields for both the dispatched params and the
	 *  routing capability — a demucs-capped process must not be sent to a roformer worker. */
	#processSettings(): ProcessSettings | undefined {
		const effective = this.#d.getSettings?.();
		return effective ? dispatchSettings(effective) : undefined;
	}

	/** `job`'s settings on the worker that runs it (`settingsOn`): a Mac's first separation may run melband (#4060). */
	#settingsOn(
		settings: ProcessSettings | undefined,
		job: Pick<Job, 'jobType' | 'pinEngine' | 'pinModel'>,
		workerId: string | null | undefined
	) {
		const w = (workerId && this.#d.registry.get(workerId)) || undefined;
		const profile = this.#d.getSettings?.()?.profile ?? DEFAULT_MODEL_PROFILE;
		const stored = workerId ? this.#d.savedWorkers?.settings(workerId)?.overrides : undefined;
		const own = stored ? normalizeOverrides(stored, profile).stems : undefined;
		return settingsOn(
			settings,
			job,
			w && {
				capabilities: w.capabilities,
				overridden: !!own && ('model' in own || 'engine' in own),
				maxQualityRank: profile.maxQualityRank
			}
		);
	}

	/** The stems pair `jobId`'s live assignment was sent, if it is still assigned or running (#4060). */
	sentPair(jobId: string): Pick<ProcessSettings, 'defaultEngine' | 'defaultModel'> | undefined {
		return this.#sentPair.get(jobId);
	}

	/** What `job` ran with: the stems pair its last assignment was sent (`#sentPair`), or, with none kept (a restart),
	 *  the pair its worker would get now. */
	#ranWith(job: Job): ProcessSettings | undefined {
		const settings = this.#processSettings();
		const sent = this.#sentPair.get(job.id);
		if (!sent) return this.#settingsOn(settings, job, job.workerId);
		return { ...(settingsFor(settings, job) ?? processSettingsOf(DEFAULT_MODEL_PROFILE)), ...sent };
	}

	/** THE FOURTH TERMINAL PATH IS NOT THE HUB'S: the reaper fails a job whose lease expired for the last
	 *  time, and `JobReaper.onFailed` hands it to the same `reportTerminalFailure` epilogue. That bag was
	 *  assembled INLINE in app.ts and silently omitted `persist`, so a reaper-killed process settled its
	 *  stem gate in memory only and the next boot read 'queued' back out of the row — the exact defect
	 *  `#failureSinks`'s own note exists to prevent, reintroduced by re-assembling it at a second site.
	 *  Exposed rather than copied, so there is one bag and not two. */
	terminalFailureSinks(): TerminalFailureDeps {
		return this.#failureSinks();
	}

	/** The sink bag every terminal path here hands `reportTerminalFailure` — named ONCE so a worker
	 *  failure, a refused silent instrumental and the unservable TTL cannot settle through different
	 *  sinks (in particular so none of the three loses the durable `persist` half). */
	#failureSinks(): TerminalFailureDeps {
		return {
			broadcast: (e) => this.#d.broadcast(e),
			mediaById: this.#d.mediaById,
			persist: (mediaId) => this.#d.persistMedia?.(mediaId),
			keysEnded: (mediaId) => this.#d.onMediaReady?.(mediaId)
		};
	}

	/** Effects go through the injected sinks. */
	handle(msg: WorkerMessage): void {
		if (this.tests.handle(msg)) return;
		switch (msg.type) {
			case 'worker:hello':
				return this.#onHello(msg);
			case 'worker:catalogue':
				return this.#onCatalogue(msg);
			case 'worker:warnings':
				return void this.#d.registry.warnings(msg.workerId, workerNotes(msg.warnings), this.#d.now());
			case 'worker:config-ack':
				return this.#onConfigAck(msg);
			case 'worker:heartbeat':
				return this.#onHeartbeat(msg);
			case 'job:accept':
				return this.#onAccept(msg);
			case 'job:reject':
				return this.#onReject(msg);
			case 'job:progress':
				return this.#onProgress(msg);
			case 'job:complete':
				return this.#onComplete(msg);
			case 'job:failed':
				return this.#onFailed(msg);
			case 'job:state':
				return this.#onState(msg);
			case 'job:claim':
				return this.#onClaim(msg);
		}
	}

	/**
	 * Append one decision to the job's trail. DIAGNOSTIC ONLY — it never changes a job's status, so a lost
	 * frame costs an explanation rather than correctness.
	 *
	 * BOUNDED per job, because a pathological worker could otherwise stream frames until the process runs out
	 * of memory: a trail is an explanation, and the most recent decisions are the ones that explain an
	 * outcome. Kept in memory and flushed to the attempt ledger on completion, alongside `stages`.
	 */
	#onState(msg: Extract<WorkerMessage, { type: 'job:state' }>): void {
		const job = this.#d.jobs.byId(msg.jobId);
		// Stale frames are dropped rather than recorded: a trail entry for a job this worker no longer owns
		// would attribute another worker's reasoning to it.
		if (!this.#owns(job, msg)) return;
		const trail = this.#trails.get(msg.jobId) ?? [];
		trail.push({
			state: msg.state,
			attempt: msg.attempt,
			...(msg.verdict ? { verdict: msg.verdict } : {}),
			...(msg.why ? { why: msg.why } : {}),
			...(msg.knob ? { knob: msg.knob } : {}),
			at: this.#d.now()
		});
		if (trail.length > TRAIL_CAP) trail.splice(0, trail.length - TRAIL_CAP);
		this.#trails.set(msg.jobId, trail);
	}

	/**
	 * Answer a `job:claim` — the PULL half of the ownership guard.
	 *
	 * Partitioned three ways because the worker acts differently on each: `owned` releases a publish,
	 * `revoked` is an ordinary reassignment, and `unknown` means the worker is running something this core
	 * has no row for — a real desync, and folding it into `revoked` would hide it.
	 *
	 * A job is OURS only when the row still names this worker AND is still running. A job that finished, was
	 * cancelled or was requeued is not this worker's to publish, even though the row exists.
	 */
	#onClaim(msg: Extract<WorkerMessage, { type: 'job:claim' }>): void {
		const owned: string[] = [];
		const revoked: string[] = [];
		const unknown: string[] = [];
		for (const jobId of msg.jobIds) {
			// A Test this worker step has no row; its own run answers for it (#5046).
			const test = this.tests.claim(msg.workerId, jobId);
			if (test) {
				(test === 'owned' ? owned : revoked).push(jobId);
				continue;
			}
			const job = this.#d.jobs.byId(jobId);
			if (!job) unknown.push(jobId);
			else if (
				this.#owns(job, { workerId: msg.workerId, jobId, lease: msg.leases?.[jobId] }) &&
				(job.status === 'running' || job.status === 'assigned')
			)
				owned.push(jobId);
			else revoked.push(jobId);
		}
		this.#d.toWorker(msg.workerId, { type: 'job:claim-ack', owned, revoked, unknown });
	}

	/** Whether a frame answers the job's CURRENT assignment (#3807): its worker, and its attempt's lease. Every
	 *  worker stamps each frame of a leased assignment, so one without a lease is a run this core did not assign,
	 *  whatever protocol its worker speaks (#3986): refused, and logged once per worker and job. */
	#owns(job: Job | null, msg: { workerId: string; jobId: string; lease?: string }): job is Job {
		if (!job || job.workerId !== msg.workerId) return false;
		const open = this.#d.attempts?.openFor(msg.jobId)?.id;
		if (msg.lease !== undefined || open === undefined) return msg.lease === open;
		const key = `${msg.workerId} ${msg.jobId}`;
		if (!this.#leaseless.has(key)) {
			if (this.#leaseless.size >= LEASELESS_LOGGED_MAX) this.#leaseless.clear();
			this.#leaseless.add(key);
			console.warn(`[hub] worker ${msg.workerId} sent a frame for job ${msg.jobId} without its lease: refused`);
		}
		return false;
	}

	/** The trail to persist: the streamed frames when there are any, else whatever the completion carried.
	 *  `undefined` when neither exists, so an absent trail stays absent rather than becoming `"[]"`. */
	#trailJson(jobId: string, reported: unknown): string | undefined {
		const streamed = this.#trails.get(jobId);
		if (streamed?.length) return JSON.stringify(streamed);
		if (Array.isArray(reported) && reported.length) return JSON.stringify(reported);
		return undefined;
	}

	/** The recorded trail for a job, oldest first. Emptied when the job leaves the hub. */
	trailOf(jobId: string): Array<Record<string, unknown>> {
		return this.#trails.get(jobId) ?? [];
	}

	/** Whether the sweep has already found no connected worker for this job. It broadcasts that only on FIRST sight,
	 *  so any later `media:status` for the same job must carry it, or the room reads the stall as cleared. */
	isUnservable(jobId: string): boolean {
		return this.#unservableSince.has(jobId);
	}

	/** Every capability some connected worker advertises — the set dispatch routes against. */
	#offered(): Set<string> {
		return new Set(this.#d.registry.list().flatMap((w) => w.capabilities));
	}

	/** Work per second of audio a fresh pick of `source` would take (proposal 45): the fetch for YouTube, then the
	 *  separation on the engine and model the room would ask for now, then the align. Null without history for every
	 *  step. A rate is cached for a minute per source and separator; "no history" is not, or the first song made would
	 *  say nothing for a minute. It is the make time alone, not the wait behind other songs. */
	makeSecPerAudioSec(source: 'youtube' | 'local'): number | null {
		const now = this.#d.now();
		const sep = this.#etaPair();
		const key = `${source} ${sep?.engine} ${sep?.model}`;
		const hit = this.#makeRates.get(key);
		if (hit && now - hit.at < 60_000) return hit.rate;
		const ledger = this.#d.attempts;
		const rate = ledger
			? makeRate([
					...(source === 'youtube' ? [ledger.recentReady('fetch', ETA_SAMPLE)] : []),
					this.#roomStemsRuns(),
					ledger.recentReady('align', ETA_SAMPLE)
				])
			: null;
		if (rate != null) this.#makeRates.set(key, { at: now, rate });
		return rate;
	}

	/** The stems pair an estimate reads runs of (#4060): what `job` was sent, else what every connected separator
	 *  would be sent now (a fleet of Macs: melband), else the profile's. A mixed fleet keeps the profile's. */
	#etaPair(job?: Pick<Job, 'id'>): { engine: string; model: string } | null {
		const sent = job && this.#sentPair.get(job.id);
		if (sent) return { engine: sent.defaultEngine, model: sent.defaultModel };
		const settings = this.#processSettings();
		const cap = requiredCapability('stems', settings);
		const pairs = this.#d.registry
			.list()
			.filter((w) => w.capabilities.includes(cap))
			.map((w) => separatorFor('stems', this.#settingsOn(settings, { jobType: 'stems' }, w.workerId)));
		const one = pairs[0];
		const same = one && pairs.every((p) => p?.engine === one.engine && p?.model === one.model);
		return (same ? one : separatorFor('stems', settings)) ?? null;
	}

	/** Finished stems runs on the engine and model `#etaPair` names, read wide then matched. */
	#roomStemsRuns(job?: Pick<Job, 'id'>): FinishedRun[] {
		const sep = this.#etaPair(job);
		const runs = this.#d.attempts?.recentReady('stems', ETA_WINDOW) ?? [];
		return sameEngine(runs, sep?.engine ?? null, sep?.model ?? null);
	}

	/** In line order as it stands now (D-12): a job's priority is its turn's place when it was filed, and turns held
	 *  while no maker was here may have moved since. One scale for every job (#4684): a song's readiness steps by
	 *  its place, then those of songs with no waiting turn, then background work (an upgrade, a lyrics remake) in
	 *  the same order, which no turn waits on. */
	#inLineOrder(jobs: readonly Job[], entries = this.#d.queueEntries()): Job[] {
		const place = (mediaId: string) => entries.findIndex((e) => e.mediaId === mediaId && isWaiting(e));
		const next = entries.findIndex(isWaiting);
		// #5645: the next turn's key is what the room hears next, so it goes with the songs still to be made. The stage's
		// is what the room is waiting to hear now, so it goes before everything.
		const stage = this.#d.stageKey?.()?.mediaId;
		const chain = (j: Job) =>
			j.jobType === 'shift' && j.mediaId === stage
				? -1
				: OUTSTANDING_CHAIN.includes(j.jobType) || (j.jobType === 'shift' && next >= 0 && place(j.mediaId) === next)
					? 0
					: 1;
		// Background or not, in line or not, then the place, else the priority it was filed with, then age.
		const key = (j: Job) => {
			const at = place(j.mediaId);
			return [chain(j), at >= 0 ? 0 : 1, at >= 0 ? at : j.priority, j.createdAt];
		};
		const byKey = (a: number[], b: number[]) => a.reduce((d, x, i) => d || x - b[i]!, 0);
		return jobs
			.map((j) => ({ j, k: key(j) }))
			.sort((a, b) => byKey(a.k, b.k))
			.map(({ j }) => j);
	}

	/** #5160's promise per queued song (`promiseOf`). In memory: a restart requeues everything and promises afresh. */
	#promised = new Map<string, ReadyPromise>();

	/** #5160: per song with a live job, seconds until it is ready, waiting included (`readyInSec`), and whether it is
	 *  past that. */
	readyIn(): Map<string, { sec: number | null; overdue: boolean }> {
		const now = this.#d.now();
		const ledger = this.#d.attempts;
		// Read once per step per call: every song asks the same three questions.
		const rates = new Map<string, number | null>();
		// A stems step is rated by the pair its job was sent, so one sent to a Mac reads melband's runs (#4060).
		let room: { engine: string; model: string } | null | undefined;
		const rateOf = (type: Job['jobType'], job: Job) => {
			const step: Job['jobType'] = type.startsWith('stems') ? 'stems' : type === 'align-remake' ? 'align' : type;
			const sent = step === 'stems' && type === job.jobType ? job : undefined;
			const pair = step !== 'stems' ? null : sent ? this.#etaPair(sent) : (room ??= this.#etaPair());
			const key = pair ? `${step} ${pair.engine} ${pair.model}` : step;
			if (!rates.has(key))
				rates.set(
					key,
					step === 'stems'
						? workPerAudioSec(this.#roomStemsRuns(sent).slice(0, ETA_SAMPLE))
						: ledger
							? workPerAudioSec(ledger.recentReady(step, ETA_SAMPLE))
							: null
				);
			return rates.get(key)!;
		};
		const makeSec = (j: Job) => {
			const audioSec = this.#d.mediaById.get(j.mediaId)?.durationSec;
			if (audioSec == null || !(audioSec > 0)) return null;
			const steps = [j.jobType, ...laterSteps(j.jobType)].map((t) => rateOf(t, j));
			return steps.some((r) => r == null) ? null : steps.reduce<number>((s, r) => s + r! * audioSec, 0);
		};
		// One row per song: its first live job, running ones first (a song runs one step at a time).
		const songs: BoxSong[] = [];
		const seen = new Set<string>();
		for (const j of this.#d.jobs.listByStatus('assigned', 'running')) {
			// A key made ahead runs on a song that is ready already (#4514): no song waits on it.
			if (seen.has(j.mediaId) || j.jobType === 'shift') continue;
			seen.add(j.mediaId);
			const leftSec = j.status === 'running' ? (j.etaSec ?? this.#etaFor(j)) : makeSec(j);
			songs.push({ songId: j.mediaId, leftSec });
		}
		for (const j of this.#inLineOrder(this.#d.jobs.listByStatus('queued'))) {
			if (seen.has(j.mediaId) || j.jobType === 'shift') continue;
			seen.add(j.mediaId);
			songs.push({ songId: j.mediaId, makeSec: makeSec(j) });
		}
		const slots = this.#d.registry.list().reduce((n, w) => n + (w.lanes?.compute ?? w.concurrency), 0);
		const secs = readyInSec(songs, slots);
		const out = new Map<string, { sec: number | null; overdue: boolean }>();
		const waiting = new Set<string>();
		songs.forEach((s, i) => {
			const sec = secs.get(s.songId) ?? null;
			if ('leftSec' in s) return void out.set(s.songId, { sec, overdue: s.leftSec != null && s.leftSec < 0 });
			waiting.add(s.songId);
			const { promise, overdue } = promiseOf(this.#promised.get(s.songId), { sec, ahead: i }, now);
			if (promise) this.#promised.set(s.songId, promise);
			else this.#promised.delete(s.songId);
			out.set(s.songId, { sec: overdue ? null : sec, overdue });
		});
		for (const id of this.#promised.keys()) if (!waiting.has(id)) this.#promised.delete(id);
		return out;
	}

	/** `noMakerMedia` against this hub's workers and settings: what /api/library reports to a client that loads now. */
	noMakerMedia(entries: readonly { status: string; mediaId: string }[], offered = this.#offered()): string[] {
		const deps = { mediaById: this.#d.mediaById, jobs: this.#d.jobs, settings: this.#processSettings() };
		return noMakerMedia(entries, deps, offered);
	}

	/**
	 * Whether anything connected can make karaoke at the room's quality: some worker offers each step every song
	 * needs, by the same resolved capability the dispatch refusal routes by, so it is never more pessimistic than
	 * the refusal it predicts. Only a boolean leaves the hub: no worker ids, hosts or counts ride `queue:sync`.
	 */
	canMake(): boolean {
		return this.#verdict.canMake;
	}

	/** Every connected worker, for the host's Ready for tonight page (defensive copies). */
	workers(): WorkerSession[] {
		return this.#d.registry.list();
	}

	/** Whether no connected worker can take `job` now (a remake's `held`, D-15 B9): the worker it is pinned to is
	 *  offline, or nothing connected has its capability with its kind on. */
	held(job: Job): boolean {
		const settings = this.#processSettings();
		const capabilityFor: CapabilityFor = (j) => requiredCapability(j.jobType, settingsFor(settings, j));
		const route = this.#routeFacts(settings, this.#d.now());
		return !hasCapableWorker(job, this.#d.registry.list().filter(leases), capabilityFor, route);
	}

	/** The host tapped Check again: every connected worker runs its lyrics check and answers `worker:warnings`. */
	recheck(): number {
		const workers = this.#d.registry.list();
		for (const w of workers) this.#d.toWorker(w.workerId, { type: 'worker:recheck' });
		return workers.length;
	}

	/** `worker:config` asks awaiting their `worker:config-ack`, by `configId`. */
	#configs = new Map<string, { workerId: string; answer: (a: ConfigAnswer) => void }>();

	/**
	 * D-15 B7: ask one connected worker to apply `change`; its `worker:config-ack` answers. Never rejects: a worker
	 * offline, a send that fails and silence past `timeoutMs` all answer `ok: false` with the line the admin sees.
	 */
	configure(workerId: string, change: WorkerConfig, timeoutMs: number): Promise<ConfigAnswer> {
		if (!this.#d.registry.get(workerId))
			return Promise.resolve({ ok: false, offline: true, error: 'the worker is offline' });
		const configId = crypto.randomUUID();
		return new Promise((resolve) => {
			const timer = setTimeout(
				() => answer({ ok: false, error: `the worker did not answer in ${Math.round(timeoutMs / 1000)} s` }),
				timeoutMs
			);
			timer.unref?.();
			const answer = (a: ConfigAnswer) => {
				clearTimeout(timer);
				this.#configs.delete(configId);
				resolve(a);
			};
			this.#configs.set(configId, { workerId, answer });
			try {
				this.#d.toWorker(workerId, { type: 'worker:config', configId, ...change });
			} catch {
				answer({ ok: false, error: 'the worker could not be reached' });
			}
		});
	}

	#onConfigAck(msg: Extract<WorkerMessage, { type: 'worker:config-ack' }>): void {
		const pending = this.#configs.get(msg.configId);
		// Another worker's id, or an answer after the timeout: not this ask's.
		if (!pending || pending.workerId !== msg.workerId) return;
		const error = typeof msg.error === 'string' && msg.error ? capText(msg.error, 300) : undefined;
		pending.answer({
			ok: msg.ok === true,
			...(error ? { error } : {}),
			...(msg.restarting === true ? { restarting: true } : {})
		});
	}

	/** Whether anything connected can FETCH a search result (the room's fetcher, as dispatch routes `fetch`). A box
	 *  with no yt-dlp still makes library uploads, so this is its own boolean, with the same grace. */
	canFetch(): boolean {
		return this.#verdict.canFetch;
	}

	/** #5645: whether a connected worker can make a key (`shift`), so a TV that can't shift live still plays one. */
	canShift(): boolean {
		return this.#verdict.canShift;
	}

	/** #5645: the key a waiting turn is set to was sent to a worker and came back unmade, with nothing still making it. */
	keyUnmade(mediaId: string, key: number): boolean {
		const m = this.#d.mediaById.get(mediaId);
		if (key === 0 || !m || liveMadeKeys(m).some((k) => k.key === key)) return false;
		if (!this.#keysTried.get(`${mediaId}\n${m.instrumentalRef}`)?.has(key)) return false;
		const live = this.#d.jobs.findLive(mediaId, 'shift');
		return !live || isTerminalJob(live.status);
	}

	/** Moves each verdict toward what the fleet offers now: true at once, false only after MAKER_GRACE_MS without. */
	#reviewVerdicts(offered: Set<string>): void {
		const settings = this.#processSettings();
		this.#review(
			'canMake',
			MAKES_KARAOKE.every((step) => offered.has(requiredCapability(step, settings)))
		);
		this.#review('canFetch', offered.has(requiredCapability('fetch', settings)));
		this.#review('canShift', offered.has('shift'));
	}

	#review(key: MakerVerdict, now: boolean): void {
		const grace = this.#grace[key];
		if (now) {
			if (grace) clearTimeout(grace);
			this.#grace[key] = null;
			this.#setVerdict(key, true);
		} else if (this.#verdict[key] && !grace) this.#armGrace(key);
	}

	/** Counts from the LOSS: a later fleet change still without one neither restarts nor adds a clock. */
	#armGrace(key: MakerVerdict): void {
		const grace = setTimeout(() => {
			this.#grace[key] = null;
			this.#setVerdict(key, false);
		}, MAKER_GRACE_MS);
		// A hub in a test or a short-lived script must not keep the process alive for the grace.
		grace.unref?.();
		this.#grace[key] = grace;
	}

	#setVerdict(key: MakerVerdict, value: boolean): void {
		if (value === this.#verdict[key]) return;
		this.#verdict[key] = value;
		this.#d.onMakerChange?.();
	}

	/**
	 * What the fleet offers decides "no maker", and nothing else would tell a room that already holds a verdict. So on
	 * every change of what the fleet offers, each waiting song whose verdict flipped is re-sent:
	 * - was "no maker", is not: a plain failure. The song still needs a Try again, which now can work.
	 * - was not, is now (the last capable worker left): the failure with `unservable`, so live screens say what a
	 *   reload says, "Can't make new karaoke right now".
	 *
	 * STATELESS ON PURPOSE: it compares the fleet before and after, so a worker that leaves and rejoins re-tells it
	 * both ways, and so does the first join after a core restart (the registry starts empty). A second worker with
	 * the same capabilities changes nothing and says nothing.
	 *
	 * `restated`, not `requestedBy`: the singer was already told "try again" when the job died, and a second notice
	 * minutes later, once per rejoin of a flapping worker, would be noise. The status alone moves every screen.
	 *
	 * shortcut: a SETTINGS change re-tells nothing, though it moves the required capability (a room switched to a
	 * model a connected worker already offers clears "no maker" for a reload, not live; `canMake` waits for the next
	 * fleet change the same way). Admin-only and rare; call
	 * this from the settings write if it ever matters.
	 */
	#retellOnFleetChange(before: Set<string>): void {
		const after = this.#offered();
		this.#reviewVerdicts(after);
		if (after.size === before.size && [...after].every((c) => before.has(c))) return;
		const entries = this.#d.queueEntries();
		const was = new Set(this.noMakerMedia(entries, before));
		const now = new Set(this.noMakerMedia(entries, after));
		const tell = (mediaId: string, unservable: true | undefined) => {
			// With its row, like every failure: a phone that never fetched the song can still draw it.
			const media = this.#d.mediaById.get(mediaId);
			this.#d.broadcast({ type: 'media:status', mediaId, status: 'failed', pct: 0, unservable, restated: true, media });
		};
		for (const mediaId of was) if (!now.has(mediaId)) tell(mediaId, undefined);
		for (const mediaId of now) if (!was.has(mediaId)) tell(mediaId, true);
	}

	/** A worker's socket closed. `release` deregisters it (server.ts owns the socket map); the room is then told what
	 *  the fleet's loss changed. */
	workerLeft(release: () => void, workerId?: string): void {
		const before = this.#offered();
		release();
		if (workerId && !this.#d.registry.get(workerId)) this.tests.dropped(workerId);
		this.#retellOnFleetChange(before);
	}

	/**
	 * A worker's capability list, COLLAPSED for a log line.
	 *
	 * A worker offering the model zoo advertises ~137 capability tokens, 135 of them `stems:model:<token>`.
	 * Printed verbatim that is a 6 KB line that buries the two or three tokens anyone reads a join message
	 * for. So the per-model tokens are counted rather than listed, and the base capabilities print as before.
	 */
	static summariseCapabilities(capabilities: string[]): string {
		const models = capabilities.filter((c) => c.startsWith(MODEL_CAPABILITY_PREFIX));
		const base = capabilities.filter((c) => !c.startsWith(MODEL_CAPABILITY_PREFIX));
		const tail = models.length > 0 ? `,+${models.length} models` : '';
		return `${base.join(',') || 'none'}${tail}`;
	}

	/**
	 * A worker reported the models it can run. Applied to the registry, then dispatched — because a job may
	 * have been sitting unservable waiting for exactly this: `hasCapableWorker` was false for
	 * `stems:model:<token>` until this frame arrived.
	 */
	#onCatalogue(msg: Extract<WorkerMessage, { type: 'worker:catalogue' }>): void {
		const before = this.#offered();
		const models = workerCatalogue(msg);
		const applied = this.#d.registry.catalogue(msg.workerId, msg.capabilities, msg.separators, this.#d.now(), models);
		if (!applied) return; // stale: the worker closed before its catalogue landed
		// Its aligner and speech-to-text ids outlive the socket, so a pick for it can be checked while it is offline.
		this.#d.savedWorkers?.catalogued(msg.workerId, {
			aligners: models.aligners.map((m) => m.id),
			asr: models.asr.map((m) => m.id)
		});
		console.log(
			`[hub] worker ${msg.workerId} runs ${models.stems.length} stems, ${models.aligners.length} aligner and ` +
				`${models.asr.length} speech-to-text models`
		);

		// ITS OWN LOG LINE, deliberately separate from the join message. The join happens seconds earlier and
		// this arrives asynchronously, so folding it into that line would mean either delaying the join
		// message or rewriting it. Two lines also read better: one says a worker appeared, one says what it
		// can do.
		const byArchitecture = new Map<string, number>();
		for (const offer of msg.separators) {
			const key = offer.architecture || 'unknown';
			byArchitecture.set(key, (byArchitecture.get(key) ?? 0) + 1);
		}
		const breakdown = [...byArchitecture.entries()]
			.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
			.map(([arch, n]) => `${arch} ${n}`)
			.join(', ');
		const best = msg.separators
			.filter((o) => typeof o.upstreamInstrumentalSdr === 'number')
			.sort((a, b) => (b.upstreamInstrumentalSdr ?? 0) - (a.upstreamInstrumentalSdr ?? 0))[0];
		// "upstream" is stated because it is NOT our measurement — see SeparatorOffer's doc comment.
		const top = best ? `; best upstream ${best.upstreamInstrumentalSdr?.toFixed(2)} dB (${best.token})` : '';
		console.log(`[hub] worker ${msg.workerId} offers ${msg.separators.length} separation models: ${breakdown}${top}`);
		this.#retellOnFleetChange(before);
		this.dispatch();
	}

	/** Worker (re)connected: register, send welcome handshake, then dispatch any waiting work. */
	#onHello(msg: Extract<WorkerMessage, { type: 'worker:hello' }>): void {
		const before = this.#offered();
		const lanes = workerLanes(msg.lanes, 1);
		const session = this.#d.registry.hello(
			msg.workerId,
			msg.capabilities,
			msg.concurrency,
			msg.version,
			this.#d.now(),
			msg.host,
			workerProfile(msg),
			workerNotes(msg.warnings),
			lanes,
			helloProtocol(msg.protocol)
		);
		// A reconnect mid-job: the fresh count gives back the slots of jobs core still has on this worker, and the
		// dispatch below runs before the worker's first heartbeat can say so (#4166). That heartbeat sets the real
		// count, and ends the lease of any job a restarted worker no longer holds. A job offered and not accepted is
		// taken back now, as its ack timeout would 10 s later, and costs the same attempt (#4573).
		for (const job of this.#d.jobs.listByStatus('assigned', 'running')) {
			if (job.workerId !== msg.workerId) continue;
			if (job.status !== 'assigned') {
				this.#d.registry.claimSlot(msg.workerId, laneOf(job.jobType));
				continue;
			}
			const lost = lostLease(job);
			if (lost.kind === 'requeue') {
				this.#d.jobs.requeue(job.id, lost.attempts, this.#d.now());
				this.backOff(job.id, lost.attempts);
			} else
				reportTerminalFailure(
					this.#d.jobs.fail(job.id, lost.error, this.#d.now(), lost.attempts),
					'reaper',
					this.#failureSinks()
				);
		}
		// Its "unknown action" refusals are forgotten once it says hello as another version (#4167).
		const refusedAs = this.#refusedAs.get(msg.workerId);
		if (refusedAs !== undefined && refusedAs !== msg.version) {
			for (const refusers of this.#unknownTo.values()) refusers.delete(msg.workerId);
			this.#refusedAs.delete(msg.workerId);
		}
		// An older worker is told apart, its hello never refused (#4134): A-07 shows it, and this line says so once per
		// worker. One from before leases (#3980) still has every job frame refused, as a run core did not assign (#3986).
		if (isOlder(session) && !this.#warnedOlder.has(msg.workerId)) {
			this.#warnedOlder.add(msg.workerId);
			console.warn(
				`[hub] worker ${msg.workerId} speaks protocol ${session.protocol ?? 0}, older than core's ${PROTOCOL} (core ${releaseVersion()}): ${UPDATE_WORKER}`
			);
		}
		// The saved row is A-07's record, not routing: a write that fails must not cost the worker its handshake.
		try {
			if (this.#d.savedWorkers?.seen(session, this.#d.now()) === false)
				console.warn(`[hub] worker ${msg.workerId} not saved: the box already keeps ${WORKER_ROWS_MAX} workers`);
		} catch (err) {
			console.warn(`[hub] could not save worker ${msg.workerId}: ${err instanceof Error ? err.message : String(err)}`);
		}
		// `cpuCount` is the worker's EFFECTIVE count; `(contained)` marks a slice of a bigger box.
		const hw = msg.host
			? `${msg.host.accelerator ?? (msg.host.cuda ? 'cuda' : 'cpu')}/${msg.host.cpuCount ?? '?'}cpu${msg.host.contained ? ' (contained)' : ''}`
			: 'hardware unreported';
		console.log(
			`[hub] worker ${msg.workerId} joined: ${hw}, caps=[${WorkerHub.summariseCapabilities(msg.capabilities)}], slots=${lanes ? `fetch ${lanes.fetch} + compute ${lanes.compute}` : msg.concurrency}`
		);
		this.#d.toWorker(msg.workerId, {
			type: 'worker:welcome',
			// HALF the progress lease: at the full value one dropped tick breaches the lease and the
			// reaper requeues a healthy process as `progress-lease-expired`.
			heartbeatIntervalSec: Math.floor(this.#config.progressLeaseMs / 1000 / 2),
			ackTimeoutSec: Math.floor(this.#config.ackTimeoutMs / 1000),
			mediaStore: this.#d.mediaStore ?? { kind: 'local' },
			// Core owns the storage layout, so core names the format rather than trusting each worker's env
			// to agree. A worker that publishes a different container writes a file whose recorded ref 404s.
			publishStemFormat: publishStemFormat()
		});
		// A worker forgets a live setting on restart, so the admin's is sent again after every hello.
		const want = this.#d.configFor?.(msg.workerId);
		if (want)
			void this.configure(msg.workerId, want, CONFIG_TIMEOUT_MS).then((a) => {
				if (!a.ok) console.warn(`[hub] worker ${msg.workerId} refused its saved settings: ${a.error ?? 'no reason'}`);
			});
		this.#retellOnFleetChange(before);
		this.dispatch();
	}

	#onHeartbeat(msg: Extract<WorkerMessage, { type: 'worker:heartbeat' }>): void {
		const now = this.#d.now();
		this.#d.registry.heartbeat(msg.workerId, msg.slotsFree, now, workerLanes(msg.lanesFree), workerLanes(msg.lanes, 1));
		// Measured by the boot warm-up after hello went (#5208); held to hello's bounds.
		if (isCount(msg.vadThreads)) this.#d.registry.vadThreads(msg.workerId, msg.vadThreads);
		// A `running` job of this worker's that its heartbeat no longer lists is one it has stopped holding (its
		// terminal frame was lost, or it restarted on the same socket). Its lease ends now, so the reaper's next tick
		// requeues or fails it by the usual rules instead of after the whole progress lease. The worker lists a job
		// until its terminal frame is sent, so the one exception is a completion core is still verifying.
		const listed = new Set(msg.runningJobIds);
		for (const job of this.#d.jobs.listByStatus('running'))
			if (job.workerId === msg.workerId && !listed.has(job.id) && !this.#verifying.has(job.id))
				this.#d.jobs.progress(job.id, { leaseExpiresAt: now - 1 }, now);
	}

	/** assigned → running, stamp a fresh progress lease. */
	#onAccept(msg: Extract<WorkerMessage, { type: 'job:accept' }>): void {
		const job = this.#d.jobs.byId(msg.jobId);
		if (!this.#owns(job, msg) || job.status !== 'assigned') return; // stale
		const updated = this.#d.jobs.accept(msg.jobId, progressDeadline(this.#d.now(), this.#config), this.#d.now());
		this.#emitStatus(updated);
	}

	/** Worker declined (capability/transient) → back to queued, hold the worker, try another worker. */
	#onReject(msg: Extract<WorkerMessage, { type: 'job:reject' }>): void {
		const job = this.#d.jobs.byId(msg.jobId);
		if (!this.#owns(job, msg) || job.status !== 'assigned') return;
		// REJECT frees the slot via the machine's slot-release hook (reads the owner pre-write)...
		this.#d.jobs.requeue(msg.jobId, job.attempts, this.#d.now(), 'REJECT');
		// A worker older than core refuses an action it does not know, and would get it back every dispatch tick (one
		// attempt row each). It goes to a worker that has not refused it; with none left, the job ends saying what to do.
		const refusedBy = this.#unknownTo.get(msg.jobId) ?? new Set<string>();
		const cap = requiredCapability(job.jobType, settingsFor(this.#processSettings(), job));
		if (msg.reason.startsWith('unknown action')) {
			this.#unknownTo.set(msg.jobId, refusedBy.add(msg.workerId));
			const version = this.#d.registry.get(msg.workerId)?.version;
			if (version !== undefined) this.#refusedAs.set(msg.workerId, version);
		}
		const another = this.#d.registry.list().some((w) => !refusedBy.has(w.workerId) && w.capabilities.includes(cap));
		if (msg.reason.startsWith('unknown action') && !another) {
			this.#unknownTo.delete(msg.jobId);
			const failed = this.#d.jobs.fail(msg.jobId, unknownToFleet(job.jobType), this.#d.now());
			reportTerminalFailure(failed, 'worker', this.#failureSinks());
		}
		// ...and the HOLD then backs off: a worker that refused "no free slots" got its slot back from the
		// release and was re-assigned the same job at network speed until its running job ended. Its next
		// heartbeat (sent right after a reject) restores the real count.
		this.#d.registry.hold(msg.workerId);
		this.dispatch();
	}

	/** running self-loop: refresh lease + rebroadcast the live progress bar. */
	#onProgress(msg: Extract<WorkerMessage, { type: 'job:progress' }>): void {
		const job = this.#d.jobs.byId(msg.jobId);
		if (!this.#owns(job, msg) || job.status !== 'running') return;
		const hungSec = this.#hungSec(job);
		if (hungSec != null) {
			// Not retryable: the next attempt runs the same engine on the same song, and each would hang to its own
			// 1 h wall clock before the guest hears "didn't work". Core's fail, so the revoke hook stops the engine.
			const error = `took far longer than usual (${Math.round(hungSec)}s) — stopped as hung`;
			// #3986: the progress frame's lease, so this fail is held to the same assignment.
			const { workerId, jobId, lease } = msg;
			this.#onFailed({ type: 'job:failed', workerId, jobId, lease, error, retryable: false }, 'core');
			return;
		}
		const updated = this.#d.jobs.progress(
			msg.jobId,
			{
				stage: msg.stage,
				// Never backwards within a stage: an older worker's keepalive sends 0 between the real figures, and
				// the bar would run back to the stage floor every 10 s (`process-progress.ts`'s own invariant).
				progressPct: job.stage === msg.stage ? Math.max(job.progressPct, msg.pct) : msg.pct,
				// A worker's own figure wins; today's workers send none, so core works it out from this box's history.
				etaSec: msg.etaSec ?? this.#etaFor(job),
				leaseExpiresAt: progressDeadline(this.#d.now(), this.#config)
			},
			this.#d.now()
		);
		this.#emitStatus(updated, msg.stage);
	}

	/** Seconds until the SONG is ready (`eta.ts`): the running step from runs on its own engine family and
	 *  model, a later stems step from the room's engine (as the search row's make time), the rest from any. Null
	 *  without a ledger, a length, or history for every step left. */
	#etaFor(job: Job): number | null {
		const ledger = this.#d.attempts;
		const open = ledger?.openFor(job.id);
		if (!ledger || open?.startedAt == null) return null;
		// Read wide, then matched, so another engine's runs cannot crowd this one's out of the sample.
		const current = sameEngine(ledger.recentReady(job.jobType, ETA_WINDOW), open.engine, open.model);
		return etaSec({
			audioSec: open.audioSec ?? this.#d.mediaById.get(job.mediaId)?.durationSec,
			elapsedSec: (this.#d.now() - open.startedAt) / 1000,
			current: workPerAudioSec(current.slice(0, ETA_SAMPLE)),
			later: laterSteps(job.jobType).map((type) =>
				workPerAudioSec(
					type === 'stems' ? this.#roomStemsRuns().slice(0, ETA_SAMPLE) : ledger.recentReady(type, ETA_SAMPLE)
				)
			)
		});
	}

	/** Seconds the open SEPARATION attempt has run once that is past `overrunAfterSec` of its estimate, else
	 *  null. Null with no history or no length too: an unmeasured step keeps today's bounds (the worker's own
	 *  wall clock, then the job ceiling), never a guessed one. */
	#hungSec(job: Job): number | null {
		// Separations only: fetch has its own silence limit, and align's history mixes every ASR model and sync mode.
		if (!separatorFor(job.jobType)) return null;
		const ledger = this.#d.attempts;
		const open = ledger?.openFor(job.id);
		if (!ledger || open?.startedAt == null || open.workerId == null) return null;
		// Narrower than the ETA's sample, because this one kills: only this worker's runs, so another box's speed
		// can't stop a healthy run. Matched by engine family, as the ETA is: the open attempt holds the request
		// ('demucs', 'audiosep') and history holds what the worker reported ('demucs-mlx', 'audiosep:<token>').
		const own = sameEngine(
			ledger.recentReady(job.jobType, ETA_WINDOW).filter((r) => r.workerId === open.workerId),
			open.engine,
			open.model
		);
		const rate = workPerAudioSec(own.slice(0, ETA_SAMPLE));
		const audioSec = open.audioSec ?? this.#d.mediaById.get(job.mediaId)?.durationSec;
		if (rate == null || audioSec == null || !(audioSec > 0)) return null;
		const elapsedSec = (this.#d.now() - open.startedAt) / 1000;
		return elapsedSec > overrunAfterSec(rate * audioSec) ? elapsedSec : null;
	}

	/** running → ready (terminal): publish the instrumental, free the slot, reconcile playback. */
	#onComplete(msg: Extract<WorkerMessage, { type: 'job:complete' }>): void {
		const job = this.#d.jobs.byId(msg.jobId);
		if (!this.#owns(job, msg) || job.status !== 'running') return this.#dropCancelled(msg, job); // stale

		// Verifying spawns ffmpeg and decodes the whole file, so it gates completion ASYNCHRONOUSLY and
		// re-checks staleness on entry — the reaper can fail this job while the probe is still decoding.
		const reported = msg.artifacts?.stems?.instrumental;
		if (publishesInstrumental(job.jobType) && !reported && !msg.mediaUri) {
			// A completion that names no instrumental anywhere is not one: readying it would derive a key for a
			// file nobody wrote, and the TV would 404 on a "ready" song. Retryable, like any worker fault.
			this.#onFailed({
				type: 'job:failed',
				workerId: msg.workerId,
				jobId: msg.jobId,
				lease: msg.lease, // #3986: the completion's own, as for any frame of this assignment
				error: 'the worker reported a completion with no instrumental',
				retryable: true
			});
			return;
		}
		if (this.#d.verifyInstrumental && publishesInstrumental(job.jobType) && reported) {
			// The check can decode for a minute and the worker's keepalive has stopped, so the lease covers it.
			const now = this.#d.now();
			const leaseExpiresAt = progressDeadline(now + LOUDNESS_PROBE_TIMEOUT_MS, this.#config);
			this.#d.jobs.progress(msg.jobId, { leaseExpiresAt }, now);
			this.#verifying.add(msg.jobId);
			// #3808: guarded, as the socket's own frames are: a throw applying the completion (SQLITE_BUSY) out of this
			// continuation was an unhandled rejection. The job keeps its lease, and the reaper reclaims it.
			const others = Object.entries(msg.artifacts?.stems ?? {})
				.filter(([k, v]) => k !== 'instrumental' && !!v)
				.map(([, v]) => v!);
			void this.#d
				.verifyInstrumental(reported, others)
				.then(
					guarded('worker-hub:verified', (verdict: 'audible' | 'silent' | 'unknown' | 'missing') => {
						if (verdict === 'silent') this.#refuseSilentInstrumental(msg, reported);
						else if (verdict === 'missing') this.#refuseMissingStems(msg);
						else this.#completeVerified(msg);
					}),
					guarded('worker-hub:verified', () => this.#completeVerified(msg)) // probe threw: unmeasurable, not silent
				)
				.finally(() => this.#verifying.delete(msg.jobId));
			return;
		}
		this.#completeVerified(msg);
	}

	/** Terminal and non-retryable: the same separator over the same source reproduces the same silence,
	 *  so a requeue would only burn every remaining attempt to arrive back here. */
	#refuseSilentInstrumental(msg: Extract<WorkerMessage, { type: 'job:complete' }>, ref: string): void {
		const job = this.#d.jobs.byId(msg.jobId);
		// Cancelled while its instrumental was checked: its files are named nowhere, as at `#onComplete` (#4784).
		if (!this.#owns(job, msg) || job.status !== 'running') return this.#dropCancelled(msg, job);
		this.#unservableSince.delete(msg.jobId);
		this.#unknownTo.delete(msg.jobId);
		this.#d.registry.releaseSlot(msg.workerId, laneOf(job.jobType));
		this.#trails.delete(msg.jobId);
		const updated = this.#d.jobs.fail(
			msg.jobId,
			`instrumental measures as digital silence (${ref}) — refused rather than published as ready`,
			this.#d.now(),
			job.attempts + 1,
			'worker' // it reported complete: nothing left running to stop
		);
		console.warn(
			`[core] refused a silent instrumental for media ${job.mediaId}: the worker reported ${ref}, ` +
				'which measures at or below the silence floor. The song keeps the stems it had.'
		);
		// A refused re-separation's files are named nowhere else.
		if (reSeparates(job.jobType)) this.#retireOwnOutput(msg, job.mediaId);
		reportTerminalFailure(updated, 'worker', this.#failureSinks());
	}

	/** Retryable, like a completion that names no instrumental: a partial write, the wrong volume or an eviction race
	 *  is a worker fault a new attempt can fix, and the song keeps whatever it had until one does. */
	#refuseMissingStems(msg: Extract<WorkerMessage, { type: 'job:complete' }>): void {
		const job = this.#d.jobs.byId(msg.jobId);
		if (!this.#owns(job, msg) || job.status !== 'running') return this.#dropCancelled(msg, job); // as above (#4784)
		console.warn(
			`[core] refused a completion for media ${job.mediaId}: core cannot find a stem the worker reported ` +
				`within ${PRESENT_BOUND_MS} ms, so it is not published as ready.`
		);
		this.#onFailed({
			type: 'job:failed',
			workerId: msg.workerId,
			jobId: msg.jobId,
			lease: msg.lease,
			error: 'the worker reported stems core cannot find',
			retryable: true
		});
	}

	/** A completion for a re-separation that was cancelled (song deleted or evicted, or the job superseded, which
	 *  deletes its row) is ignored, but the files it wrote are named nowhere: they go. */
	#dropCancelled(msg: Extract<WorkerMessage, { type: 'job:complete' }>, job: Job | null): void {
		// A job that is still live, or finished, may be another worker's under the same names.
		const remakes = job && (reSeparates(job.jobType) || job.jobType === 'align-remake' || job.jobType === 'shift');
		if (job && (job.status === 'ready' || !isTerminalJob(job.status) || !remakes)) return;
		this.#retireOwnOutput(msg, job?.mediaId);
		this.#retireOwnLyrics(msg, job?.mediaId);
	}

	/** A completion's own lyrics documents that its song does not name, retired (`#retire`). */
	#retireOwnLyrics(msg: Extract<WorkerMessage, { type: 'job:complete' }>, mediaId?: string): void {
		// Deduped: the lyrics `uri` is also one of its candidates.
		const refs = [...new Set(reportedLyricsRefs(msg))];
		for (const own of ownStemOutput(refs, msg.jobId, mediaId, [LYRICS_DIR, lyricsTagOf])) {
			const m = this.#d.mediaById.get(own.mediaId);
			const named = [m?.lyricsRef, m?.lyricsOverrideRef, ...(m?.lyricsCandidates ?? []).map((c) => c.ref)];
			if (!named.includes(own.ref)) this.#retire(own.mediaId, [own.ref]);
		}
	}

	/** A completion's own files that its song does not name, retired (`#retire`). */
	#retireOwnOutput(msg: Extract<WorkerMessage, { type: 'job:complete' }>, mediaId?: string): void {
		for (const own of ownStemOutput(reportedStemRefs(msg), msg.jobId, mediaId)) {
			if (!stemRefsOf(this.#d.mediaById.get(own.mediaId)).includes(own.ref)) this.#retire(own.mediaId, [own.ref]);
		}
	}

	/** Deletes `refs` once their song is out of its turn: a TV streams a file by range requests while it plays, and
	 *  preloads it on deck. Each delete is queued behind the song's sidecar write, so `meta/` never names a deleted file. */
	#retire(mediaId: string, refs: string[]): void {
		if (refs.length === 0) return;
		const set = this.#stale.get(mediaId) ?? new Set<string>();
		for (const ref of refs) set.add(ref);
		this.#stale.set(mediaId, set);
		this.#deleteStale();
	}

	/** Boot: the completions a restart found still held (`jobs.listHeld`), swapped in by `settle` once their song is
	 *  out of its turn. A row is dropped unless its job is `ready` and its message is that job's `job:complete`. */
	restoreHeld(): void {
		for (const row of this.#d.jobs.listHeld()) {
			const job = this.#d.jobs.byId(row.jobId);
			let msg: Extract<WorkerMessage, { type: 'job:complete' }> | null;
			try {
				msg = JSON.parse(row.message);
			} catch {
				msg = null;
			}
			const valid = job?.status === 'ready' && msg?.type === 'job:complete' && msg.jobId === row.jobId;
			if (!job || !msg || !valid) this.#d.jobs.release(row.jobId);
			else this.#held.push({ job, msg });
		}
	}

	/** The output tags whose stem files a song may have on disk that it does not name yet: its running
	 *  re-separations', and its held completions' (after `restoreHeld`), so the boot sweep spares both. */
	writingTags(mediaId: string): string[] {
		const live = (['stems-upgrade', 'stems-remake'] as const)
			.map((t) => this.#d.jobs.findLive(mediaId, t))
			.filter((j) => j && !isTerminalJob(j.status));
		const held = this.#held.filter((h) => h.job.mediaId === mediaId).map((h) => h.job);
		return [...live, ...held].map((j) => stemOutputTag(j!.id));
	}

	/** Boot: what a restart left (`staleStemsOnDisk`), deleted when the song is out of its turn. */
	retireStale(byMedia: ReadonlyMap<string, readonly string[]>): void {
		for (const [mediaId, refs] of byMedia) this.#retire(mediaId, [...refs]);
	}

	/** Every tick and on every retire: swap in what was held while its song played, then delete what no song in
	 *  its turn still needs. */
	settle(): void {
		const playing = this.#playingMediaId();
		const held = this.#held;
		this.#held = held.filter((h) => h.job.mediaId === playing);
		for (const h of held) if (h.job.mediaId !== playing) this.#swapHeld(h.job, h.msg);
		this.#deleteStale();
	}

	#playingMediaId(): string | undefined {
		const current = this.#d.currentEntryId?.() ?? null;
		return current ? this.#d.queueEntries().find((e) => e.id === current)?.mediaId : undefined;
	}

	#deleteStale(): void {
		const entries = this.#d.queueEntries();
		const current = this.#d.currentEntryId?.() ?? null;
		for (const [mediaId, refs] of this.#stale) {
			if (inTurn(mediaId, entries, current)) continue;
			this.#stale.delete(mediaId);
			// Named again since it was retired (a held completion swapped in by `settle` just before this): it stays. A frame
			// whose jobId matches no row is retired by its tag alone, and a tag is case-folded (#4786).
			const m = this.#d.mediaById.get(mediaId);
			const named = new Set([
				...stemRefsOf(m),
				m?.lyricsRef,
				m?.lyricsOverrideRef,
				...(m?.lyricsCandidates ?? []).map((c) => c.ref)
			]);
			const doomed = [...refs].filter((ref) => !named.has(ref));
			if (doomed.length === 0) continue;
			void queueSidecarTask(mediaId, async () => this.#d.deleteRefs?.(doomed));
		}
	}

	#swapHeld(job: Job, msg: Extract<WorkerMessage, { type: 'job:complete' }>): void {
		this.#d.jobs.release(job.id);
		// Deleted or evicted meanwhile: nothing to swap into, so its files are lost output.
		if (!this.#d.mediaById.get(job.mediaId)?.instrumentalRef) return this.#retireOwnOutput(msg, job.mediaId);
		this.#applyCompletion(job, msg, this.#ranWith(job));
		this.#d.onMediaReady?.(job.mediaId);
	}

	/** The completion body proper, reached once the reported instrumental is not measurably silent. */
	#completeVerified(msg: Extract<WorkerMessage, { type: 'job:complete' }>): void {
		const job = this.#d.jobs.byId(msg.jobId);
		// Stale: cancelled (or reaped) while its instrumental was checked, so its files go, as at `#onComplete` (#4784).
		if (!this.#owns(job, msg) || job.status !== 'running') return this.#dropCancelled(msg, job);
		this.#unservableSince.delete(msg.jobId); // terminal — prune any stale unservable tracking
		// MUST precede `complete`, which seals the attempt row; a sealed row is never written again.
		this.#d.attempts?.reportFacts(msg.jobId, {
			...resolvedFacts(msg.facts, job.jobType),
			stages: attemptStagesJson(msg.stages),
			selection: msg.selection ? JSON.stringify(msg.selection) : undefined,
			// The worker sends its trail on completion AND streams it as `job:state`; prefer the streamed one,
			// which survives a worker that died before reporting. Same storage reasoning as `stages`: one JSON
			// column, read whole to explain one attempt, never queried inside.
			trail: this.#trailJson(msg.jobId, msg.trail)
		});
		this.#trails.delete(msg.jobId);
		this.#unknownTo.delete(msg.jobId);
		// What THIS job ran with on its worker, so a Mac's melband is ranked as melband and queues no tied upgrade (#4060).
		const settings = this.#ranWith(job);
		this.#sentPair.delete(job.id);
		// Evicted meanwhile (#4029), as in #swapHeld: publishing would call an unmade song made, so its files are lost output.
		const remakes = reSeparates(job.jobType) || job.jobType === 'align-remake';
		const gone = remakes && !this.#d.mediaById.get(job.mediaId)?.instrumentalRef;
		const hold = !gone && reSeparates(job.jobType) && this.#playingMediaId() === job.mediaId;
		const updated = hold
			? this.#d.jobs.completeHeld(msg.jobId, JSON.stringify(msg), this.#d.now())
			: this.#d.jobs.complete(msg.jobId, this.#d.now());
		if (hold) this.#held.push({ job, msg });
		else if (gone) {
			this.#retireOwnOutput(msg, job.mediaId);
			this.#retireOwnLyrics(msg, job.mediaId);
		} else this.#applyCompletion(job, msg, settings);
		cleanJobWork(msg.jobId);
		// Follow-ups enqueue AFTER cleanJobWork, so each gets its own scratch dir.
		for (const next of followUps(job.jobType, settings)) {
			// `inheritsProcess` carries the process id AND the singer attribution together; see
			// docs/SERVER.md#idempotency-and-the-process-cap.
			this.#d.jobs.enqueue(
				job.mediaId,
				next,
				job.priority,
				this.#d.now(),
				inheritsProcess(next) ? job.processingId : undefined,
				inheritsProcess(next) ? (job.singerId ?? undefined) : undefined
			);
			if (next === 'align') markLyricsQueued(job.mediaId, this.#d.mediaById);
		}
		this.#emitStatus(updated);
		if (!hold && !gone) this.#d.onMediaReady?.(job.mediaId);
		this.dispatch();
	}

	/** What a completion changes on its song, persisted; a re-separation's replaced or lost files are retired. */
	#applyCompletion(
		job: Job,
		msg: Extract<WorkerMessage, { type: 'job:complete' }>,
		/** The job's own (`#settingsOn`): pinned and Mac pairs already applied. */
		settings: ProcessSettings | undefined
	): void {
		if (job.jobType === 'shift') return this.#applyKeys(job, msg);
		const separator = separatorFor(job.jobType, settings);
		let replaced: string[] = [];
		let lost = false;
		if (publishesInstrumental(job.jobType)) {
			const before = stemRefsOf(this.#d.mediaById.get(job.mediaId));
			// Every setter below is guarded on `accepted`: markMediaReady returns false for a stems-upgrade
			// that does not outrank the published separator, and a refusal must change NOTHING — an
			// unguarded setMediaSongProfile would wipe the song's existing key and vocal range.
			const accepted = markMediaReady(
				job.mediaId,
				this.#d.mediaById,
				msg.artifacts?.stems?.instrumental,
				separator,
				job.jobType === 'stems-remake'
			);
			if (accepted) {
				setMediaVocals(job.mediaId, msg.artifacts?.stems?.vocals, this.#d.mediaById);
				// Read through its DECLARED wire field. An absent mix clears the ref AND deletes the file,
				// or the next boot's backfill re-adopts a mix built from the stems this frame replaced.
				// Read the ref back rather than the setter's return, which is true for a CLEARED ref as well.
				setMediaGuideMix(job.mediaId, msg.artifacts?.stems?.guideMix, this.#d.mediaById);
				if (!this.#d.mediaById.get(job.mediaId)?.guideMixRef) void this.#d.discardGuideMix?.(job.mediaId);
				// A SIBLING of `stems`, not a member, and written even on an empty report: its PRESENCE
				// alone completes the stems gate (gates.ts).
				setMediaSongProfile(job.mediaId, msg.artifacts?.songProfile, this.#d.mediaById);
				// Keys made from the stems this replaced are stale: `stemRefsOf` stopped naming them, so they retire below.
				const m = this.#d.mediaById.get(job.mediaId);
				if (m?.madeKeys && m.madeKeys.from !== m.instrumentalRef) m.madeKeys = undefined;
			}
			if (reSeparates(job.jobType)) {
				const live = stemRefsOf(this.#d.mediaById.get(job.mediaId));
				replaced = before.filter((ref) => !live.includes(ref));
				lost = !accepted;
			}
		}
		// Before the caller's cleanJobWork: the kept download lives under `audio/`, not the scratch dir it deletes.
		if (job.jobType === 'fetch') {
			setMediaOriginal(job.mediaId, msg.mediaUri, msg.artifacts?.original?.bytes, this.#d.mediaById);
		}
		applyAnnotation(job.mediaId, this.#d.mediaById, msg.artifacts?.annotation);
		// A lyrics remake swaps its whole set in (`remakeMediaLyrics`); everything else merges.
		let staleLyrics: string[] = [];
		if (job.jobType === 'align-remake') {
			const m = this.#d.mediaById.get(job.mediaId);
			const had = new Set([m?.lyricsRef, ...(m?.lyricsCandidates ?? []).map((c) => c.ref)]);
			const tag = stemOutputTag(job.id);
			const own = (ref: string) =>
				ref.startsWith(LYRICS_DIR) && lyricsTagOf(job.mediaId, ref.slice(LYRICS_DIR.length)) === tag;
			// What the song named before, or this job's own documents: never another file a worker names.
			staleLyrics = remakeMediaLyrics(job.mediaId, msg.artifacts?.lyrics?.candidates, this.#d.mediaById).filter(
				(ref) => had.has(ref) || own(ref)
			);
		} else {
			setMediaLyrics(job.mediaId, msg.artifacts?.lyrics?.uri, this.#d.mediaById, msg.artifacts?.lyrics?.candidates);
		}
		// The gate is satisfied by align having RUN, not by it having found words. After setMediaLyrics,
		// so the artifact is already attached when there is one.
		if (job.jobType === 'align') settleLyricsGate(job.mediaId, this.#d.mediaById);
		this.#d.persistMedia?.(job.mediaId);
		// After the persist, so each delete queues behind the sidecar write it makes.
		this.#retire(job.mediaId, replaced);
		if (lost) this.#retireOwnOutput(msg, job.mediaId);
		// Not held for the turn: the TV reads a lyrics document whole, once, and swaps a changed one in at a gap.
		const doomed = staleLyrics;
		if (doomed.length > 0) void queueSidecarTask(job.mediaId, async () => this.#d.deleteRefs?.(doomed));
	}

	/** A `shift` completion (#4514): its keys join the song's, only if made from the instrumental it plays now. A key
	 *  made again displaces its old files, and a result made from stems since replaced is retired whole. */
	#applyKeys(job: Job, msg: Extract<WorkerMessage, { type: 'job:complete' }>): void {
		const m = this.#d.mediaById.get(job.mediaId);
		const tag = stemOutputTag(job.id);
		const done = parseMadeKeys(job.mediaId, msg.artifacts?.keys);
		// Only this job's own files: a frame cannot point the song at files another job wrote.
		const own = (ref: string) => isShiftTagOf(tag, stemTagOf(job.mediaId, ref.split('/').pop()!) ?? '');
		// Only keys a waiting turn or the stage still wants: one changed, sung or gone while the job ran is not kept. No song
		// ever named its files, so no TV can be streaming them: they go now, not when the song leaves its turn.
		const wanted = new Set(keysAsked(job.mediaId, this.#d.queueEntries(), this.#d.stageKey?.() ?? null));
		// A file not this job's own is dropped from its key; a key left with none is not one.
		for (const k of done?.made ?? []) {
			if (k.instrumental && !own(k.instrumental)) delete k.instrumental;
			if (k.guideMix && !own(k.guideMix)) delete k.guideMix;
		}
		const ours = (done?.made ?? []).filter((k) => refsOfKey(k).length > 0);
		const files = ours.filter((k) => !wanted.has(k.key)).flatMap(refsOfKey);
		if (files.length) void queueSidecarTask(job.mediaId, async () => this.#d.deleteRefs?.(files));
		const made = done && { from: done.from, made: ours.filter((k) => wanted.has(k.key)) };
		const { applied, displaced } = m && made?.made.length ? applyMadeKeys(m, made) : { applied: false, displaced: [] };
		if (!applied) return this.#retireOwnOutput(msg, job.mediaId);
		this.#d.persistMedia?.(job.mediaId);
		this.#retire(job.mediaId, displaced);
		this.#retireOwnOutput(msg, job.mediaId); // anything it reported and the song does not name
		this.#d.onKeysMade?.(job.mediaId);
	}

	/** running → requeue (retryable, attempts left) or failed (terminal). Frees the slot either way. */
	#onFailed(msg: Extract<WorkerMessage, { type: 'job:failed' }>, by: TakenBy = 'worker'): void {
		const job = this.#d.jobs.byId(msg.jobId);
		if (!this.#owns(job, msg) || job.status !== 'running') return;
		this.#unservableSince.delete(msg.jobId); // terminal or requeue — prune stale unservable tracking
		this.#unknownTo.delete(msg.jobId);
		this.#sentPair.delete(msg.jobId); // a requeue's next assignment keeps its own
		this.#trails.delete(msg.jobId); // the attempt closes, and its trail with it (#3805)
		const attempts = job.attempts + 1;
		if (msg.retryable && !attemptsExhausted(attempts, job.maxAttempts)) {
			// Released EXPLICITLY, not via the slot-release hook, which never fires for FAIL or
			// LEASE_EXPIRED — the reaper's dead-worker paths share those events and must not double-free a
			// slot the registry reclaims itself. The `workerId` guard above proves this worker is alive.
			this.#d.registry.releaseSlot(msg.workerId, laneOf(job.jobType));
			// The attempt is sealed with the worker's reason, or the ledger shows a retry with no cause (#4785).
			this.#d.jobs.requeue(msg.jobId, attempts, this.#d.now(), 'LEASE_EXPIRED', by, msg.error);
			this.backOff(msg.jobId, attempts);
			this.dispatch();
		} else {
			this.#d.registry.releaseSlot(msg.workerId, laneOf(job.jobType)); // same explicit release, same reason as above
			const updated = this.#d.jobs.fail(msg.jobId, msg.error, this.#d.now(), attempts, by);
			// An unsettled gate makes the song unsingable forever, so all three fail paths route through
			// this one epilogue (see reportTerminalFailure).
			reportTerminalFailure(updated, 'worker', this.#failureSinks());
		}
	}

	/**
	 * Tracks jobs no connected worker can serve, and fails one once it has been unservable for
	 * UNSERVABLE_TTL_MS. Separate from assignment because "waiting for a slot" and "no worker can EVER run
	 * this" must stay distinguishable: conflated, a missing capability reads as a hung worker with the song
	 * at 0% forever.
	 */
	#sweepUnservable(
		queued: Job[],
		fleet: WorkerSession[],
		capabilityFor: CapabilityFor,
		now: number,
		route: RouteFacts | undefined
	): Set<string> {
		const ttlSec = Math.round(UNSERVABLE_TTL_MS / 1000);
		const ended = new Set<string>();
		for (const job of queued) {
			// A worker that refused this job as an unknown action cannot run it, whatever it advertises (#3987).
			// Nor can one that does not echo the lease: core refuses its frames, so its accept would only time out (#3986).
			const refusedBy = this.#unknownTo.get(job.id);
			const workers = fleet.filter((w) => leases(w) && !refusedBy?.has(w.workerId));
			// Waiting for a capable worker's slot is not unservable, and the TTL counts only unbroken unservable time (#3803).
			if (hasCapableWorker(job, workers, capabilityFor, route)) {
				this.#unservableSince.delete(job.id);
				continue;
			}
			// A remake pinned to a saved worker that is away is held for it, not failed (D-15 B9, D-46).
			// Away means not connected: a pinned worker that refused the job is here, so it takes the clock below.
			if (job.pinWorkerId && !fleet.some((w) => w.workerId === job.pinWorkerId)) {
				this.#unservableSince.delete(job.id);
				continue;
			}
			const cap = capabilityFor(job);
			const since = this.#unservableSince.get(job.id);
			if (since !== undefined) {
				// D-12: with no maker in the room the song is held, not failed, and its clock restarts until one is back.
				if (!this.#verdict.canMake) this.#unservableSince.set(job.id, now);
				if (!this.#verdict.canMake || now - since < UNSERVABLE_TTL_MS) continue;
				// Only its refusers or older workers could run it: a skew the host can fix, so say so, as `#onReject` does.
				const skew = hasCapableWorker(job, fleet, capabilityFor, route);
				const why = skew ? unknownToFleet(job.jobType) : `${UNSERVABLE_ERROR_PREFIX} '${cap}' within ${ttlSec}s`;
				const updated = this.#d.jobs.fail(job.id, why, now);
				this.#unservableSince.delete(job.id);
				this.#unknownTo.delete(job.id);
				reportTerminalFailure(updated, skew ? 'worker' : 'unservable', this.#failureSinks());
				ended.add(job.id);
				continue;
			}
			this.#unservableSince.set(job.id, now);
			console.warn(
				`[hub] job ${job.id} (${job.jobType}) needs capability '${cap}' and NO connected worker ` +
					(this.#verdict.canMake
						? `advertises it — it will stay queued until one does or ${ttlSec}s elapse. `
						: `advertises it — the room has no maker, so it is held until one connects. `) +
					`Connected: ${workers.length === 0 ? 'none' : workers.map((w) => `${w.workerId}[${WorkerHub.summariseCapabilities(w.capabilities)}]`).join(' ')}`
			);
			// Only tell the ROOM when the stall blocks singing: broadcasting 'queued' for an unservable
			// `align` on a playable song would regress a ready row to processing on every phone.
			const media = this.#d.mediaById.get(job.mediaId);
			if (media?.instrumentalRef) continue;
			this.#d.broadcast({
				type: 'media:status',
				mediaId: job.mediaId,
				status: mediaStatusFor(job),
				pct: job.progressPct,
				unservable: true
			});
		}
		return ended;
	}

	/** D-15 B6's facts for one planning pass: the profile's GPU preference and fallback, each worker's job types turned
	 *  off, and the rank its catalogue gives the model a job names. Undefined without settings (a bare unit test). */
	#routeFacts(settings: ProcessSettings | undefined, now: number): RouteFacts | undefined {
		const profile = this.#d.getSettings?.().profile;
		if (!settings || !profile) return undefined;
		// Read once a pass: one row per worker.
		const offOf = new Map<string, readonly JobType[]>();
		const onOf = new Map<string, ProcessSettings | undefined>();
		return routeFactsFor({
			now,
			settings,
			profile,
			off: (workerId) => {
				if (!offOf.has(workerId)) offOf.set(workerId, this.#d.savedWorkers?.settings(workerId)?.off ?? []);
				return offOf.get(workerId)!;
			},
			queuedAt: (job) => this.#d.attempts?.openFor(job.id)?.enqueuedAt ?? job.updatedAt,
			on: (w, job) => {
				const key = `${w.workerId} ${job.jobType} ${job.pinEngine ?? ''} ${job.pinModel ?? ''}`;
				if (!onOf.has(key)) onOf.set(key, this.#settingsOn(settings, job, w.workerId));
				return onOf.get(key);
			}
		});
	}

	/** A job just requeued with `attempts` spent is not offered again for `retryDelayMs(attempts)`: a retryable
	 *  failure, or a lost lease (the reaper's, through `onRequeued`, and a hello's). */
	backOff(jobId: string, attempts: number): void {
		this.#retryAt.set(jobId, this.#d.now() + retryDelayMs(attempts));
	}

	/** Every tick, before `dispatch`: a key a waiting turn is set to that its ready song has not made gets a `shift`
	 *  job (#4514). Only while some worker can make one, so no job sits unservable and fails. A queued one takes every
	 *  key wanted when it is assigned; one running leaves the keys set since to the next tick after it ends. A song's
	 *  wanted keys must hold still for KEY_SETTLE_MS first (#5645), so a run of ± taps makes one job, not one per step. */
	makeKeys(): void {
		const entries = this.#d.queueEntries();
		const stage = this.#d.stageKey?.() ?? null;
		const songs = songsWithKeys(entries, stage);
		for (const key of this.#keysTried.keys()) if (!songs.includes(key.split('\n')[0]!)) this.#keysTried.delete(key);
		for (const id of this.#keysSince.keys()) if (!songs.includes(id)) this.#keysSince.delete(id);
		if (songs.length === 0 || !this.#d.registry.list().some((w) => w.capabilities.includes('shift'))) return;
		const now = this.#d.now();
		for (const id of songs) {
			const m = this.#d.mediaById.get(id);
			const tried = this.#keysTried.get(`${id}\n${m?.instrumentalRef}`);
			const wanted = keysWanted(m, entries, stage);
			const seen = this.#keysSince.get(id);
			if (seen?.keys !== wanted.join()) this.#keysSince.set(id, { keys: wanted.join(), at: now });
			if (now - (this.#keysSince.get(id)?.at ?? now) < KEY_SETTLE_MS) continue;
			if (!wanted.some((k) => !tried?.has(k))) continue;
			const live = this.#d.jobs.findLive(id, 'shift');
			if (live && !isTerminalJob(live.status)) continue;
			this.#d.jobs.supersedeForRerun(id, 'shift');
			this.#d.jobs.enqueue(id, 'shift', NO_QUEUE_PRIORITY, this.#d.now());
		}
	}

	#keysAsked(m: Media, keys: readonly number[]): void {
		const at = `${m.id}\n${m.instrumentalRef}`;
		this.#keysTried.set(at, new Set([...(this.#keysTried.get(at) ?? []), ...keys]));
	}

	/** Plans assignments against live capacity, then per job: assign (ack lease) + claim slot + send
	 *  job:assign. Idempotent — safe after any event that frees capacity or enqueues work. Inside a room command it runs
	 *  once that commits (`afterCommit`): a worker must never be sent a job whose row a throw takes back (#5741). */
	dispatch(): void {
		// A command that throws never runs it; the reaper's tick dispatches again (tick.ts).
		if (this.#d.afterCommit) this.#d.afterCommit(() => this.#dispatchNow());
		else this.#dispatchNow();
	}

	#dispatchNow(): void {
		const now = this.#d.now();
		// Trails and sent pairs of jobs the reaper requeued or failed, or that were cancelled, would leak or reach
		// the next attempt.
		for (const map of [this.#trails, this.#sentPair]) {
			for (const id of map.keys()) {
				const s = this.#d.jobs.byId(id)?.status;
				if (s !== 'assigned' && s !== 'running') map.delete(id);
			}
		}
		// A job cancelled while queued never reaches the hub's terminal paths, so its tracking goes here (#4786),
		// before the early return: an empty queue is exactly when the last one was cancelled.
		for (const [id, at] of this.#retryAt)
			if (at <= now || this.#d.jobs.byId(id)?.status !== 'queued') this.#retryAt.delete(id);
		for (const map of [this.#unservableSince, this.#unknownTo])
			for (const id of map.keys()) {
				const s = this.#d.jobs.byId(id)?.status;
				if (s === undefined || isTerminalJob(s)) map.delete(id);
			}
		const queued = this.#d.jobs.listByStatus('queued');
		if (queued.length === 0) return;
		const workers = this.#d.registry.list();

		// Routed by the SETTINGS-resolved capability (e.g. stems:roformer), not the bare job type, so a
		// room-lowered process quality reaches a matching worker.
		const settings = this.#processSettings();
		const capabilityFor: CapabilityFor = (j) => requiredCapability(j.jobType, settingsFor(settings, j));

		const route = this.#routeFacts(settings, now);
		// The jobs the sweep just failed are no longer queued: planning them would assign a terminal row.
		const ended = this.#sweepUnservable(queued, workers, capabilityFor, now, route);

		const entries = this.#d.queueEntries();
		const current = this.#d.currentEntryId?.() ?? null;
		const runnable = this.#inLineOrder(
			queued.filter((j) => !ended.has(j.id) && !waitsForTurn(j, entries, current) && !this.#retryAt.has(j.id)),
			entries
		).map((j, i) => ({ ...j, priority: i }));
		const refused = (jobId: string, workerId: string) => this.#unknownTo.get(jobId)?.has(workerId) === true;
		// Only a worker that echoes the lease is planned: its accept is the only one core takes (#3986).
		const leased = workers.filter(leases);
		for (const { jobId, workerId } of planAssignments(runnable, leased, capabilityFor, refused, route)) {
			this.#unservableSince.delete(jobId); // it found a worker; a later stall is a fresh event
			this.#trails.delete(jobId); // a new attempt starts with no trail
			const pending = this.#d.jobs.byId(jobId);
			if (!pending) continue; // vanished between planning and dispatch
			const media = this.#d.mediaById.get(pending.mediaId);
			// A `shift` takes the keys wanted NOW: a singer may have changed theirs while it queued (#4514).
			const keys = pending.jobType === 'shift' ? keysWanted(media, entries, this.#d.stageKey?.() ?? null) : [];
			if (pending.jobType === 'shift' && keys.length === 0) {
				this.#d.jobs.cancel(jobId, now);
				continue;
			}
			if (pending.jobType === 'shift') this.#keysAsked(media!, keys);
			const own = this.#settingsOn(settings, pending, workerId);
			const params = assignParams(pending.jobType, media, own, pending.id, keys);
			if (pending.jobType === 'stems') {
				const { defaultEngine, defaultModel } = own ?? processSettingsOf(DEFAULT_MODEL_PROFILE);
				this.#sentPair.set(pending.id, { defaultEngine, defaultModel });
			}
			// The REQUEST, not the truth: a worker's own resolved model overwrites these via reportFacts. The
			// worker's profile is stamped HERE so a failed or abandoned attempt still says what it ran on.
			const profile = this.#d.registry.get(workerId)?.profile ?? {};
			// A fetch is yt-dlp and ffmpeg: no model, no accelerator, no torch threads. Stamping the worker's GPU on
			// it made job history say a download ran on cuda (#1112). Jobs at once and set-by-hand still apply.
			const compute: WorkerProfile = pending.jobType === 'fetch' ? {} : profile;
			const job = this.#d.jobs.assign(jobId, workerId, ackDeadline(now, this.#config), now, {
				backend: compute.backend ?? null,
				device: compute.device ?? null,
				threads: compute.threads ?? null,
				vadThreads: compute.vadThreads ?? null,
				emissionThreads: compute.emissionThreads ?? null,
				concurrency: profile.concurrency ?? null,
				demucsJobs: compute.demucsJobs ?? null,
				asrCompute: compute.asrCompute ?? null,
				warmSeparator: compute.warmSeparator ?? null,
				asrThreads: compute.asrThreads ?? null,
				asrBatch: compute.asrBatch ?? null,
				warmup: compute.warmup ?? null,
				handSet: profile.handSet?.join(',') ?? null,
				engine: params.engine ?? null,
				model: params.model ?? null,
				asrModel: params.asrModel ?? null,
				syncMode: params.syncMode ?? null,
				aligner: params.aligner ?? null,
				audioSec: media?.durationSec ?? null
			});
			this.#d.registry.claimSlot(workerId, laneOf(job.jobType));
			this.#d.toWorker(workerId, {
				type: 'job:assign',
				jobId: job.id, // the span id
				processingId: job.processingId, // the trace id across a chained fetch→stems→align run
				mediaId: job.mediaId,
				jobType: job.jobType,
				sourceUri: assignSourceUri(pending.jobType, media, this.#d.getSettings?.()?.profile.fetch.source),
				params,
				lease: this.#d.attempts?.openFor(job.id)?.id
			});
		}
	}

	/** Broadcasts where the SONG is, never the job's own status — media-status.ts owns that translation,
	 *  and a terminal completion asks the MEDIA's gates via `completedStatusFor`. */
	#emitStatus(job: Job, stage?: MediaStatus): void {
		const media = this.#d.mediaById.get(job.mediaId);
		if (!shouldBroadcastProcess(job, media)) return;
		const status = job.status === 'ready' ? completedStatusFor(job, media) : mediaStatusFor(job, stage);
		this.#d.broadcast({
			type: 'media:status',
			mediaId: job.mediaId,
			status,
			// A finished step's 100 is not the NEXT step's: sent with it, the bar sat at that step's top and fell
			// back when the next job's first figure arrived.
			pct: job.status === 'ready' && status !== 'ready' ? 0 : job.progressPct,
			etaSec: job.etaSec ?? undefined,
			// The wait already worded the phone's way, so the TV lobby prints it without the wording table (#1425).
			wait: waitPhrase(job.etaSec) ?? undefined,
			// Carried on every stage, not only on `failed`: this is the ONE emitter for a worker-reported
			// outcome, and a field set on some stages and not others is a field the next reader has to go
			// read this function to trust. Only the client's failure NOTICE gates on it today.
			requestedBy: job.singerId ?? undefined
		});
	}
}
