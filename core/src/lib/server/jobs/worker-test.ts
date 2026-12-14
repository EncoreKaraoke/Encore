// D-15 B8 "Test this worker": a short generated sample through every job type the worker has on, one at a time, on
// that worker alone. Its jobs never enter the jobs table and its media never enters the catalog, so nothing it makes
// reaches the library or the line; the files it wrote are deleted when it ends. See docs/SERVER.md#test-this-worker.
import { randomUUID } from 'node:crypto';
import type { MediaStore } from '../media/store';
import { EMPTY_SONG_PROFILE, type Media, type TestResult, type WorkerTest } from '../../contract';
import type { JobType } from '../../contract/state';
import type { JobParams, WorkerCommand, WorkerMessage } from '../../contract/core/events';
import { CAPTION_KINDS, toRelativeKey } from '../media/paths';
import { workerDoes } from './saved-workers';

/** In pipeline order; `stems-upgrade` and the remakes are the same work as these. */
export const TEST_JOBS: readonly JobType[] = ['fetch', 'stems', 'align'];
export const TEST_SAMPLE_SEC = 20;
/** The sample's words, written for it: four lines over its 20 s. */
export const TEST_LYRICS = [
	'Testing one two three',
	'Every song comes through',
	'Sing it back to me',
	'Encore is ready for you'
].join('\n');
/** A step the worker never answers fails at this, so a test cannot hold the worker's slot forever. */
export const TEST_STEP_TIMEOUT_MS = 10 * 60_000;
const PREFIX = 'enc-test-';
/** Where a test's files can land: the sample, and the worker's outputs, all named `enc-test-…`. */
const TEST_DIRS = [
	'test',
	'audio',
	'derived/stems',
	'derived/lyrics',
	'derived/video',
	'derived/visual',
	...CAPTION_KINDS.map((k) => `derived/captions/${k}`)
];

/** At boot: the files of a test a restart cut short. `list` names a store folder's entries, empty when it is absent. */
export function leftoverTestRefs(list: (dir: string) => string[]): string[] {
	return TEST_DIRS.flatMap((dir) =>
		list(dir)
			.filter((n) => n.startsWith(PREFIX))
			.map((n) => `${dir}/${n}`)
	);
}

/** Deletes those leftovers from the store, best effort: the store lists files only, so a test-named folder stays,
 *  and one that cannot go is skipped, so a stray entry never stops core from starting. */
export async function clearLeftoverTests(store: Pick<MediaStore, 'list' | 'delete'>): Promise<string[]> {
	const listed = new Map(await Promise.all(TEST_DIRS.map(async (dir) => [dir, await store.list(dir)] as const)));
	const refs = leftoverTestRefs((dir) => listed.get(dir) ?? []);
	const done = await Promise.allSettled(refs.map((ref) => store.delete(ref)));
	return refs.filter((_, i) => done[i]!.status === 'fulfilled');
}

export interface WorkerTestDeps {
	toWorker: (workerId: string, cmd: WorkerCommand) => void;
	/** The worker's capability tokens, or null when it is not connected. */
	capabilities: (workerId: string) => readonly string[] | null;
	/** The job types the admin turned off on it (D-15 B3). */
	off: (workerId: string) => Parameters<typeof workerDoes>[1];
	/** The job settings dispatch routes by, which name each job's capability; the defaults when absent. */
	settings?: () => Parameters<typeof workerDoes>[2];
	/** True while the worker has a party job assigned or running: a test waits for the room's songs. */
	busy: (workerId: string) => boolean;
	params: (jobType: JobType, media: Media, jobId: string, workerId: string) => JobParams;
	writeRef: (ref: string, bytes: Uint8Array) => Promise<void>;
	deleteRefs: (refs: string[]) => Promise<void>;
	now: () => number;
	stepTimeoutMs?: number;
}

interface Running {
	testId: string;
	workerId: string;
	media: Media;
	todo: JobType[];
	current: { job: JobType; jobId: string; startedAt: number; timer: ReturnType<typeof setTimeout> } | null;
	result: TestResult;
	written: Set<string>;
}

/** A 16-bit mono WAV: a chord and a tune over a beat, so a separator has something to split. Made, not bundled,
 *  so the repo carries no audio file and no licence question. */
export function sampleWav(sec = TEST_SAMPLE_SEC, rate = 16_000): Uint8Array {
	const n = sec * rate;
	const out = new Uint8Array(44 + n * 2);
	const v = new DataView(out.buffer);
	const text = (at: number, s: string) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
	text(0, 'RIFF');
	v.setUint32(4, 36 + n * 2, true);
	text(8, 'WAVEfmt ');
	v.setUint32(16, 16, true);
	v.setUint16(20, 1, true);
	v.setUint16(22, 1, true);
	v.setUint32(24, rate, true);
	v.setUint32(28, rate * 2, true);
	v.setUint16(32, 2, true);
	v.setUint16(34, 16, true);
	text(36, 'data');
	v.setUint32(40, n * 2, true);
	const tune = [440, 494, 523, 587, 659, 587, 523, 494];
	for (let i = 0; i < n; i++) {
		const t = i / rate;
		const chord = [220, 277, 330].reduce((s, f) => s + Math.sin(2 * Math.PI * f * t), 0) / 3;
		const voice = Math.sin(2 * Math.PI * tune[Math.floor(t * 2) % tune.length]! * t);
		const beat = (t * 2) % 1 < 0.05 ? Math.sin(2 * Math.PI * 60 * t) : 0;
		v.setInt16(44 + i * 2, Math.round((0.3 * chord + 0.3 * voice + 0.3 * beat) * 32767 * 0.8), true);
	}
	return out;
}

const baseOf = (ref: string) => ref.slice(ref.lastIndexOf('/') + 1);

export class WorkerTests {
	#d: WorkerTestDeps;
	#byWorker = new Map<string, Running>();
	#done = new Map<string, Running>();

	constructor(deps: WorkerTestDeps) {
		this.#d = deps;
	}

	/** The job types a test of this worker runs: the ones it can do and has on. */
	jobsFor(workerId: string): JobType[] | null {
		const caps = this.#d.capabilities(workerId);
		if (!caps) return null;
		const does = workerDoes(caps, this.#d.off(workerId), this.#d.settings?.());
		return TEST_JOBS.filter((j) => does[j]);
	}

	/** Starts a test, or says why not: the worker is not connected, a test is already running on it, or it is
	 *  making a song for the room. */
	start(workerId: string): { testId: string } | 'offline' | { running: string } | 'busy' {
		const jobs = this.jobsFor(workerId);
		if (!jobs) return 'offline';
		const live = this.#byWorker.get(workerId);
		if (live) return { running: live.testId };
		if (this.#d.busy(workerId)) return 'busy';
		const testId = randomUUID();
		const mediaId = `${PREFIX}${testId}`;
		const sample = `test/${mediaId}.wav`;
		const media: Media = {
			id: mediaId,
			source: 'local',
			sourceRef: sample,
			title: 'Encore test',
			artist: 'Encore',
			durationSec: TEST_SAMPLE_SEC,
			stemStatus: 'none',
			lyricsStatus: 'none',
			// As a host's pasted fix: the align step re-times these words and asks no provider for any.
			lyricsOverrideRef: `derived/lyrics/${mediaId}-manual-word.json`,
			lyricsOverrideText: TEST_LYRICS,
			songProfile: EMPTY_SONG_PROFILE
		};
		const run: Running = {
			testId,
			workerId,
			media,
			todo: jobs,
			current: null,
			result: { steps: [] },
			written: new Set()
		};
		run.written.add(sample);
		this.#byWorker.set(workerId, run);
		// The first step goes once the sample is in the store; a store that refuses it fails every step.
		this.#d.writeRef(sample, sampleWav()).then(
			() => this.#byWorker.get(workerId) === run && this.#next(run),
			() => {
				if (this.#byWorker.get(workerId) !== run) return;
				for (const job of run.todo.splice(0))
					run.result.steps.push({ job, ms: 0, ok: false, error: 'could not write the test sample' });
				this.#end(run);
			}
		);
		return { testId };
	}

	/** Where a test stands, or null for no such test. */
	get(workerId: string, testId: string): WorkerTest | null {
		const run = [this.#byWorker.get(workerId), this.#done.get(testId)].find((r) => r?.testId === testId);
		if (!run || run.workerId !== workerId) return null;
		// Before the sample is in the store no step runs yet, but the test is not over: its first step is the one
		// running, or a read then would say "Passed" with nothing run.
		const live = this.#byWorker.get(workerId) === run;
		const running = run.current?.job ?? (live ? (run.todo[0] ?? null) : null);
		return { testId, running, result: { steps: [...run.result.steps] } };
	}

	/** Takes a worker frame that belongs to a test, so the hub never sees it. False for every other frame. */
	handle(msg: WorkerMessage): boolean {
		if (!('jobId' in msg) || typeof msg.jobId !== 'string' || !msg.jobId.startsWith(PREFIX)) return false;
		const run = this.#byWorker.get(msg.workerId);
		if (!run || run.current?.jobId !== msg.jobId) return true; // a late frame of a finished step
		if (msg.type === 'job:complete') {
			for (const ref of [msg.mediaUri, ...refsOf(msg.artifacts)]) this.#own(run, ref);
			// #5272: a fetch of a local file moves it into the library, so the steps after it read where it published.
			const moved = toRelativeKey(msg.mediaUri);
			if (run.current.job === 'fetch' && moved && run.written.has(moved)) run.media.sourceRef = moved;
			this.#finish(run, true);
		} else if (msg.type === 'job:failed') this.#finish(run, false, msg.error);
		else if (msg.type === 'job:reject') this.#finish(run, false, msg.reason || 'refused');
		return true;
	}

	/** A `job:claim`'s answer for a test id, or null for any other (#5046). A claim names its jobs in `jobIds`, so
	 *  `handle` never takes one, and the hub has no row for an `enc-test-` id: answered `unknown`, the worker stopped
	 *  every step it accepted. The running step is `owned`; a finished one's is `revoked`. */
	claim(workerId: string, jobId: string): 'owned' | 'revoked' | null {
		if (!jobId.startsWith(PREFIX)) return null;
		return this.#byWorker.get(workerId)?.current?.jobId === jobId ? 'owned' : 'revoked';
	}

	/** The worker went away: the running step and every one after it fail now, and the test ends. */
	dropped(workerId: string): void {
		const run = this.#byWorker.get(workerId);
		if (!run) return;
		const error = 'worker disconnected';
		if (run.current) {
			clearTimeout(run.current.timer);
			run.result.steps.push({ job: run.current.job, ms: this.#d.now() - run.current.startedAt, ok: false, error });
			run.current = null;
		}
		for (const job of run.todo.splice(0)) run.result.steps.push({ job, ms: 0, ok: false, error });
		this.#end(run);
	}

	/** Only a file named for this test's own media is deleted, so a worker cannot point core at another song's. */
	#own(run: Running, uri: string | undefined): void {
		const ref = toRelativeKey(uri);
		if (ref && baseOf(ref).startsWith(run.media.id) && !ref.includes('..')) run.written.add(ref);
	}

	#next(run: Running): void {
		const job = run.todo.shift();
		if (!job) return this.#end(run);
		const jobId = `${run.media.id}-${job}`;
		const timer = setTimeout(
			() => this.#finish(run, false, 'timed out'),
			this.#d.stepTimeoutMs ?? TEST_STEP_TIMEOUT_MS
		);
		timer.unref?.();
		run.current = { job, jobId, startedAt: this.#d.now(), timer };
		// No artist or title: a fetch would otherwise guess one from "Encore test" and ask MusicBrainz about it.
		const { artist: _a, track: _t, artistCredit: _c, ...params } = this.#d.params(job, run.media, jobId, run.workerId);
		this.#d.toWorker(run.workerId, {
			type: 'job:assign',
			jobId,
			processingId: run.media.id,
			mediaId: run.media.id,
			jobType: job,
			// Every step reads the sample itself (where a passed fetch put it), so one failed step does not fail the ones
			// after it.
			sourceUri: run.media.sourceRef,
			params
		});
	}

	#finish(run: Running, ok: boolean, error?: string): void {
		const cur = run.current;
		if (!cur) return;
		clearTimeout(cur.timer);
		if (!ok) this.#d.toWorker(run.workerId, { type: 'job:cancel', jobId: cur.jobId, reason: 'test step ended' });
		run.result.steps.push({ job: cur.job, ms: this.#d.now() - cur.startedAt, ok, ...(error ? { error } : {}) });
		run.current = null;
		this.#next(run);
	}

	#end(run: Running): void {
		this.#byWorker.delete(run.workerId);
		this.#done.set(run.testId, run);
		// One finished test per worker is enough to read back; older ones go.
		for (const [id, r] of this.#done) if (r.workerId === run.workerId && id !== run.testId) this.#done.delete(id);
		void this.#d.deleteRefs([...run.written]);
	}
}

function refsOf(a: Extract<WorkerMessage, { type: 'job:complete' }>['artifacts']): (string | undefined)[] {
	if (!a) return [];
	const s = a.stems;
	return [
		s?.instrumental,
		s?.vocals,
		s?.guideMix,
		a.lyrics?.uri,
		...(a.lyrics?.candidates ?? []).map((c) => c.ref),
		a.pitch?.uri,
		a.source?.audio,
		a.video?.uri
	];
}
