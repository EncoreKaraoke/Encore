// What a worker says it is and what a job ran on: a hello's profile, a completion's resolved facts and stage times,
// each held to its bounds before it is stored. Split out of `worker-hub.ts` (#5852). See docs/ARCHITECTURE.md §7.

import type { AsrEngine, JobType, WorkerProfile } from '../../contract';
import { ASR_COMPUTE_TYPES, ASR_ENGINES, LYRICS_NOTES, PROFILE_SETTINGS, WORKER_STAGES } from '../../contract';
import type { AttemptFacts } from './attempts-repository';
import { publishesInstrumental } from './dispatch';

/** A device or backend NAME as a worker reports it (`cpu`, `cuda:1`, `torch`, `mlx`): short, and nothing a
 *  path or a hostname could hide in, since it is stored and shown on /metrics verbatim. */
const PROFILE_NAME = /^[a-z0-9][a-z0-9_:.-]{0,31}$/i;
/** A profile LABEL (`cpu-32c`, `cuda-rtx3080+manual`, #5999): a name, plus the one suffix a label can carry. */
const PROFILE_LABEL = /^[a-z0-9][a-z0-9.-]{0,39}(\+manual)?$/;
/** A resolved fact (`htdemucs`, `bs-roformer-1297`, `large-v3`): stored verbatim, so bounded. */
const FACT_MAX = 128;

const isProfileName = (v: unknown): v is string => typeof v === 'string' && PROFILE_NAME.test(v);
export const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 4096;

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
			| 'alignModels'
			| 'demucsJobs'
			| 'concurrency'
			| 'asrCompute'
			| 'asrThreads'
			| 'asrBatch'
			| 'asrEngine'
			| 'cohereBatch'
			| 'warmup'
			| 'warmSeparator'
			| 'handSet'
			| 'profile',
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
	if (isCount(msg.alignModels)) out.alignModels = msg.alignModels;
	if (isCount(msg.demucsJobs)) out.demucsJobs = msg.demucsJobs;
	if (isCount(msg.concurrency)) out.concurrency = msg.concurrency;
	if ((ASR_COMPUTE_TYPES as readonly unknown[]).includes(msg.asrCompute)) out.asrCompute = msg.asrCompute as string;
	if (isCount(msg.asrThreads)) out.asrThreads = msg.asrThreads;
	if (isCount(msg.asrBatch)) out.asrBatch = msg.asrBatch;
	if ((ASR_ENGINES as readonly unknown[]).includes(msg.asrEngine)) out.asrEngine = msg.asrEngine as AsrEngine;
	if (isCount(msg.cohereBatch)) out.cohereBatch = msg.cohereBatch;
	if (typeof msg.warmup === 'boolean') out.warmup = msg.warmup;
	if (typeof msg.warmSeparator === 'boolean') out.warmSeparator = msg.warmSeparator;
	// Known names only, once each and in one order, so the stored list is short and can be shown as is.
	const handSet = msg.handSet;
	if (Array.isArray(handSet) && handSet.length <= 32)
		out.handSet = PROFILE_SETTINGS.filter((name) => handSet.includes(name));
	if (typeof msg.profile === 'string' && PROFILE_LABEL.test(msg.profile)) out.profile = msg.profile;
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
