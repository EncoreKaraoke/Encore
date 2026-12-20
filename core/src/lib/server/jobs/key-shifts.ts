// Keys made ahead (#4514, #5645): which `shift` jobs to file for the keys waiting turns want, and which keys came back
// unmade. Split from worker-hub.ts (#5852); the hub owns one `KeyShifts` and records each `shift` it sends.

import type { Media } from '../../contract';
import { isTerminalJob } from '../../contract';
import { liveMadeKeys } from '../media/made-keys';
import type { JobRepository } from './repository';
import type { WorkerRegistry } from './registry';
import { NO_QUEUE_PRIORITY } from './process';
import { keysWanted, songsWithKeys, type StageKey } from './shift';

/** #5645: how long a song's wanted keys hold still before a `shift` is filed. Checked on the 3 s tick. */
export const KEY_SETTLE_MS = 2_000;

/** What key-making reads of the hub's deps; `WorkerHubDeps` satisfies it, so it is passed whole. */
export interface KeyShiftsDeps {
	jobs: Pick<JobRepository, 'findLive' | 'supersedeForRerun' | 'enqueue'>;
	registry: Pick<WorkerRegistry, 'list'>;
	mediaById: Map<string, Media>;
	queueEntries: () => readonly { id?: string; status: string; mediaId: string; keyShift?: number }[];
	stageKey?: () => StageKey | null;
	now: () => number;
}

export class KeyShifts {
	#d: KeyShiftsDeps;
	/** #5645: per song, the keys its waiting turns want and since when, so a run of ± taps makes one job. */
	#keysSince = new Map<string, { keys: string; at: number }>();
	/** The keys a `shift` was sent, by song and the instrumental it was made from (#4514): a key is asked for once
	 *  per stems, so one a worker failed or left out is shifted live rather than asked for on every tick. */
	#keysTried = new Map<string, Set<number>>();
	constructor(deps: KeyShiftsDeps) {
		this.#d = deps;
	}

	/** #5645: the key a waiting turn is set to was sent to a worker and came back unmade, with nothing still making it. */
	unmade(mediaId: string, key: number): boolean {
		const m = this.#d.mediaById.get(mediaId);
		if (key === 0 || !m || liveMadeKeys(m).some((k) => k.key === key)) return false;
		if (!this.#keysTried.get(`${mediaId}\n${m.instrumentalRef}`)?.has(key)) return false;
		const live = this.#d.jobs.findLive(mediaId, 'shift');
		return !live || isTerminalJob(live.status);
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

	/** The keys a `shift` for `m` was just sent, so each is asked for once per stems. */
	asked(m: Media, keys: readonly number[]): void {
		const at = `${m.id}\n${m.instrumentalRef}`;
		this.#keysTried.set(at, new Set([...(this.#keysTried.get(at) ?? []), ...keys]));
	}
}
