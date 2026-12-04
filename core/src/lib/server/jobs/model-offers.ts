// Only reported models are pickable (D-15 B2, B3): a stems pick a worker never said it can run is refused rather than
// saved to sit unservable. The align and speech-to-text half needs B4's full catalogue and is ENC-API-082's.
import { getEngine, type ModelProfile } from '../../contract';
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
