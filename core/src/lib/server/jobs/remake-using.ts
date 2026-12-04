// How a remake is asked to run (D-15 B9, `POST /api/admin/library/{mediaId}/remake { using }`), resolved to the pin its
// job carries (`JobPin`). See docs/SERVER.md#managing-the-library.
import { SEPARATOR_ENGINES, isValidSeparator, type SeparatorEngineId } from '../../contract';
import { isWorkerModel } from './dispatch';
import type { WorkerSession } from './registry';
import type { JobPin } from './repository';

/** The engine a stems model id belongs to: a built-in's own, the model zoo's for a model a worker announced. */
function engineOf(model: string): SeparatorEngineId | null {
	const builtIn = SEPARATOR_ENGINES.find((e) => (e.models as readonly { id: string }[]).some((m) => m.id === model));
	if (builtIn) return builtIn.id;
	return isWorkerModel(model) && isValidSeparator('audiosep', model) ? 'audiosep' : null;
}

/** The highest-ranked model of `list` any connected worker reported downloaded, else any it reported; null when none
 *  did (the profile's is used). Ties go to the first worker's. */
function best(workers: readonly WorkerSession[], list: 'stems' | 'aligners'): string | null {
	const all = workers.flatMap((w) => w.catalogue?.[list] ?? []);
	const pick = (rows: typeof all) =>
		rows.reduce<(typeof all)[number] | null>((b, m) => (!b || m.rank > b.rank ? m : b), null);
	const usable = all.filter((m) => list !== 'stems' || engineOf(m.id));
	return (pick(usable.filter((m) => m.downloaded)) ?? pick(usable))?.id ?? null;
}

export type UsingRefusal = { status: 400 | 404; message: string };

/**
 * `using` as the pin a remake's job carries, or why it cannot be. `'default'` (or absent) is the profile's on whichever
 * worker routing picks; `'best'` the highest-ranked model a connected worker reported; `{ workerId }` only that saved
 * worker; `{ engine, model }` that stems pair, for a sound remake.
 */
export function pinFor(
	using: unknown,
	what: 'sound' | 'lyrics',
	d: { workers: readonly WorkerSession[]; isSaved: (workerId: string) => boolean }
): JobPin | UsingRefusal {
	if (using === undefined || using === 'default') return {};
	if (using === 'best') {
		const model = best(d.workers, what === 'sound' ? 'stems' : 'aligners');
		if (!model) return {};
		return what === 'sound' ? { engine: engineOf(model)!, model } : { model };
	}
	if (using && typeof using === 'object' && !Array.isArray(using)) {
		const u = using as Record<string, unknown>;
		if ('workerId' in u && Object.keys(u).length === 1) {
			if (typeof u.workerId !== 'string' || !u.workerId)
				return { status: 400, message: 'workerId must be a worker id' };
			return d.isSaved(u.workerId) ? { workerId: u.workerId } : { status: 404, message: 'no such worker' };
		}
		if ('engine' in u && 'model' in u && Object.keys(u).length === 2) {
			if (what !== 'sound') return { status: 400, message: 'an engine and model remake the sound, not the lyrics' };
			const { engine, model } = u;
			if (typeof engine !== 'string' || typeof model !== 'string' || !isValidSeparator(engine, model))
				return { status: 400, message: 'not a stems engine and model this server knows' };
			return { engine, model };
		}
	}
	return { status: 400, message: "using must be 'default', 'best', { workerId } or { engine, model }" };
}

export const isUsingRefusal = (p: JobPin | UsingRefusal): p is UsingRefusal => 'status' in p;
