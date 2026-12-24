// The hub's dispatch pass: plan queued jobs onto connected workers and send each its `job:assign`, fail one no worker
// has served for UNSERVABLE_TTL_MS, and hold a requeued one back for its retry backoff. Split from worker-hub.ts
// (#5852); the hub owns one `Dispatcher` and shares its per-job maps with it.

import type { Job, ProcessSettings, WorkerProfile } from '../../contract';
import { DEFAULT_MODEL_PROFILE, isTerminalJob, processSettingsOf } from '../../contract';
import {
	planAssignments,
	type RouteFacts,
	assignParams,
	assignSourceUri,
	requiredCapability,
	waitsForTurn,
	hasCapableWorker,
	pinAllows,
	settingsFor,
	type Assignment,
	type CapabilityFor,
	type settingsOn
} from './dispatch';
import { freeFor, laneOf, leases, type WorkerSession } from './registry';
import { ackDeadline, type LeaseConfig } from './leases';
import { reportTerminalFailure, type TerminalFailureDeps } from './process';
import { mediaStatusFor } from './media-status';
import { keysWanted } from './shift';
import { summariseCapabilities } from './worker-wire';
import type { KeyShifts } from './key-shifts';
import type { WorkerHubDeps } from './worker-hub';

/** Why a job ends when every worker that could run it refused it as an unknown action. */
export const UPDATE_WORKER = 'update the worker to the same version as core';
export const unknownToFleet = (jobType: string) => `this worker does not know '${jobType}' jobs yet — ${UPDATE_WORKER}`;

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
/** A `stems-upgrade` that gave way for the nth time waits 2 min doubled per yield, capped at 30 min: in a busy room it
 *  stops restarting from zero between picks (a CPU Kim run is about 3x the song), and it still runs once picks stop. */
export const YIELD_BACKOFF_MS = 120_000;
export const YIELD_BACKOFF_MAX_MS = 1_800_000;
const yieldBackoffMs = (yields: number) => Math.min(YIELD_BACKOFF_MS * 2 ** (yields - 1), YIELD_BACKOFF_MAX_MS);

/** A positive whole number of milliseconds, or undefined: a 0 or negative TTL would fail every job on first sight. */
export function positiveMs(raw: string | undefined): number | undefined {
	const n = Math.floor(Number(raw));
	return Number.isFinite(n) && n > 0 ? n : undefined;
}

/** How the TTL's failure names its cause in `jobs.error`, read back by /api/library so a client that loads after
 *  the failure still says "no maker" rather than "that song didn't work". */
export const UNSERVABLE_ERROR_PREFIX = 'no connected worker advertised capability';

/** What the dispatch pass reads of the hub's deps; `WorkerHubDeps` satisfies it, so it is passed whole. */
type DispatchDeps = Pick<
	WorkerHubDeps,
	| 'jobs'
	| 'registry'
	| 'mediaById'
	| 'queueEntries'
	| 'currentEntryId'
	| 'stageKey'
	| 'toWorker'
	| 'broadcast'
	| 'getSettings'
	| 'attempts'
	| 'afterCommit'
	| 'now'
>;

/** The hub state the pass shares: one copy of each per-job map, which the hub's completion and failure paths also
 *  prune, and the hub's own helpers for settings, routing and line order. */
export interface DispatchHub {
	config: LeaseConfig;
	trails: Map<string, Array<Record<string, unknown>>>;
	sentPair: Map<string, Pick<ProcessSettings, 'defaultEngine' | 'defaultModel'>>;
	unservableSince: Map<string, number>;
	unknownTo: Map<string, Set<string>>;
	keys: Pick<KeyShifts, 'asked'>;
	canMake: () => boolean;
	processSettings: () => ProcessSettings | undefined;
	settingsOn: (
		settings: ProcessSettings | undefined,
		job: Pick<Job, 'jobType' | 'pinEngine' | 'pinModel'>,
		workerId: string | null | undefined
	) => ReturnType<typeof settingsOn>;
	routeFacts: (settings: ProcessSettings | undefined, now: number) => RouteFacts | undefined;
	inLineOrder: (jobs: readonly Job[], entries: ReturnType<WorkerHubDeps['queueEntries']>) => Job[];
	failureSinks: () => TerminalFailureDeps;
}

export class Dispatcher {
	#d: DispatchDeps;
	#h: DispatchHub;
	/** When a job requeued after a retryable failure or a lost lease may be offered again (`backOff`). In memory: a restart's
	 *  boot recovery requeues everything anyway. */
	#retryAt = new Map<string, number>();
	/** How many times each queued `stems-upgrade` has given way (`#giveWay`), for its backoff. In memory, as `#retryAt`. */
	#yields = new Map<string, number>();
	constructor(deps: DispatchDeps, hub: DispatchHub) {
		this.#d = deps;
		this.#h = hub;
	}

	/** A job just requeued with `attempts` spent is not offered again for `retryDelayMs(attempts)`: a retryable
	 *  failure, or a lost lease (the reaper's, through `onRequeued`, and a hello's). */
	backOff(jobId: string, attempts: number): void {
		this.#retryAt.set(jobId, this.#d.now() + retryDelayMs(attempts));
	}

	/** Plans assignments against live capacity, then per job: assign (ack lease) + claim slot + send
	 *  job:assign. Idempotent — safe after any event that frees capacity or enqueues work. Inside a room command it runs
	 *  once that commits (`afterCommit`): a worker must never be sent a job whose row a throw takes back (#5741). */
	dispatch(): void {
		// A command that throws never runs it; the reaper's tick dispatches again (tick.ts).
		if (this.#d.afterCommit) this.#d.afterCommit(() => this.#dispatchNow());
		else this.#dispatchNow();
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
			const refusedBy = this.#h.unknownTo.get(job.id);
			const workers = fleet.filter((w) => leases(w) && !refusedBy?.has(w.workerId));
			// Waiting for a capable worker's slot is not unservable, and the TTL counts only unbroken unservable time (#3803).
			if (hasCapableWorker(job, workers, capabilityFor, route)) {
				this.#h.unservableSince.delete(job.id);
				continue;
			}
			// A remake pinned to a saved worker that is away is held for it, not failed (D-15 B9, D-46).
			// Away means not connected: a pinned worker that refused the job is here, so it takes the clock below.
			if (job.pinWorkerId && !fleet.some((w) => w.workerId === job.pinWorkerId)) {
				this.#h.unservableSince.delete(job.id);
				continue;
			}
			const cap = capabilityFor(job);
			const since = this.#h.unservableSince.get(job.id);
			if (since !== undefined) {
				// D-12: with no maker in the room the song is held, not failed, and its clock restarts until one is back.
				if (!this.#h.canMake()) this.#h.unservableSince.set(job.id, now);
				if (!this.#h.canMake() || now - since < UNSERVABLE_TTL_MS) continue;
				// Only its refusers or older workers could run it: a skew the host can fix, so say so, as `#onReject` does.
				const skew = hasCapableWorker(job, fleet, capabilityFor, route);
				const why = skew ? unknownToFleet(job.jobType) : `${UNSERVABLE_ERROR_PREFIX} '${cap}' within ${ttlSec}s`;
				const updated = this.#d.jobs.fail(job.id, why, now);
				this.#h.unservableSince.delete(job.id);
				this.#h.unknownTo.delete(job.id);
				reportTerminalFailure(updated, skew ? 'worker' : 'unservable', this.#h.failureSinks());
				ended.add(job.id);
				continue;
			}
			this.#h.unservableSince.set(job.id, now);
			console.warn(
				`[hub] job ${job.id} (${job.jobType}) needs capability '${cap}' and NO connected worker ` +
					(this.#h.canMake()
						? `advertises it — it will stay queued until one does or ${ttlSec}s elapse. `
						: `advertises it — the room has no maker, so it is held until one connects. `) +
					`Connected: ${workers.length === 0 ? 'none' : workers.map((w) => `${w.workerId}[${summariseCapabilities(w.capabilities)}]`).join(' ')}`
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

	/**
	 * A background `stems-upgrade` runs only on a worker with no live compute work, which it would slow (#6015). So a
	 * planned upgrade onto a worker that has live work stays queued, and a running one gives way (YIELD) when its
	 * worker takes live work, or when a live job is left queued because the upgrade fills a worker that could run it.
	 * A yielded upgrade is requeued with its attempt unspent and its worker told to stop; the worker's heartbeat once
	 * it has stopped frees the slot. A yielded upgrade restarts from zero, so it waits `yieldBackoffMs` before it is
	 * offered again: steady picks stop it churning, and it still runs once the room goes quiet. Returns the plan
	 * without the held-back upgrades.
	 */
	#giveWay(
		runnable: readonly Job[],
		planned: readonly Assignment[],
		workers: readonly WorkerSession[],
		capabilityFor: CapabilityFor,
		refused: (jobId: string, workerId: string) => boolean,
		route: RouteFacts | undefined
	): Assignment[] {
		const byId = new Map(runnable.map((j) => [j.id, j]));
		const isLive = (j: Pick<Job, 'jobType'>) => laneOf(j.jobType) === 'compute' && j.jobType !== 'stems-upgrade';
		const held = this.#d.jobs.listByStatus('assigned', 'running');
		const busy = new Set(held.filter((j) => isLive(j) && j.workerId).map((j) => j.workerId!));
		for (const a of planned) if (isLive(byId.get(a.jobId)!)) busy.add(a.workerId);
		const upgrades = held.filter((j) => j.jobType === 'stems-upgrade' && j.workerId);
		const placed = new Set(planned.map((a) => a.jobId));
		for (const job of runnable) {
			if (placed.has(job.id) || !isLive(job)) continue;
			const cap = capabilityFor(job);
			const full = upgrades.find((up) => {
				const w = workers.find((x) => x.workerId === up.workerId);
				return (
					!!w &&
					pinAllows(job, w) &&
					w.capabilities.includes(cap) &&
					!refused(job.id, w.workerId) &&
					!route?.off(w, job.jobType) &&
					freeFor(w, 'compute') <= 0 &&
					!busy.has(w.workerId)
				);
			});
			if (full) busy.add(full.workerId!);
		}
		for (const up of upgrades) {
			if (!busy.has(up.workerId!)) continue;
			const now = this.#d.now();
			this.#d.jobs.requeue(up.id, up.attempts, now, 'YIELD');
			const n = (this.#yields.get(up.id) ?? 0) + 1;
			this.#yields.set(up.id, n);
			this.#retryAt.set(up.id, now + yieldBackoffMs(n));
		}
		return planned.filter((a) => byId.get(a.jobId)!.jobType !== 'stems-upgrade' || !busy.has(a.workerId));
	}

	#dispatchNow(): void {
		const now = this.#d.now();
		// Trails and sent pairs of jobs the reaper requeued or failed, or that were cancelled, would leak or reach
		// the next attempt.
		for (const map of [this.#h.trails, this.#h.sentPair]) {
			for (const id of map.keys()) {
				const s = this.#d.jobs.byId(id)?.status;
				if (s !== 'assigned' && s !== 'running') map.delete(id);
			}
		}
		// A job cancelled while queued never reaches the hub's terminal paths, so its tracking goes here (#4786),
		// before the early return: an empty queue is exactly when the last one was cancelled.
		for (const [id, at] of this.#retryAt)
			if (at <= now || this.#d.jobs.byId(id)?.status !== 'queued') this.#retryAt.delete(id);
		for (const map of [this.#h.unservableSince, this.#h.unknownTo, this.#yields])
			for (const id of map.keys()) {
				const s = this.#d.jobs.byId(id)?.status;
				if (s === undefined || isTerminalJob(s)) map.delete(id);
			}
		const queued = this.#d.jobs.listByStatus('queued');
		if (queued.length === 0) return;
		const workers = this.#d.registry.list();

		// Routed by the SETTINGS-resolved capability (e.g. stems:roformer), not the bare job type, so a
		// room-lowered process quality reaches a matching worker.
		const settings = this.#h.processSettings();
		const capabilityFor: CapabilityFor = (j) => requiredCapability(j.jobType, settingsFor(settings, j));

		const route = this.#h.routeFacts(settings, now);
		// The jobs the sweep just failed are no longer queued: planning them would assign a terminal row.
		const ended = this.#sweepUnservable(queued, workers, capabilityFor, now, route);

		const entries = this.#d.queueEntries();
		const current = this.#d.currentEntryId?.() ?? null;
		const runnable = this.#h
			.inLineOrder(
				queued.filter((j) => !ended.has(j.id) && !waitsForTurn(j, entries, current) && !this.#retryAt.has(j.id)),
				entries
			)
			.map((j, i) => ({ ...j, priority: i }));
		const refused = (jobId: string, workerId: string) => this.#h.unknownTo.get(jobId)?.has(workerId) === true;
		// Only a worker that echoes the lease is planned: its accept is the only one core takes (#3986).
		const leased = workers.filter(leases);
		const planned = planAssignments(runnable, leased, capabilityFor, refused, route);
		for (const { jobId, workerId } of this.#giveWay(runnable, planned, leased, capabilityFor, refused, route)) {
			this.#h.unservableSince.delete(jobId); // it found a worker; a later stall is a fresh event
			this.#h.trails.delete(jobId); // a new attempt starts with no trail
			const pending = this.#d.jobs.byId(jobId);
			if (!pending) continue; // vanished between planning and dispatch
			const media = this.#d.mediaById.get(pending.mediaId);
			// A `shift` takes the keys wanted NOW: a singer may have changed theirs while it queued (#4514).
			const keys = pending.jobType === 'shift' ? keysWanted(media, entries, this.#d.stageKey?.() ?? null) : [];
			if (pending.jobType === 'shift' && keys.length === 0) {
				this.#d.jobs.cancel(jobId, now);
				continue;
			}
			if (pending.jobType === 'shift') this.#h.keys.asked(media!, keys);
			const own = this.#h.settingsOn(settings, pending, workerId);
			const params = assignParams(pending.jobType, media, own, pending.id, keys);
			if (pending.jobType === 'stems') {
				const { defaultEngine, defaultModel } = own ?? processSettingsOf(DEFAULT_MODEL_PROFILE);
				this.#h.sentPair.set(pending.id, { defaultEngine, defaultModel });
			}
			// The REQUEST, not the truth: a worker's own resolved model overwrites these via reportFacts. The
			// worker's profile is stamped HERE so a failed or abandoned attempt still says what it ran on.
			const profile = this.#d.registry.get(workerId)?.profile ?? {};
			// A fetch is yt-dlp and ffmpeg: no model, no accelerator, no torch threads. Stamping the worker's GPU on
			// it made job history say a download ran on cuda (#1112). Jobs at once and set-by-hand still apply.
			const compute: WorkerProfile = pending.jobType === 'fetch' ? {} : profile;
			const job = this.#d.jobs.assign(jobId, workerId, ackDeadline(now, this.#h.config), now, {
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
				asrEngine: compute.asrEngine ?? null,
				cohereBatch: compute.cohereBatch ?? null,
				warmup: compute.warmup ?? null,
				handSet: profile.handSet?.join(',') ?? null,
				// The setup's name, not what a model ran on, so a fetch carries it too (#5999).
				profile: profile.profile ?? null,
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
}
