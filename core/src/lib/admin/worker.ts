// A-08 Worker detail's pure parts: whether turning a job off here leaves the box without it (R4B-02's confirm), and
// the offline banner's clock. Pure, so the unit tests pin them without a page.
import {
	ASR_MODELS,
	SEPARATOR_ENGINES,
	type ModelInfo,
	type SeparatorEngineId,
	type WorkerCatalogue
} from '$lib/contract';
import type { JobType, Worker } from '$lib/contract/state';

const ARCH: Record<string, string> = { aarch64: 'arm64', arm64: 'arm64', x86_64: 'x86-64', amd64: 'x86-64' };

/** A-08's sub from the worker's platform string, as OS and arch: "Linux-5.10…-aarch64-with-glibc2.41 aarch64" reads
 *  "Linux · arm64" (#5202). A short string (no `-` release part) or one it can't split reads as itself. */
export function machineLine(platform: string): string {
	if (!platform.includes('-')) return platform;
	const os = platform.split('-')[0] ?? '';
	const arch = platform.trim().split(/\s+/).at(-1)?.toLowerCase() ?? '';
	return os && ARCH[arch] ? `${os} · ${ARCH[arch]}` : platform;
}

/** True when `id` is online and does `job`, and no other worker takes it: turning it off blocks new songs. A worker
 *  with a problem (its model missing) is online but takes nothing, as the prototype's `takes()` reads it. */
export function lastOnlineFor(workers: readonly Worker[], id: string, job: JobType): boolean {
	const me = workers.find((w) => w.id === id);
	if (!me || me.status === 'offline' || !me.does[job]) return false;
	const takes = (w: Worker) => (w.status === 'working' || w.status === 'idle') && w.does[job];
	return !workers.some((w) => w.id !== id && takes(w));
}

/** The job type a running job is one of: every `align*` kind is Timing, `fetch` Downloading, the rest Splitting. */
export const jobTypeOf = (kind: string): JobType =>
	kind.startsWith('align') ? 'align' : kind === 'fetch' ? 'fetch' : 'stems';

/** "22:05" for the banner's "Offline since …", in the admin's own clock. */
export const clockOf = (iso: string, locale?: string): string =>
	new Date(iso).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', hour12: false });

/** One pickable stems pair: a built-in, live-selectable engine and model (the profile takes only those). */
export interface StemOption {
	engine: SeparatorEngineId;
	model: string;
	label: string;
	/** True when the worker's catalogue says its weights aren't on it: listed, not pickable ("Not on this worker"). */
	missing: boolean;
}

/** Every live-selectable stems pair, by rank. A connected worker's catalogue decides which it has; with no stems list
 *  (offline, or none reported) every one is offered, and the server checks the save against its capabilities. */
export function stemOptions(catalogue: WorkerCatalogue | null): StemOption[] {
	const listed = catalogue?.stems.length ? catalogue.stems : null;
	const has = (model: string) => !listed || listed.some((m) => m.id === model && m.downloaded);
	return SEPARATOR_ENGINES.filter((e) => e.liveSelectable)
		.flatMap((e) => e.models.map((m) => ({ engine: e.id, model: m.id, label: m.label, rank: m.rank })))
		.sort((a, b) => a.rank - b.rank)
		.map(({ engine, model, label }) => ({ engine, model, label, missing: !has(model) }));
}

/** A-08 §4's slider steps (#4993): a step whose model the worker's catalogue lists but hasn't downloaded calls
 *  `refuse` and rejects, so the thumb goes back and nothing is sent. With no list for `kind` (offline, or none
 *  reported) it saves, as `stemOptions` offers every model then and the server checks the save. */
export async function saveStep(
	catalogue: WorkerCatalogue | null,
	kind: 'stems' | 'asr',
	model: string,
	save: () => Promise<unknown>,
	refuse: () => void
): Promise<unknown> {
	const list = catalogue?.[kind];
	if (!list?.length || list.some((m) => m.id === model && m.downloaded)) return save();
	refuse();
	throw new Error('model_missing');
}

/** A-08 §4's three stems steps, Faster to Better. */
export const STEM_STEPS: readonly { engine: SeparatorEngineId; model: string }[] = [
	{ engine: 'demucs', model: 'htdemucs' },
	{ engine: 'demucs', model: 'htdemucs_ft' },
	{ engine: 'roformer', model: 'bs-roformer-1297' }
];

/** The slider's step for a model, or -1 for a hand-picked one that is on no step ("Custom"). */
export const stepOf = (model: string): number => STEM_STEPS.findIndex((s) => s.model === model);

/** Where the thumb sits for a model on no step: the last step ranked at or below it, as the prototype's `slider()`;
 *  Faster when nothing ranks it (#5202). */
export function nearestStep(
	steps: readonly string[],
	model: string,
	rankOf: (id: string) => number | undefined
): number {
	const rank = rankOf(model);
	if (rank === undefined) return 0;
	return steps.reduce((at, id, i) => ((rankOf(id) ?? Infinity) <= rank ? i : at), 0);
}

/** A built-in separator model's rank, for {@link nearestStep}. */
export const stemRank = (model: string): number | undefined =>
	SEPARATOR_ENGINES.flatMap((e) => e.models).find((m) => m.id === model)?.rank;

/** The Whisper reader's five steps, Faster to Better (ASR_MODELS' order). */
export const ASR_STEPS: readonly string[] = ASR_MODELS.map((m) => m.id);

/** A step's word for an `n`-step slider: Faster below the middle, Balanced on it, Better above. */
export function stepWord(i: number, n: number, words: { faster: string; balanced: string; better: string }): string {
	const mid = (n - 1) / 2;
	return i < mid ? words.faster : i > mid ? words.better : words.balanced;
}

/** A-08 §5: the models that run slowly without a GPU, tagged "Slow on CPU" on a CPU worker. */
const SLOW_ON_CPU = new Set(['medium', 'large-v3', 'bs-roformer-1297', 'melband-kim-vocal-2']);
export const slowOnCpu = (worker: Pick<Worker, 'device'>, model: string): boolean =>
	worker.device.kind === 'cpu' && SLOW_ON_CPU.has(model);

/** A-08 §5 "Too big for the GPU": the model's memory need and the GPU's, when the first is larger; else null. */
export function tooBigFor(
	worker: Pick<Worker, 'device'>,
	info: Pick<ModelInfo, 'memGb'> | undefined
): { need: number; have: number } | null {
	const have = worker.device.kind === 'gpu' ? worker.device.gpuMemGb : undefined;
	return info?.memGb && have && info.memGb > have ? { need: info.memGb, have } : null;
}
