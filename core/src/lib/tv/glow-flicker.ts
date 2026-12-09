// D-48 `glow-flicker` (04 §12.1, ENC-TVX-102), the base side: an attachment a screen puts on a glow that may flicker as
// it arrives. With the extra on (the screen's `extraOn(tv.extras, 'glow-flicker')`) and motion allowed, it loads the
// extra's flicker (TV-65: only then) and runs it once on the node; off, while it loads, or under reduced motion it does
// nothing, so the glow is lit and still at full strength (the base fallback, TVS-10b). A screen puts it on the element
// that is already its flourish or glow layer, so the flicker adds no layer of its own (TVS-28c).
import type { Attachment } from 'svelte/attachments';
import { durations } from '$lib/design/tokens';
import { loadExtra } from './extras-load';
import { drawing } from './extras-guard.svelte';
import { flourish } from './frame';

type Flicker = (node: Element, pseudo?: string) => () => void;

export interface GlowFlickerOptions {
	/** Flicker this pseudo-element (a sign's halo, `::before`) rather than the node. */
	pseudo?: string;
	/** Take the screen's flourish slot for the flicker (TVS-28c, T-02 at its 4 layers): if it is held, the glow just
	 *  stays lit; a must-show flourish taking it ends the flicker at once. */
	slot?: boolean;
}

const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Load the flicker while the extra is on, ahead of a moment that comes later (T-01's join, T-02's newcomer), so the
 *  moment's frame only starts an animation. */
export function warmFlicker(on: boolean): void {
	if (on && !still()) void loadExtra('glow-flicker');
}

export function glowFlicker(on: boolean, o: GlowFlickerOptions = {}): Attachment<Element> {
	return (node) => {
		if (!on || still()) return;
		let gone = false;
		let cancel: (() => void) | undefined;
		let done: ReturnType<typeof setTimeout> | undefined;
		let start: ReturnType<typeof setTimeout> | undefined;
		// D-48: the frame guard blames the extra only while its flicker runs.
		let stop: (() => void) | undefined;
		let drawn: ReturnType<typeof setTimeout> | undefined;
		const end = () => {
			gone = true;
			clearTimeout(done);
			clearTimeout(start);
			clearTimeout(drawn);
			stop?.();
			cancel?.();
		};
		if (o.slot) {
			if (!flourish.ask(durations['flicker-tv'], end)) return;
			// The flicker ends with its slot: one that started late (a cold chunk load) never runs past it as a fifth layer.
			done = setTimeout(() => (end(), flourish.release(end)), durations['flicker-tv']);
		}
		// Its own task, so the snapshot's render that brought the moment doesn't also start the animation.
		void loadExtra<Flicker>('glow-flicker').then((f) => {
			if (!gone && f)
				start = setTimeout(() => {
					if (gone) return;
					cancel = f(node, o.pseudo);
					stop = drawing('glow-flicker');
					drawn = setTimeout(stop, durations['flicker-tv']);
				});
		});
		return () => {
			end();
			if (o.slot) flourish.release(end);
		};
	};
}
