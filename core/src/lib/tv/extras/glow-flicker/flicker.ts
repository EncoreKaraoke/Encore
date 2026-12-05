// D-48 `glow-flicker` (04 §12.1, TVS-10b, ENC-TVX-102): the tube flicker, loaded only while the box has the extra on
// (`extras-load.ts`, reached through `tv/glow-flicker.ts`). One `flicker-tv` (1.2 s) run of opacity steps, like a tube
// catching, on a glow that is already lit: `opacity` only, finite, gone when it ends (TV-73). On a pseudo-element (a
// sign's halo, `::before`) it replaces the hum for its 1.2 s, then the hum carries on, on the same layer.
import { durations } from '$lib/design/tokens';

/** The catch: SignPlate's own steps (`catch`), held between each so it reads as a tube, not a fade. The easing is
 *  per keyframe, as CSS's is: on the effect, `steps(1, end)` would hold the first keyframe for the whole run. */
const STEPS: Keyframe[] = (
	[
		[0, 0],
		[1, 0.12],
		[0.2, 0.2],
		[1, 0.36],
		[0.35, 0.44],
		[1, 0.6],
		[1, 1]
	] as const
).map(([opacity, offset]) => ({ opacity, offset, easing: 'steps(1, end)' }));

/** Flicker `node` (or its `pseudo`) once; returns the cancel. */
export default function flicker(node: Element, pseudo?: string): () => void {
	const a = node.animate(STEPS, { duration: durations['flicker-tv'], pseudoElement: pseudo });
	return () => a.cancel();
}
