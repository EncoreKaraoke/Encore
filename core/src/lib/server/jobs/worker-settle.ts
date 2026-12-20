// The hub's settle path: stem and lyrics files a re-separation replaced or lost, deleted once their song is out of its
// turn, and re-separations held while their song played, swapped in when the turn ends. Split from worker-hub.ts
// (#5852); the hub owns one `Settlement` and calls in.

import type { WorkerMessage, Media, Job } from '../../contract';
import { isTerminalJob } from '../../contract';
import { toRelativeKey, stemOutputTag, stemTagOf, lyricsTagOf } from '../media/paths';
import { queueSidecarTask } from '../media/sidecar';
import { isShiftTagOf, liveMadeKeyRefsOf } from '../media/made-keys';
import type { JobRepository } from './repository';
import { reSeparates, inTurn } from './dispatch';

/** The stem files a song names now, the keys made from them included (#4514). */
export function stemRefsOf(m: Media | undefined): string[] {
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
export const LYRICS_DIR = 'derived/lyrics/';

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

/** What the settle path reads of the hub's deps; `WorkerHubDeps` satisfies it, so it is passed whole. */
export interface SettlementDeps {
	jobs: Pick<JobRepository, 'listHeld' | 'byId' | 'release' | 'findLive'>;
	mediaById: Map<string, Media>;
	queueEntries: () => readonly { id?: string; status: string; mediaId: string }[];
	currentEntryId?: () => string | null;
	deleteRefs?: (refs: string[]) => void | Promise<void>;
}

/** Applies a held completion once its song is out of its turn: the hub's completion body, then its media-ready sink. */
export type ApplyHeld = (job: Job, msg: Extract<WorkerMessage, { type: 'job:complete' }>) => void;

export class Settlement {
	#d: SettlementDeps;
	#applyHeld: ApplyHeld;
	/** Stem files a re-separation replaced or lost, by song, deleted once the song is out of its turn (`settle`). */
	#stale = new Map<string, Set<string>>();
	/** Re-separations that finished while their song was playing: the TV reloads a changed src from 0, so the new
	 *  stems go in when the turn ends. Mirrored in `held_completions` (`jobs.hold`), so a restart keeps it (#1317). */
	#held: { job: Job; msg: Extract<WorkerMessage, { type: 'job:complete' }> }[] = [];
	constructor(deps: SettlementDeps, applyHeld: ApplyHeld) {
		this.#d = deps;
		this.#applyHeld = applyHeld;
	}

	/** A re-separation that finished while its song plays, swapped in by `settle` when the turn ends. */
	hold(job: Job, msg: Extract<WorkerMessage, { type: 'job:complete' }>): void {
		this.#held.push({ job, msg });
	}

	/** A completion for a re-separation that was cancelled (song deleted or evicted, or the job superseded, which
	 *  deletes its row) is ignored, but the files it wrote are named nowhere: they go. */
	dropCancelled(msg: Extract<WorkerMessage, { type: 'job:complete' }>, job: Job | null): void {
		// A job that is still live, or finished, may be another worker's under the same names.
		const remakes = job && (reSeparates(job.jobType) || job.jobType === 'align-remake' || job.jobType === 'shift');
		if (job && (job.status === 'ready' || !isTerminalJob(job.status) || !remakes)) return;
		this.retireOwnOutput(msg, job?.mediaId);
		this.retireOwnLyrics(msg, job?.mediaId);
	}

	/** A completion's own lyrics documents that its song does not name, retired (`retire`). */
	retireOwnLyrics(msg: Extract<WorkerMessage, { type: 'job:complete' }>, mediaId?: string): void {
		// Deduped: the lyrics `uri` is also one of its candidates.
		const refs = [...new Set(reportedLyricsRefs(msg))];
		for (const own of ownStemOutput(refs, msg.jobId, mediaId, [LYRICS_DIR, lyricsTagOf])) {
			const m = this.#d.mediaById.get(own.mediaId);
			const named = [m?.lyricsRef, m?.lyricsOverrideRef, ...(m?.lyricsCandidates ?? []).map((c) => c.ref)];
			if (!named.includes(own.ref)) this.retire(own.mediaId, [own.ref]);
		}
	}

	/** A completion's own files that its song does not name, retired (`retire`). */
	retireOwnOutput(msg: Extract<WorkerMessage, { type: 'job:complete' }>, mediaId?: string): void {
		for (const own of ownStemOutput(reportedStemRefs(msg), msg.jobId, mediaId)) {
			if (!stemRefsOf(this.#d.mediaById.get(own.mediaId)).includes(own.ref)) this.retire(own.mediaId, [own.ref]);
		}
	}

	/** Deletes `refs` once their song is out of its turn: a TV streams a file by range requests while it plays, and
	 *  preloads it on deck. Each delete is queued behind the song's sidecar write, so `meta/` never names a deleted file. */
	retire(mediaId: string, refs: string[]): void {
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
		for (const [mediaId, refs] of byMedia) this.retire(mediaId, [...refs]);
	}

	/** Every tick and on every retire: swap in what was held while its song played, then delete what no song in
	 *  its turn still needs. */
	settle(): void {
		const playing = this.playingMediaId();
		const held = this.#held;
		this.#held = held.filter((h) => h.job.mediaId === playing);
		for (const h of held) if (h.job.mediaId !== playing) this.#swapHeld(h.job, h.msg);
		this.#deleteStale();
	}

	playingMediaId(): string | undefined {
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
		if (!this.#d.mediaById.get(job.mediaId)?.instrumentalRef) return this.retireOwnOutput(msg, job.mediaId);
		this.#applyHeld(job, msg);
	}
}
