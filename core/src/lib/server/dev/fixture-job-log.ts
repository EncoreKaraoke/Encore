// A-23 and A-24's fixture job log (#2099): the prototype's own (prototypes/app/shared/admin-data.js:116-232), ported
// step for step so its seeded numbers come out the same. tests/unit/server/fixture-job-log.test.ts runs the prototype
// and compares every row. Only the fixture door's metrics answer (fixture-metrics.ts) reads it.
import type { JobAttempt, JobType } from '$lib/contract';
import type { Moment } from './fixture-registry';
import { fixtureSongs } from './fixture-library';

/** admin-data.js `NOW`: the theo moment, 22:05 on 2 Dec 2026 in the box's time zone. */
export const PROTO_NOW = new Date(2026, 11, 2, 22, 5).getTime();
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/** party.js `night`: the admin prototype shows one of these, else theo. */
const NIGHT: readonly Moment[] = ['doors', 'arrive', 'theo', 'jo', 'duet', 'late', 'finale'];
type Reason = 'rate-limited' | 'removed' | 'out-of-memory' | 'worker-lost' | 'hung' | 'silent';
/** party.js `failures`: Kai's Livin' on a Prayer, after the duet. */
const FAILURES: { moment: Moment; who: string; song: string; reason: Reason; worker: string }[] = [
	{ moment: 'duet', who: 'kai', song: 'livin-prayer', reason: 'out-of-memory', worker: 'stage-gpu' }
];
/** The names of the singers the log's jobs were made for (party.js `people`), and of its workers (admin-data.js). */
export const LOG_NAMES: Record<string, string> = {
	kai: 'Kai',
	'stage-gpu': 'Stage GPU',
	'kitchen-laptop': 'Kitchen laptop',
	'old-mini': 'Old mini'
};
/** party.js songs whose `ready` is 'cant' with a `failed`: Bohemian Rhapsody. */
const SONG_FAILED: Record<string, { reason: Reason; worker: string }> = {
	bohemian: { reason: 'out-of-memory', worker: 'stage-gpu' }
};
/** party.js `moments[id].making` (all stems jobs, so each has its download row). */
const MAKING: Partial<Record<Moment, { song: string; for: string }[]>> = {
	theo: [{ song: 'livin-prayer', for: 'kai' }],
	jo: [{ song: 'livin-prayer', for: 'kai' }],
	duet: [{ song: 'livin-prayer', for: 'kai' }]
};
const ERR: Record<Reason, string> = {
	'rate-limited': 'ERROR: [youtube] HTTP Error 429: Too Many Requests',
	removed: 'ERROR: [youtube] Video unavailable. This video has been removed by the uploader',
	'out-of-memory': 'CUDA out of memory. Tried to allocate 1.46 GiB (GPU 0; 11.76 GiB total capacity)',
	'worker-lost': 'worker died: lease expired after 30 s without progress',
	hung: 'Stopped: no progress for 10 min',
	silent: 'digital silence in the vocals stem'
};
/** Seconds of work per second of song, by device and model. */
const RT: Record<'gpu' | 'cpu', Record<string, number>> = {
	gpu: { htdemucs: 0.05, htdemucs_ft: 0.13, 'bs-roformer-1297': 0.3, align: 0.09 },
	cpu: { htdemucs: 0.85, htdemucs_ft: 2.6, 'bs-roformer-1297': 4.8, align: 0.32 }
};
const DEV: Record<string, 'gpu' | 'cpu'> = { 'stage-gpu': 'gpu', 'kitchen-laptop': 'cpu', 'old-mini': 'cpu' };
type Profile = Pick<
	JobAttempt,
	| 'demucsJobs'
	| 'vadThreads'
	| 'emissionThreads'
	| 'asrCompute'
	| 'warmSeparator'
	| 'asrThreads'
	| 'asrBatch'
	| 'asrEngine'
	| 'cohereBatch'
	| 'warmup'
	| 'handSet'
	| 'profile'
>;
/** Each worker's hello profile, which the prototype has no column for (A-24's settings line): the GPU picked it all,
 *  the laptop's owner set demucs's jobs and whisper's batch by hand and it skipped its warm-up (too little free RAM),
 *  and the old mini is too old to say. */
const PROFILES: Record<string, Profile> = {
	'stage-gpu': {
		demucsJobs: 1,
		vadThreads: 8,
		emissionThreads: null,
		asrCompute: 'float16',
		warmSeparator: true,
		asrThreads: 4,
		asrBatch: 8,
		asrEngine: 'whisper',
		cohereBatch: 1,
		warmup: true,
		handSet: '',
		profile: 'cuda-rtx3080'
	},
	'kitchen-laptop': {
		demucsJobs: 2,
		vadThreads: 4,
		emissionThreads: 8,
		asrCompute: 'int8',
		warmSeparator: false,
		asrThreads: 4,
		asrBatch: 4,
		asrEngine: 'whisper',
		cohereBatch: 8,
		warmup: false,
		handSet: 'demucsJobs,asrBatch',
		profile: 'cpu-8c+manual'
	},
	'old-mini': {
		demucsJobs: null,
		vadThreads: null,
		emissionThreads: null,
		asrCompute: null,
		warmSeparator: null,
		asrThreads: null,
		asrBatch: null,
		asrEngine: null,
		cohereBatch: null,
		warmup: null,
		handSet: null,
		profile: null
	}
};

/** One attempt, and the singer it was made for (`by`, A-24's failure sentence). */
export type FixtureAttempt = JobAttempt & { by: string | null };
interface Proc {
	id: string;
	mediaId: string;
	audioSec: number;
	by: string | null;
}
interface StepOpts {
	fail?: Reason;
	fails?: Reason[];
	moveTo?: string;
}

/** The moment the admin prototype shows for `at`. shortcut: the stress and crowd moments get theo's log, where the
 *  prototype adds their songs to its own; port party.js's extra songs if an admin pair ever opens one. */
export const adminMoment = (at: Moment): Moment => (NIGHT.includes(at) ? at : 'theo');

/** The job log at `at`, oldest first, on the prototype's clock (`PROTO_NOW`). */
export function protoJobLog(at: Moment): FixtureAttempt[] {
	const moment = adminMoment(at);
	const mi = NIGHT.indexOf(moment);
	const songs = fixtureSongs(moment);
	const ready = songs.filter((s) => s.state === 'ready').map((s) => s.id);
	const lenOf = new Map(songs.map((s) => [s.id, s.durationSec]));
	let seed = 7;
	const rnd = () => {
		seed = (seed * 16807) % 2147483647;
		return (seed - 1) / 2147483646;
	};
	const pick = <T>(list: T[]): T => list[Math.floor(rnd() * list.length)]!;
	const between = (a: number, b: number) => a + rnd() * (b - a);
	const attempts: FixtureAttempt[] = [];
	let nextId = 1;

	function step(proc: Proc, type: JobType, t: number, wid: string, opts: StepOpts): number | null {
		for (let n = 1; n <= 3; n++) {
			const wait = rnd() < 0.15 ? between(30, 90) : between(1, 14);
			const dev = DEV[wid]!;
			const model =
				type === 'stems' ? (wid === 'stage-gpu' && t > PROTO_NOW - 10 * DAY ? 'htdemucs_ft' : 'htdemucs') : null;
			const asr = type === 'align' ? (wid === 'stage-gpu' && t > PROTO_NOW - 10 * DAY ? 'medium' : 'base') : null;
			let work: number;
			let stages: { stage: string; ms: number }[];
			if (type === 'fetch') {
				work = between(5, 22);
				stages = [
					{ stage: 'download', ms: work * 780 },
					{ stage: 'identify', ms: work * 220 }
				];
			} else if (type === 'stems') {
				work = proc.audioSec * RT[dev][model!]! * between(0.85, 1.2) + 4;
				stages = [
					{ stage: 'decode', ms: 1800 },
					{ stage: 'separate', ms: (work - 4) * 1000 },
					{ stage: 'probe_silence', ms: 600 },
					{ stage: 'measure_profile', ms: 1100 },
					{ stage: 'publish', ms: 500 }
				];
			} else {
				work = proc.audioSec * RT[dev].align! * between(0.8, 1.3) + 3;
				const asrUsed = rnd() < 0.25;
				stages = [
					{ stage: 'find_text', ms: 2200 },
					{ stage: 'time_text', ms: (work - 3) * (asrUsed ? 450 : 1000) }
				];
				if (asrUsed) stages.push({ stage: 'transcribe', ms: (work - 3) * 550 });
				stages.push({ stage: 'publish', ms: 800 });
			}
			// A scripted story fails each try as `fails` says, or its first try as `fail`; a random failure is one a retry
			// fixes, so a ready song never ends on a failed run.
			let fail: Reason | null = opts.fails
				? (opts.fails[n - 1] ?? null)
				: opts.fail && n === 1
					? opts.fail
					: rnd() < 0.025
						? pick<Reason>(type === 'fetch' ? ['rate-limited'] : ['worker-lost', 'hung'])
						: null;
			if (fail === 'out-of-memory' && dev !== 'gpu') fail = null;
			const assigned = t + wait * 1000;
			const started = assigned + 400;
			const finished = started + (fail ? work * between(0.2, 0.7) : work) * 1000;
			attempts.push({
				id: `att-${nextId++}`,
				jobId: `${proc.id}-${type}`,
				mediaId: proc.mediaId,
				processingId: proc.id,
				jobType: type,
				attempt: n,
				workerId: wid,
				enqueuedAt: t,
				assignedAt: assigned,
				startedAt: started,
				finishedAt: finished,
				outcome: fail ? (fail === 'worker-lost' ? 'abandoned' : 'failed') : 'ready',
				error: fail ? ERR[fail] : null,
				engine: model ? 'demucs' : null,
				model,
				backend: type === 'stems' ? 'torch' : null,
				device: dev === 'gpu' ? 'cuda' : 'cpu',
				threads: dev === 'gpu' ? 8 : wid === 'kitchen-laptop' ? 8 : 4,
				concurrency: 1,
				asrModel: asr,
				syncMode: type === 'align' ? 'forced' : null,
				aligner: type === 'align' ? 'HUBERT_ASR_LARGE' : null,
				audioSec: proc.audioSec,
				stages: JSON.stringify(stages),
				selection: null,
				trail: null,
				lyricsNote: null,
				...PROFILES[wid]!,
				by: proc.by
			});
			if (!fail) return finished;
			if (fail === 'removed' || fail === 'silent') return null;
			t = finished;
			if (fail === 'out-of-memory' || (opts.fails && opts.moveTo)) wid = opts.moveTo ?? 'kitchen-laptop';
		}
		return null;
	}

	const newProc = (mediaId: string, by: string | null): Proc => ({
		id: `proc-${nextId}`,
		mediaId,
		audioSec: lenOf.get(mediaId)!,
		by
	});
	function process(
		mediaId: string,
		t: number,
		opts: { by?: string; fetchFail?: Reason; stemsOn?: string; stemsFails?: Reason[]; moveTo?: string } = {}
	): void {
		const proc = newProc(mediaId, opts.by ?? null);
		const oldMiniUp = t < PROTO_NOW - 2.2 * HOUR;
		const f = step(proc, 'fetch', t, rnd() < 0.6 ? 'stage-gpu' : 'kitchen-laptop', { fail: opts.fetchFail });
		if (f === null) return;
		const s = step(proc, 'stems', f + 200, opts.stemsOn ?? (rnd() < 0.75 ? 'stage-gpu' : 'kitchen-laptop'), {
			fails: opts.stemsFails,
			moveTo: opts.moveTo
		});
		if (s === null) return;
		const r = rnd();
		step(proc, 'align', s + 200, r < 0.5 ? 'stage-gpu' : r < 0.85 || !oldMiniUp ? 'kitchen-laptop' : 'old-mini', {});
	}

	// Songs picked per day, newest first; party nights are busy.
	const perDay = [12, 3, 0, 2, 14, 9, 2, 0, 1, 0, 11, 8, 0, 0, 2, 1, 0, 13, 7, 0, 1, 0, 0, 9, 10, 2, 0, 0, 3, 0];
	for (let d = perDay.length - 1; d >= 0; d--) {
		const start = PROTO_NOW - d * DAY - (d === 0 ? 3 * HOUR : 5 * HOUR);
		for (let i = 0; i < perDay[d]!; i++) {
			const t = start + i * between(6, 14) * MIN;
			if (t > PROTO_NOW - 20 * MIN) break;
			process(pick(ready), t);
		}
	}
	// The scripted stories: a song that can't be made failed this afternoon, then hung twice; and each failure of the
	// night that has happened by this moment, for the singer who picked it.
	for (const s of songs) {
		const f = SONG_FAILED[s.id];
		if (f)
			process(s.id, PROTO_NOW - 4 * HOUR - 10 * MIN, {
				stemsOn: f.worker,
				stemsFails: [f.reason, 'hung', 'hung'],
				moveTo: 'kitchen-laptop'
			});
	}
	FAILURES.filter((f) => NIGHT.indexOf(f.moment) < mi).forEach((f, i) =>
		process(f.song, PROTO_NOW - 6 * MIN - i * MIN, {
			by: f.who,
			stemsOn: f.worker,
			stemsFails: [f.reason, 'hung', 'hung'],
			moveTo: 'kitchen-laptop'
		})
	);
	if (lenOf.has('zombie')) process('zombie', PROTO_NOW - 3 * DAY, { fetchFail: 'rate-limited' });
	// A song being made right now already has its download row, so A-24 shows how far it got.
	for (const j of MAKING[moment] ?? []) step(newProc(j.song, j.for), 'fetch', PROTO_NOW - 3 * MIN, 'stage-gpu', {});
	return attempts.sort((a, b) => a.enqueuedAt - b.enqueuedAt);
}
