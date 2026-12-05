// D-48 (TV-64, TV-65): each TV extra's render path, loaded with a dynamic `import()` only while the screen's effective
// map has it on, so the base `/tv` chunk carries none of `src/lib/tv/extras/**`. A screen renders its base fallback
// until the module is in, and again the moment the extra goes off. See docs/FRONTEND.md#tv-extras.
import type { TvExtraKey } from '$lib/contract';

/** The extras with a render path built so far; the rest stay on their base fallback. */
const PATHS: Partial<Record<TvExtraKey, () => Promise<{ default: unknown }>>> = {
	'beat-visualizer': () => import('./extras/beat-visualizer/VizCanvas.svelte'),
	'dense-cheers': () => import('./extras/dense-cheers/Fountain.svelte'),
	'glow-flicker': () => import('./extras/glow-flicker/flicker'),
	'hype-meter': () => import('./extras/hype-meter/HypeMeter.svelte'),
	'phase-crossfade': () => import('./extras/phase-crossfade/PhaseCrossfade.svelte')
};

const loaded = new Map<TvExtraKey, Promise<unknown>>();

/** The extra's component (the caller names its props), or null when it has no render path. The import runs once
 *  per key and is shared; a failed one (an old cached page, a network blip) stays on the fallback and tries again. */
export function loadExtra<T>(key: TvExtraKey): Promise<T | null> {
	let p = loaded.get(key);
	if (!p) {
		const path = PATHS[key];
		p = (path ? path().then((m) => m.default) : Promise.resolve(null)).catch(() => {
			loaded.delete(key);
			return null;
		});
		loaded.set(key, p);
	}
	return p as Promise<T | null>;
}
