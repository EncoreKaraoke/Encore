// Only reported models are pickable (D-15 B2, B4): a stems, aligner or speech-to-text pick a worker never said it can
// run is refused rather than saved to sit unservable.
import { getEngine, type ModelProfile } from '../../contract';
import type { SavedModels } from './saved-workers';
import { isWorkerModel, modelCapability } from './dispatch';

/** The capability a worker reports when it can run this engine+model: the model's own token for a model a worker
 *  announced, the engine's otherwise (dispatch routes by the same rule, `requiredCapability`). */
function stemsCapability(engine: string, model: string): string | null {
	return isWorkerModel(model) ? modelCapability(model) : (getEngine(engine)?.capability ?? null);
}

const PAIRS = [
	['engine', 'model'],
	['upgradeEngine', 'upgradeModel']
] as const;

/**
 * The first stems pick in `next` that changed from `prev` and that no worker in `reported` can run, as `stems.model` or
 * `stems.upgradeModel`, or null. `reported` is each worker's capability list: every connected worker for the profile,
 * the one worker for its overrides. An unchanged pick is never refused, so a worker leaving does not lock the form.
 */
export function unreportedStems(
	prev: ModelProfile['stems'],
	next: ModelProfile['stems'],
	reported: readonly (readonly string[])[]
): string | null {
	for (const [engineKey, modelKey] of PAIRS) {
		if (prev[engineKey] === next[engineKey] && prev[modelKey] === next[modelKey]) continue;
		const cap = stemsCapability(next[engineKey], next[modelKey]);
		if (!cap || !reported.some((caps) => caps.includes(cap))) return `stems.${modelKey}`;
	}
	return null;
}

/** The same rule for the aligning picks, against each worker's catalogue ids (`worker:catalogue`, B4): the first
 *  changed one no worker in `reported` listed, as `align.aligner` or `align.asrModel`, or null. */
export function unreportedAlign(
	prev: ModelProfile['align'],
	next: ModelProfile['align'],
	reported: readonly SavedModels[]
): string | null {
	if (prev.aligner !== next.aligner && !reported.some((m) => m.aligners.includes(next.aligner))) return 'align.aligner';
	if (prev.asrModel !== next.asrModel && !reported.some((m) => m.asr.includes(next.asrModel))) return 'align.asrModel';
	return null;
}
