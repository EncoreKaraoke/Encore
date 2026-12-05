// A-08 Worker detail's pure parts: whether turning a job off here leaves the box without it (R4B-02's confirm), and
// the offline banner's clock. Pure, so the unit tests pin them without a page.
import { SEPARATOR_ENGINES, type SeparatorEngineId, type WorkerCatalogue } from '$lib/contract';
import type { JobType, Worker } from '$lib/contract/state';

/** True when `id` is online and does `job`, and no other online worker does: turning it off blocks new songs. */
export function lastOnlineFor(workers: readonly Worker[], id: string, job: JobType): boolean {
	const online = (w: Worker) => w.status !== 'offline';
	const me = workers.find((w) => w.id === id);
	if (!me || !online(me) || !me.does[job]) return false;
	return !workers.some((w) => w.id !== id && online(w) && w.does[job]);
}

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

/** A-08 §4's three stems steps, Faster to Better. */
export const STEM_STEPS: readonly { engine: SeparatorEngineId; model: string }[] = [
	{ engine: 'demucs', model: 'htdemucs' },
	{ engine: 'demucs', model: 'htdemucs_ft' },
	{ engine: 'roformer', model: 'bs-roformer-1297' }
];

/** The slider's step for a model, or -1 for a hand-picked one that is on no step ("Custom"). */
export const stepOf = (model: string): number => STEM_STEPS.findIndex((s) => s.model === model);
