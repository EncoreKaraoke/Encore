// The motion helper (02 §5.3, DS-14): one answer to "how long should this move", which is 0 under reduced motion
// from either source, the OS setting or G-35's Reduce motion (`html[data-motion=reduce]`, AR-17b).
import { cubicOut } from 'svelte/easing';
import { MediaQuery } from 'svelte/reactivity';
import { durations } from './tokens';

/** A Svelte transition's ease-out, as a function: the singing overlay's slide. Not `--enc-motion-easing-out`'s curve;
    screens take it from here so the choice sits in the design layer (#5851). */
export const transitionEaseOut = cubicOut;

export type DurationName = keyof typeof durations;

/** The two phone motions allowed past the 400 ms budget, matched by `data-motion-exception` (DS-21, OD-03). */
export const MOTION_EXCEPTIONS = ['youre-up', 'flicker-on'] as const;

/** You're-up ignition delays (DS-21a): only under `[data-motion-exception="youre-up"]`, never reused. */
export const IGNITION_CHIP_MS = 200;
export const IGNITION_SIGN_MS = 450;

export function createMotion(osReduced: () => boolean, root: () => { dataset: DOMStringMap } | undefined) {
	return {
		get reduced(): boolean {
			return osReduced() || root()?.dataset.motion === 'reduce';
		},
		ms(name: DurationName): number {
			return this.reduced ? 0 : durations[name];
		}
	};
}

const os = new MediaQuery('prefers-reduced-motion: reduce');
export const motion = createMotion(
	() => os.current,
	() => (typeof document === 'undefined' ? undefined : document.documentElement)
);
