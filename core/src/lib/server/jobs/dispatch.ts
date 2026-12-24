// Pure dispatch policy — no DB, no IO, no sockets. Capability match, least-loaded selection, and
// need-order (priority = the rotationSeq of the soonest entry needing this media; lower = sooner).

import type {
	EffectiveSettings,
	Job,
	JobParams,
	JobType,
	Media,
	ModelProfile,
	ProcessSettings,
	QueueEntry
} from '../../contract';
import {
	DEFAULT_ENGINE,
	DEFAULT_MODEL,
	DEFAULT_MODEL_PROFILE,
	DEFAULT_FETCHER,
	DEFAULT_ASR_MODEL,
	DEFAULT_SYNC_MODE,
	getEngine,
	getFetcher,
	fetcherFor,
	isQualityUpgrade,
	isWaiting,
	processSettingsOf,
	qualityRank,
	resolveProcessSeparator,
	SEPARATOR_ENGINES,
	sourceUriFor
} from '../../contract';
import { freeFor, laneOf, type WorkerSession } from './registry';
import { isGpuAccelerator } from './accelerator';
import { parseTrackTitle } from '../media/track-title';
import { stemOutputTag } from '../media/paths';

/** PURE. Follow-ups CHAIN and are never enqueued together — see docs/SERVER.md#idempotency-and-the-process-cap. */
export function followUps(jobType: JobType, settings?: ProcessSettings): JobType[] {
	if (jobType === 'fetch') return ['stems'];
	if (jobType !== 'stems') return [];
	const next: JobType[] = ['align'];
	if (
		settings?.enqueueUpgrade &&
		isQualityUpgrade(
			{ engine: settings.defaultEngine, model: settings.defaultModel },
			{ engine: settings.upgradeEngine, model: settings.upgradeModel }
		)
	) {
		next.push('stems-upgrade');
	}
	return next;
}

/**
 * PURE — no DB, no clock. An align job gets CANONICAL artist/title only when the normalizer was
 * confident: an ABSENT key tells the worker "no authoritative lookup is possible, transcribe instead",
 * where a raw uploader string would look like an answer. `fetch` is the deliberate exception.
 */
export function assignParams(
	jobType: JobType,
	media: Media | undefined,
	settings?: ProcessSettings,
	jobId?: string,
	/** A `shift` job's: the keys the song's waiting turns want made (`keysWanted`), read as it is assigned. */
	keys: readonly number[] = []
): JobParams {
	const fetcher = media ? fetcherFor(media.source, settings?.defaultFetcher) : DEFAULT_FETCHER;
	if (jobType === 'fetch') return { fetcher, ...annotationKeys(media) };
	if (jobType === 'shift') {
		return {
			...(media?.instrumentalRef ? { instrumentalRef: media.instrumentalRef } : {}),
			...(media?.guideMixRef ? { guideMixRef: media.guideMixRef } : {}),
			keys: [...keys],
			...(jobId ? { outputTag: stemOutputTag(jobId) } : {})
		};
	}
	// A kept original is a LOCAL source, with the watch URL along for a worker that cannot see the volume.
	const acquire: JobParams =
		media && keptOriginal(jobType, media)
			? {
					fetcher: 'local',
					remoteUri: sourceUriFor(media, settings?.defaultFetcher),
					originalBytes: media.originalBytes
				}
			: { fetcher };
	// THROUGH separatorFor (non-undefined for exactly the two separation types), not a second spelling of
	// the same defaults: `markMediaReady` judges an upgrade by comparing the pair a completion PUBLISHES —
	// resolved there by separatorFor — against the pair on the media, so a drifted literal here would rank
	// a job against a separator it was never dispatched with.
	const separator = separatorFor(jobType, settings);
	const outputTag = reSeparates(jobType) && jobId ? { outputTag: stemOutputTag(jobId) } : {};
	// A first separation carries the lookup keys too: the worker looks the lyrics up while it separates, so
	// the align job that follows finds them done (#3928).
	const lookup = jobType === 'stems' ? lookupKeys(media) : {};
	if (separator) return { ...acquire, ...separator, ...outputTag, ...lookup };
	if (jobType !== 'align' && jobType !== 'align-remake') return acquire;
	const aligning = {
		...acquire,
		asrModel: settings?.asrModel ?? DEFAULT_ASR_MODEL,
		syncMode: settings?.syncMode ?? DEFAULT_SYNC_MODE,
		aligner: settings?.aligner ?? DEFAULT_MODEL_PROFILE.align.aligner,
		...(media?.vocalsRef ? { vocalsRef: media.vocalsRef } : {}),
		...lookupKeys(media)
	};
	// A remake searches again from scratch, under new names; a host's fix still outranks what it finds.
	if (jobType === 'align-remake') return { ...aligning, ...(jobId ? { outputTag: stemOutputTag(jobId) } : {}) };
	return {
		...aligning,
		// With an override the align must RE-TIME that exact candidate, never re-select, or it can discard
		// the candidate the human chose. `pinnedText` rides ONLY inside this block: it is meaningless
		// without a `pinnedRef` to name.
		...(media?.lyricsOverrideRef
			? {
					pinnedRef: media.lyricsOverrideRef,
					...(media.lyricsOverrideText ? { pinnedText: media.lyricsOverrideText } : {}),
					// `lyricsRef` moves only when the re-time lands, so until then it is the document being fixed. After
					// an eviction it is gone, and the fix's own document, which eviction keeps, seeds the remake.
					...(media.lyricsOverrideText ? { pinnedFrom: media.lyricsRef ?? media.lyricsOverrideRef } : {})
				}
			: {})
	};
}

/** The download a fetch job kept for this song, which every later stage reads rather than downloading the
 *  song again. Never for a fetch itself, which always downloads. */
function keptOriginal(jobType: JobType, media: Media): string | undefined {
	return jobType === 'fetch' || media.source === 'local' || !media.originalBytes ? undefined : media.originalRef;
}

/** PURE. The `sourceUri` a job is sent: the kept original's store ref, else the media's fetchable address. */
export function assignSourceUri(jobType: JobType, media: Media | undefined, defaultFetcher?: string): string {
	if (!media) return '';
	return keptOriginal(jobType, media) ?? sourceUriFor(media, defaultFetcher);
}

/**
 * Canonical artist/title only when the parse was confident, plus duration whenever it is real. `align`'s
 * trap is that a lookup on a guessed title returns nothing or ANOTHER SONG'S words, and the second is
 * worse — so an absent key is the signal to decline.
 */
function lookupKeys(media: Media | undefined): Partial<JobParams> {
	const out: Partial<JobParams> = {};
	if (media?.artistCanonical) out.artist = media.artistCanonical;
	if (media?.titleCanonical) out.track = media.titleCanonical;
	// NOT a lookup key: rides along so the worker can RANK records of the same song.
	if (media?.artistCredit && media.artistCredit !== media.artistCanonical) out.artistCredit = media.artistCredit;
	if (media && Number.isFinite(media.durationSec) && media.durationSec > 0) {
		out.durationSec = media.durationSec;
	}
	return out;
}

/** Takes the normalizer's UNCONFIDENT guess where `lookupKeys` refuses to, and that is safe ONLY here:
 *  MusicBrainz's `pick_best` requires agreement on artist AND title, so a wrong guess writes nothing,
 *  while LRCLIB returns its closest record — another song's words. The parse is re-run rather than
 *  stored, since a low-confidence twin of the persisted canonical columns would be a trap. */
function annotationKeys(media: Media | undefined): Partial<JobParams> {
	const out = lookupKeys(media);
	if (!media || (out.artist && out.track)) return out;
	// media.artist is the UPLOADER. An aggregator channel yields null instead, so this never asks
	// MusicBrainz about a lyrics channel.
	const guess = parseTrackTitle(media.title, media.artist);
	if (!out.artist && guess.artist) out.artist = guess.artist;
	// Only worth sending alongside an artist: the worker declines unless it has both.
	if (!out.track && out.artist) out.track = guess.title;
	return out;
}

/** Only separation publishes a playable instrumental: `markMediaReady` on a `fetch` completion would
 *  derive a key for a file that does not exist yet and mark the media ready anyway, 404ing the TV. */
export function publishesInstrumental(jobType: JobType): boolean {
	return jobType === 'stems' || reSeparates(jobType);
}

/** Separates a song that already has stems: background work under new names, never a readiness gate. */
export function reSeparates(jobType: JobType): boolean {
	return jobType === 'stems-upgrade' || jobType === 'stems-remake';
}

type TurnEntries = readonly { id?: string; mediaId: string; status: QueueEntry['status'] | string }[];

/** The song is queued (on deck included) or playing: a screen may be about to play its files, or playing them. */
export function inTurn(mediaId: string, entries: TurnEntries, currentEntryId: string | null | undefined): boolean {
	return entries.some((e) => e.mediaId === mediaId && (isWaiting(e) || e.id === currentEntryId));
}

/** The host's remake starts after the song's turn (proposal 33). An upgrade does not wait, so it can land before
 *  the first turn; the hub holds back whatever a screen still needs (`WorkerHub.settle`). */
export function waitsForTurn(
	job: Pick<Job, 'jobType' | 'mediaId'>,
	entries: TurnEntries,
	currentEntryId: string | null | undefined
): boolean {
	return job.jobType === 'stems-remake' && inTurn(job.mediaId, entries, currentEntryId);
}

/** Controls the process id AND singer attribution together — see docs/SERVER.md#idempotency-and-the-process-cap. */
export function inheritsProcess(next: JobType): boolean {
	return !reSeparates(next);
}

/** For `markMediaReady`'s quality comparison. Non-separation jobs return undefined. */
export function separatorFor(
	jobType: JobType,
	settings?: ProcessSettings
): { engine: string; model: string } | undefined {
	// A remake is "make it again", so it uses tonight's settings, as a first separation would.
	if (jobType === 'stems' || jobType === 'stems-remake') {
		return { engine: settings?.defaultEngine ?? DEFAULT_ENGINE, model: settings?.defaultModel ?? DEFAULT_MODEL };
	}
	if (jobType === 'stems-upgrade') {
		return {
			engine: settings?.upgradeEngine ?? DEFAULT_MODEL_PROFILE.stems.upgradeEngine,
			model: settings?.upgradeModel ?? DEFAULT_MODEL_PROFILE.stems.upgradeModel
		};
	}
	return undefined;
}

export interface Assignment {
	jobId: string;
	workerId: string;
}

/**
 * PURE. A separation job's capability is ENGINE-derived: a roformer process needs `stems:roformer` and
 * must NOT go to a demucs-only worker. With no `settings`, falls back to the default engine's.
 *
 * A NAMED MODEL NARROWS IT FURTHER, to `stems:model:<token>`. Workers advertise one such token per
 * checkpoint they can actually run, so a job asking for a specific model is routed only to a box that has
 * it — using the existing single-capability match rather than any new routing code.
 *
 * ONLY for models a worker ANNOUNCED (`isWorkerModel`). The engine-level tokens that predate this —
 * `htdemucs`, `bs-roformer-1297` — are resolved by the engine's own allowlist on the worker and must keep
 * routing on the engine capability, or every existing job would suddenly require a token no worker sends.
 */
export function requiredCapability(jobType: JobType, settings?: ProcessSettings): string {
	if (jobType === 'fetch') {
		return getFetcher(settings?.defaultFetcher ?? DEFAULT_FETCHER)?.capability ?? `fetch:${DEFAULT_FETCHER}`;
	}
	if (publishesInstrumental(jobType)) {
		const upgrade = jobType === 'stems-upgrade';
		const engineId = upgrade
			? (settings?.upgradeEngine ?? DEFAULT_MODEL_PROFILE.stems.upgradeEngine)
			: (settings?.defaultEngine ?? DEFAULT_ENGINE);
		const model = upgrade ? settings?.upgradeModel : settings?.defaultModel;
		const engineCapability = getEngine(engineId)?.capability ?? 'stems';
		return model && isWorkerModel(model) ? modelCapability(model) : engineCapability;
	}
	// Any aligner can remake lyrics; a worker older than the remake refuses it at accept (`#onReject`). A `shift` needs
	// `shift`, which a worker advertises only when its ffmpeg has the rubberband filter (#4514).
	return jobType === 'align-remake' ? 'align' : jobType;
}

/** The job settings dispatch routes by: the profile's, with its quality ceiling resolved into the stem pairing (D-31).
 *  The hub sends and routes with these, and every reader of which capability a job needs (a worker's `does`, the
 *  blocked types) takes the same, so the admin's rows and banner never disagree with routing (#2971). */
export function dispatchSettings(settings: Pick<EffectiveSettings, 'profile'>): ProcessSettings {
	const { engine, model } = resolveProcessSeparator(settings);
	return { ...processSettingsOf(settings.profile), defaultEngine: engine, defaultModel: model };
}

/**
 * Prefix of the per-model capability token a worker advertises for each separator it can run.
 *
 * Mirrored in the worker's `adapters/zoo.MODEL_CAPABILITY_PREFIX`. Routing a job to a box that has a
 * particular checkpoint needs no new machinery because of this: `planAssignments` already matches one
 * capability string against a worker's list.
 */
export const MODEL_CAPABILITY_PREFIX = 'stems:model:';

export function modelCapability(token: string): string {
	return `${MODEL_CAPABILITY_PREFIX}${token}`;
}

/**
 * Is this token one a worker announced, rather than a checkpoint name built into core's own catalogue?
 *
 * The distinction is a routing one. An announced token has a matching `stems:model:<token>` capability on
 * some worker, so requiring it is safe and precise. A BUILT-IN name has none — the worker resolves those
 * through its own engine allowlist — so requiring `stems:model:htdemucs` would make every demucs job
 * unservable.
 *
 * TESTED AGAINST THE CATALOGUE, not against the token's shape. A first attempt keyed on punctuation
 * ("slugs have hyphens and no underscores") looked reasonable and was wrong for `bs-roformer-1297`, which
 * is built-in and matches that description exactly — every roformer job would have become unroutable.
 * Enumerating what core already knows about has no such edge.
 */
export function isWorkerModel(token: string): boolean {
	return !SEPARATOR_ENGINES.some((engine) => engine.models.some((m) => m.id === token));
}

/** Defaults to the job's own type, for callers that do not care about engine routing. */
export type CapabilityFor = (job: Pick<Job, 'jobType' | 'pinEngine' | 'pinModel'>) => string;

/**
 * The settings one job is dispatched with: the profile's, with a pinned remake's own stems pair or aligner on top
 * (D-15 B9). A pinned pair moves the routing capability, the job's params and the quality it is ranked at, so every
 * per-job reader goes through this.
 */
export function settingsFor(
	settings: ProcessSettings | undefined,
	job: Pick<Job, 'jobType' | 'pinEngine' | 'pinModel'>
): ProcessSettings | undefined {
	if (!job.pinModel) return settings;
	const base = settings ?? processSettingsOf(DEFAULT_MODEL_PROFILE);
	if (job.jobType === 'align-remake' || job.jobType === 'align') return { ...base, aligner: job.pinModel };
	return job.pinEngine
		? { ...base, defaultEngine: job.pinEngine as ProcessSettings['defaultEngine'], defaultModel: job.pinModel }
		: settings;
}

/** What a Mac that runs MLX gets instead of the default pair (#4060): the same rank as roformer at about a tenth of
 *  its time there, and above htdemucs (#3955). */
export const MAC_STEMS = { engine: 'melband', model: 'melband-kim-vocal-2' } as const;
const MAC_CAPABILITY = 'stems:melband-mlx';

/**
 * PURE. The settings one job runs with on one worker: {@link settingsFor}'s, with a first separation on the default
 * pair moved to {@link MAC_STEMS} when that worker advertises MLX melband (#4060). The params it is sent, the pair its
 * completion is ranked by and the upgrade after it all read this, so the swap is one decision.
 *
 * Not swapped: another job type, a pinned job, a profile pair other than the default, a worker whose own stems
 * engine or model is overridden (the hand override), or a quality ceiling below melband's rank.
 */
export function settingsOn(
	settings: ProcessSettings | undefined,
	job: Pick<Job, 'jobType' | 'pinEngine' | 'pinModel'>,
	worker: { capabilities: readonly string[]; overridden: boolean; maxQualityRank: number | null } | undefined
): ProcessSettings | undefined {
	const base = settingsFor(settings, job);
	if (job.jobType !== 'stems' || job.pinModel || !worker || worker.overridden) return base;
	if (!worker.capabilities.includes(MAC_CAPABILITY)) return base;
	// shortcut: the profile stores its whole pair, so a default one set by hand reads as unset; that admin overrides the
	// worker's stems model instead. Upgrade when the profile records which fields were set.
	const pair = base ?? processSettingsOf(DEFAULT_MODEL_PROFILE);
	if (pair.defaultEngine !== DEFAULT_ENGINE || pair.defaultModel !== DEFAULT_MODEL) return base;
	const cap = worker.maxQualityRank;
	if (cap !== null && qualityRank(MAC_STEMS.engine, MAC_STEMS.model) > cap) return base;
	return { ...pair, defaultEngine: MAC_STEMS.engine, defaultModel: MAC_STEMS.model };
}

/** Whether `w` may take `job`: a remake pinned to a worker goes to that one alone (D-15 B9). */
export const pinAllows = (job: Pick<Job, 'pinWorkerId'>, w: Pick<WorkerSession, 'workerId'>): boolean =>
	!job.pinWorkerId || job.pinWorkerId === w.workerId;
const defaultCapabilityFor: CapabilityFor = (job) => job.jobType;

/** D-15 B6: what routing reads beyond capability and free slots. Without it, a job goes to the most free slots. */
export interface RouteFacts {
	now: number;
	/** A GPU box (its accelerator is not the CPU). */
	gpu: (w: WorkerSession) => boolean;
	/** The job type turned off on this worker (B3 `does`). */
	off: (w: WorkerSession, jobType: JobType) => boolean;
	/** The rank of the model this job names in the worker's catalogue (B4); 0 when it names none or the worker did
	 *  not list it; null when the worker listed it as not downloaded. */
	rank: (w: WorkerSession, job: Pick<Job, 'jobType' | 'pinEngine' | 'pinModel'>) => number | null;
	/** The profile's `preferGpuForStems`, for the job types it covers. */
	preferGpu: (jobType: JobType) => boolean;
	/** The profile's `cpuFallbackAfterSec`, in ms. */
	cpuFallbackAfterMs: number;
	/** When the job's current wait began: its open attempt's `enqueuedAt`. Not `updatedAt`, which every queue add's
	 *  reprioritize moves, restarting the fallback (#4684). Falls back to `updatedAt` without a ledger. */
	queuedAt?: (job: Job) => number;
}

/** B6's facts from the model profile, the dispatched settings and each worker's job types turned off (A-08's switches,
 *  per kind: a re-separation is a stems job, a lyrics remake an align one). */
export function routeFactsFor(d: {
	now: number;
	settings: ProcessSettings;
	profile: Pick<ModelProfile, 'preferGpuForStems' | 'cpuFallbackAfterSec'>;
	off: (workerId: string) => readonly JobType[];
	queuedAt?: (job: Job) => number;
	/** The settings `job` would be sent on `w` (`settingsOn`), so a Mac is ranked by the melband it runs (#4060). */
	on?: (w: WorkerSession, job: Pick<Job, 'jobType' | 'pinEngine' | 'pinModel'>) => ProcessSettings | undefined;
}): RouteFacts {
	// The model a job names on `w`, and which catalogue list holds it: a pinned remake's own (B9), else the one sent.
	const modelOf = (
		w: WorkerSession,
		job: Pick<Job, 'jobType' | 'pinEngine' | 'pinModel'>
	): { list: 'stems' | 'aligners'; id: string } | null => {
		const settings = d.on?.(w, job) ?? settingsFor(d.settings, job)!;
		const t = job.jobType;
		if (publishesInstrumental(t))
			return t === 'stems-upgrade'
				? { list: 'stems', id: settings.upgradeModel || settings.upgradeEngine }
				: { list: 'stems', id: settings.defaultModel || settings.defaultEngine };
		return t === 'align' || t === 'align-remake' ? { list: 'aligners', id: settings.aligner } : null;
	};
	const kindOf = (t: JobType): JobType => (publishesInstrumental(t) ? 'stems' : t === 'align-remake' ? 'align' : t);
	return {
		now: d.now,
		gpu: (w) => isGpuAccelerator(w.host?.accelerator),
		off: (w, t) => d.off(w.workerId).includes(kindOf(t)),
		rank: (w, job) => {
			const want = modelOf(w, job);
			const info = want && w.catalogue?.[want.list].find((m) => m.id === want.id);
			if (!info) return 0;
			return info.downloaded ? info.rank : null;
		},
		preferGpu: (t) => d.profile.preferGpuForStems && publishesInstrumental(t),
		cpuFallbackAfterMs: d.profile.cpuFallbackAfterSec * 1000,
		...(d.queuedAt ? { queuedAt: d.queuedAt } : {})
	};
}

/** PURE and greedy: highest-priority queued job (priority ASC, createdAt ASC) to the best eligible worker, decrement
 *  locally, repeat. No eligible worker leaves it queued. A worker without lanes has one count every job draws on, as
 *  before #1176.
 *
 *  D-15 B6, with `route`: eligible = capable, the job type on, and the job's model downloaded (unless no capable
 *  worker has it downloaded, so a fresh box can still fetch it); score = (preferGpu ∧ gpu)·100 + rank·10 + free slots.
 *  A job that prefers a GPU waits for a busy eligible GPU, and goes to an eligible CPU worker only once it has waited
 *  past `cpuFallbackAfterMs`. */
export function planAssignments(
	queued: Job[],
	workers: WorkerSession[],
	capabilityFor: CapabilityFor = defaultCapabilityFor,
	/** A worker that already refused this job as an action it does not know. */
	refused: (jobId: string, workerId: string) => boolean = () => false,
	route?: RouteFacts
): Assignment[] {
	// Local slot view, so one planning pass cannot over-assign.
	const slots = new Map(
		workers.map((w) => [
			w.workerId,
			{ slotsFree: w.slotsFree, ...(w.lanesFree ? { lanesFree: { ...w.lanesFree } } : {}) }
		])
	);

	const jobs = [...queued].sort((a, b) => a.priority - b.priority || a.createdAt - b.createdAt);
	const assignments: Assignment[] = [];

	for (const job of jobs) {
		const cap = capabilityFor(job);
		const lane = laneOf(job.jobType);
		const capable = workers.filter(
			(w) =>
				pinAllows(job, w) && w.capabilities.includes(cap) && !refused(job.id, w.workerId) && !route?.off(w, job.jobType)
		);
		const ranks = new Map(capable.map((w) => [w.workerId, route ? route.rank(w, job) : 0]));
		// Downloaded is required only where some capable worker has it; otherwise any capable worker fetches it.
		const anyHas = capable.some((w) => ranks.get(w.workerId) !== null);
		const eligible = anyHas ? capable.filter((w) => ranks.get(w.workerId) !== null) : capable;
		const prefer = !!route?.preferGpu(job.jobType);
		const gpus = prefer ? eligible.filter((w) => route!.gpu(w)) : [];
		// A busy GPU holds a job that prefers one, until it has waited past the fallback.
		const holdForGpu =
			gpus.length > 0 &&
			gpus.every((w) => freeFor(slots.get(w.workerId)!, lane) <= 0) &&
			route!.now - (route!.queuedAt?.(job) ?? job.updatedAt) <= route!.cpuFallbackAfterMs;
		const score = (w: WorkerSession) =>
			(prefer && route!.gpu(w) ? 100 : 0) + (ranks.get(w.workerId) ?? 0) * 10 + freeFor(slots.get(w.workerId)!, lane);
		let best: WorkerSession | null = null;
		for (const w of holdForGpu ? [] : eligible) {
			if (freeFor(slots.get(w.workerId)!, lane) <= 0) continue;
			if (!best || score(w) > score(best)) best = w;
		}
		if (!best) continue; // no eligible worker with capacity — leave queued
		assignments.push({ jobId: job.id, workerId: best.workerId });
		const view = slots.get(best.workerId)!;
		view.slotsFree -= 1;
		if (view.lanesFree) view.lanesFree[lane] -= 1;
	}
	return assignments;
}

/** Capability match ignoring current load: separates "wait for capacity" from "unservable". With `route`, a worker
 *  with the job's kind switched off does not count (B3), the same rule routing applies, so a job no worker will ever
 *  take is failed as unservable rather than starving. */
export function hasCapableWorker(
	job: Job,
	workers: WorkerSession[],
	capabilityFor: CapabilityFor = defaultCapabilityFor,
	route?: Pick<RouteFacts, 'off'>
): boolean {
	const cap = capabilityFor(job);
	return workers.some((w) => pinAllows(job, w) && w.capabilities.includes(cap) && !route?.off(w, job.jobType));
}
