// The hub's completion path: verify a `job:complete`'s instrumental, refuse a silent or missing one, and apply the
// rest to its song. Split from worker-hub.ts (#5852); the hub owns one `Completions` and shares its per-job maps.

import type { Job, ProcessSettings, WorkerMessage } from '../../contract';
import { stemOutputTag, stemTagOf, lyricsTagOf } from '../media/paths';
import { queueSidecarTask } from '../media/sidecar';
import { applyMadeKeys, isShiftTagOf, parseMadeKeys, refsOfKey } from '../media/made-keys';
import { PRESENT_BOUND_MS } from '../media/present';
import { cleanJobWork } from '../media/migrate-layout';
import { LOUDNESS_PROBE_TIMEOUT_MS } from '../media/loudness';
import { attemptStagesJson, resolvedFacts } from './worker-profile';
import { LYRICS_DIR, stemRefsOf, type Settlement } from './worker-settle';
import { laneOf } from './registry';
import { followUps, separatorFor, publishesInstrumental, reSeparates, inheritsProcess } from './dispatch';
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
	type TerminalFailureDeps
} from './process';
import { keysAsked } from './shift';
import { progressDeadline, type LeaseConfig } from './leases';
import { guarded } from '../guarded';
import type { WorkerHubDeps } from './worker-hub';

type Complete = Extract<WorkerMessage, { type: 'job:complete' }>;

/** What the completion path reads of the hub's deps; `WorkerHubDeps` satisfies it, so it is passed whole. */
type CompletionDeps = Pick<
	WorkerHubDeps,
	| 'jobs'
	| 'attempts'
	| 'registry'
	| 'mediaById'
	| 'verifyInstrumental'
	| 'discardGuideMix'
	| 'persistMedia'
	| 'deleteRefs'
	| 'queueEntries'
	| 'stageKey'
	| 'onKeysMade'
	| 'onMediaReady'
	| 'now'
>;

/** The hub state the path shares: one copy of each per-job map, which dispatch and the failure path also prune, and
 *  the hub's own ownership check, failure path, status broadcast and dispatch pass. */
export interface CompletionHub {
	config: LeaseConfig;
	trails: Map<string, Array<Record<string, unknown>>>;
	sentPair: Map<string, Pick<ProcessSettings, 'defaultEngine' | 'defaultModel'>>;
	unservableSince: Map<string, number>;
	unknownTo: Map<string, Set<string>>;
	settlement: Settlement;
	owns(job: Job | null, msg: { workerId: string; jobId: string; lease?: string }): job is Job;
	onFailed: (msg: Extract<WorkerMessage, { type: 'job:failed' }>) => void;
	ranWith: (job: Job) => ProcessSettings | undefined;
	trailJson: (jobId: string, reported: unknown) => string | undefined;
	failureSinks: () => TerminalFailureDeps;
	emitStatus: (job: Job) => void;
	dispatch: () => void;
	/** Whether a connected worker could take `job` now (the hub's `held`, negated). */
	canTake: (job: Job) => boolean;
}

export class Completions {
	#d: CompletionDeps;
	#h: CompletionHub;
	/** Completions whose instrumental is being probed: the worker has already let them go, so a heartbeat without
	 *  them is not a lost job. */
	#verifying = new Set<string>();
	/** Upgrades skipped because nothing connected could run one, by song, until a worker that can connects (#6077).
	 *  shortcut: in memory, so a restart forgets them; persist them if boxes restart between making and upgrading. */
	#missedUpgrades = new Map<string, Job>();
	constructor(deps: CompletionDeps, hub: CompletionHub) {
		this.#d = deps;
		this.#h = hub;
	}

	/** Queues each skipped upgrade a connected worker can now take, at its first separation's priority (#6077). */
	queueMissedUpgrades(): void {
		for (const [mediaId, upgrade] of this.#missedUpgrades) {
			// Evicted or deleted meanwhile: nothing left to upgrade.
			if (!this.#d.mediaById.get(mediaId)?.instrumentalRef) this.#missedUpgrades.delete(mediaId);
			else if (this.#h.canTake(upgrade)) {
				this.#missedUpgrades.delete(mediaId);
				this.#d.jobs.enqueue(mediaId, 'stems-upgrade', upgrade.priority, this.#d.now());
			}
		}
	}

	/** Whether `jobId`'s instrumental is being probed now. */
	verifying(jobId: string): boolean {
		return this.#verifying.has(jobId);
	}

	/** running → ready (terminal): publish the instrumental, free the slot, reconcile playback. */
	complete(msg: Complete): void {
		const job = this.#d.jobs.byId(msg.jobId);
		if (!this.#h.owns(job, msg) || job.status !== 'running') return this.#h.settlement.dropCancelled(msg, job); // stale

		// Verifying spawns ffmpeg and decodes the whole file, so it gates completion ASYNCHRONOUSLY and
		// re-checks staleness on entry — the reaper can fail this job while the probe is still decoding.
		const reported = msg.artifacts?.stems?.instrumental;
		if (publishesInstrumental(job.jobType) && !reported && !msg.mediaUri) {
			// A completion that names no instrumental anywhere is not one: readying it would derive a key for a
			// file nobody wrote, and the TV would 404 on a "ready" song. Retryable, like any worker fault.
			this.#h.onFailed({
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
			const leaseExpiresAt = progressDeadline(now + LOUDNESS_PROBE_TIMEOUT_MS, this.#h.config);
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
	#refuseSilentInstrumental(msg: Complete, ref: string): void {
		const job = this.#d.jobs.byId(msg.jobId);
		// Cancelled while its instrumental was checked: its files are named nowhere, as at `complete` (#4784).
		if (!this.#h.owns(job, msg) || job.status !== 'running') return this.#h.settlement.dropCancelled(msg, job);
		this.#h.unservableSince.delete(msg.jobId);
		this.#h.unknownTo.delete(msg.jobId);
		this.#d.registry.releaseSlot(msg.workerId, laneOf(job.jobType));
		this.#h.trails.delete(msg.jobId);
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
		if (reSeparates(job.jobType)) this.#h.settlement.retireOwnOutput(msg, job.mediaId);
		reportTerminalFailure(updated, 'worker', this.#h.failureSinks());
	}

	/** Retryable, like a completion that names no instrumental: a partial write, the wrong volume or an eviction race
	 *  is a worker fault a new attempt can fix, and the song keeps whatever it had until one does. */
	#refuseMissingStems(msg: Complete): void {
		const job = this.#d.jobs.byId(msg.jobId);
		if (!this.#h.owns(job, msg) || job.status !== 'running') return this.#h.settlement.dropCancelled(msg, job); // as above (#4784)
		console.warn(
			`[core] refused a completion for media ${job.mediaId}: core cannot find a stem the worker reported ` +
				`within ${PRESENT_BOUND_MS} ms, so it is not published as ready.`
		);
		this.#h.onFailed({
			type: 'job:failed',
			workerId: msg.workerId,
			jobId: msg.jobId,
			lease: msg.lease,
			error: 'the worker reported stems core cannot find',
			retryable: true
		});
	}

	/** The completion body proper, reached once the reported instrumental is not measurably silent. */
	#completeVerified(msg: Complete): void {
		const job = this.#d.jobs.byId(msg.jobId);
		// Stale: cancelled (or reaped) while its instrumental was checked, so its files go, as at `complete` (#4784).
		if (!this.#h.owns(job, msg) || job.status !== 'running') return this.#h.settlement.dropCancelled(msg, job);
		this.#h.unservableSince.delete(msg.jobId); // terminal — prune any stale unservable tracking
		// MUST precede `complete`, which seals the attempt row; a sealed row is never written again.
		this.#d.attempts?.reportFacts(msg.jobId, {
			...resolvedFacts(msg.facts, job.jobType),
			stages: attemptStagesJson(msg.stages),
			selection: msg.selection ? JSON.stringify(msg.selection) : undefined,
			// The worker sends its trail on completion AND streams it as `job:state`; prefer the streamed one,
			// which survives a worker that died before reporting. Same storage reasoning as `stages`: one JSON
			// column, read whole to explain one attempt, never queried inside.
			trail: this.#h.trailJson(msg.jobId, msg.trail)
		});
		this.#h.trails.delete(msg.jobId);
		this.#h.unknownTo.delete(msg.jobId);
		// What THIS job ran with on its worker, so a Mac's melband is ranked as melband and queues no tied upgrade (#4060).
		const settings = this.#h.ranWith(job);
		this.#h.sentPair.delete(job.id);
		// Evicted meanwhile (#4029), as in `Settlement`'s swap: publishing would call an unmade song made, so its files are lost output.
		const remakes = reSeparates(job.jobType) || job.jobType === 'align-remake';
		const gone = remakes && !this.#d.mediaById.get(job.mediaId)?.instrumentalRef;
		const hold = !gone && reSeparates(job.jobType) && this.#h.settlement.playingMediaId() === job.mediaId;
		const updated = hold
			? this.#d.jobs.completeHeld(msg.jobId, JSON.stringify(msg), this.#d.now())
			: this.#d.jobs.complete(msg.jobId, this.#d.now());
		if (hold) this.#h.settlement.hold(job, msg);
		else if (gone) {
			this.#h.settlement.retireOwnOutput(msg, job.mediaId);
			this.#h.settlement.retireOwnLyrics(msg, job.mediaId);
		} else this.apply(job, msg, settings);
		cleanJobWork(msg.jobId);
		// Follow-ups enqueue AFTER cleanJobWork, so each gets its own scratch dir.
		for (const next of followUps(job.jobType, settings)) {
			// No upgrade that nothing connected can run: it would sit queued on a ready song, which the log and the
			// library then show as still being made (#6071). It waits for a worker that can (`queueMissedUpgrades`).
			if (next === 'stems-upgrade') {
				const upgrade: Job = { ...job, jobType: next, pinWorkerId: null };
				if (!this.#h.canTake(upgrade)) {
					this.#missedUpgrades.set(job.mediaId, upgrade);
					continue;
				}
			}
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
		this.#h.emitStatus(updated);
		if (!hold && !gone) this.#d.onMediaReady?.(job.mediaId);
		this.#h.dispatch();
	}

	/** What a completion changes on its song, persisted; a re-separation's replaced or lost files are retired. */
	apply(
		job: Job,
		msg: Complete,
		/** The job's own (`settingsOn`): pinned and Mac pairs already applied. */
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
				// An upgrade keeps the first pass's vocals: lyric timing and ASR measured worse on Kim's (#6015 gate),
				// so every later re-time aligns on them. Its own vocals file is retired below.
				if (job.jobType !== 'stems-upgrade')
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
		this.#h.settlement.retire(job.mediaId, replaced);
		if (lost || job.jobType === 'stems-upgrade') this.#h.settlement.retireOwnOutput(msg, job.mediaId);
		// Not held for the turn: the TV reads a lyrics document whole, once, and swaps a changed one in at a gap.
		const doomed = staleLyrics;
		if (doomed.length > 0) void queueSidecarTask(job.mediaId, async () => this.#d.deleteRefs?.(doomed));
	}

	/** A `shift` completion (#4514): its keys join the song's, only if made from the instrumental it plays now. A key
	 *  made again displaces its old files, and a result made from stems since replaced is retired whole. */
	#applyKeys(job: Job, msg: Complete): void {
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
		if (!applied) return this.#h.settlement.retireOwnOutput(msg, job.mediaId);
		this.#d.persistMedia?.(job.mediaId);
		this.#h.settlement.retire(job.mediaId, displaced);
		this.#h.settlement.retireOwnOutput(msg, job.mediaId); // anything it reported and the song does not name
		this.#d.onKeysMade?.(job.mediaId);
	}
}
