// The hub's readiness and time-left estimates (`eta.ts`): a fresh pick's make time, each live song's ready-in, a
// running job's time left, and when a separation has run long enough to call hung. Split from worker-hub.ts (#5852);
// the hub owns one `Estimates` and shares its sent-pair map with it.

import type { Job, ProcessSettings } from '../../contract';
import { requiredCapability, separatorFor, type settingsOn } from './dispatch';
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
import type { WorkerHubDeps } from './worker-hub';

/** What the estimates read of the hub's deps; `WorkerHubDeps` satisfies it, so it is passed whole. */
type EstimateDeps = Pick<WorkerHubDeps, 'jobs' | 'attempts' | 'registry' | 'mediaById' | 'now'>;

/** The hub state the estimates share: the pair each stems job was sent, and the hub's settings and line order. */
export interface EstimateHub {
	sentPair: Map<string, Pick<ProcessSettings, 'defaultEngine' | 'defaultModel'>>;
	processSettings: () => ProcessSettings | undefined;
	settingsOn: (
		settings: ProcessSettings | undefined,
		job: Pick<Job, 'jobType' | 'pinEngine' | 'pinModel'>,
		workerId: string | null | undefined
	) => ReturnType<typeof settingsOn>;
	inLineOrder: (jobs: readonly Job[]) => Job[];
}

export class Estimates {
	#d: EstimateDeps;
	#h: EstimateHub;
	/** `makeSecPerAudioSec` per source, at most a minute old: a search runs on every debounced keystroke. */
	#makeRates = new Map<string, { at: number; rate: number }>();
	/** #5160's promise per queued song (`promiseOf`). In memory: a restart requeues everything and promises afresh. */
	#promised = new Map<string, ReadyPromise>();
	constructor(deps: EstimateDeps, hub: EstimateHub) {
		this.#d = deps;
		this.#h = hub;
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
		const sent = job && this.#h.sentPair.get(job.id);
		if (sent) return { engine: sent.defaultEngine, model: sent.defaultModel };
		const settings = this.#h.processSettings();
		const cap = requiredCapability('stems', settings);
		const pairs = this.#d.registry
			.list()
			.filter((w) => w.capabilities.includes(cap))
			.map((w) => separatorFor('stems', this.#h.settingsOn(settings, { jobType: 'stems' }, w.workerId)));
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
			const leftSec = j.status === 'running' ? (j.etaSec ?? this.etaFor(j)) : makeSec(j);
			songs.push({ songId: j.mediaId, leftSec });
		}
		for (const j of this.#h.inLineOrder(this.#d.jobs.listByStatus('queued'))) {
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

	/** Seconds until the SONG is ready (`eta.ts`): the running step from runs on its own engine family and
	 *  model, a later stems step from the room's engine (as the search row's make time), the rest from any. Null
	 *  without a ledger, a length, or history for every step left. */
	etaFor(job: Job): number | null {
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
	hungSec(job: Job): number | null {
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
}
