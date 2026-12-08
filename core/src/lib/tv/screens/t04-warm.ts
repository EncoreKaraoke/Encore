// #4067: T-04's first mount pays Svelte's first-use parse and V8's first compile of every stage component. T-03
// renders them once, off the page, for the turn it introduces, and unmounts each in the same task: the templates are
// cached, and no effect runs (Svelte runs them at the next flush, after the unmount), so nothing measures, animates
// or registers. One task per band and one for the rows, then the stage around them: at 6× the whole stage in one
// task is ~90 ms.
import { mount, unmount, type Component } from 'svelte';
import type { TvSnapshot } from '$lib/contract';
import type { TvTurnView } from '$lib/party/types';
import LyricStage from '../stage/LyricStage.svelte';
import TopBand from '../stage/TopBand.svelte';
import BottomBand from '../stage/BottomBand.svelte';
import LyricRow from '../stage/LyricRow.svelte';
import CheerLayer from '../stage/CheerLayer.svelte';
import type { BuiltLine } from '../stage/types';
import { hostIdOf } from '../person';
import { nowViewOf, stageRoomOf } from './t04';

let warmed = false;

const once = <P extends Record<string, unknown>>(C: Component<P>, props: P) =>
	void unmount(mount(C, { target: document.createElement('div'), props }));

/** Starts the warm-up, a task at a time; the returned stop ends it (T-03 left early). `nextUp`: the screen's own
 *  `tvViews` (the page's context, which a mount from a timer can't reach). */
export function warmStage(tv: TvSnapshot, nextUp: TvTurnView | null): () => void {
	const now = tv.now && nowViewOf(tv.now, tv.people, hostIdOf(tv));
	if (warmed || !now) return () => {};
	warmed = true;
	const room = stageRoomOf(tv.room);
	const { lastCall, phase, settings } = tv.room;
	// A row of each kind the turn can have: a duet's parts and its both line (its chips), else a solo line.
	const parts: BuiltLine['part'][] = now.partner ? ['a', 'b', 'both', 'a'] : [null, null, null, null];
	const lines = parts.map((part, i): BuiltLine => ({ id: `warm-${i}`, rows: ['...'], part }));
	const { singer, partner, song } = now;
	const steps = [
		() => once(TopBand, { singer, partner, song }),
		() =>
			once(BottomBand, {
				position: now.positionSec,
				durationSec: now.durationSec,
				nextUp,
				lastCall,
				phase,
				room,
				onScreen: settings.tvOnScreen
			}),
		() => {
			for (const line of lines.slice(0, 3)) once(LyricRow, { line, role: 'cur', singer, partner });
			once(CheerLayer, { phase, turnId: now.turnId });
		},
		() =>
			once(LyricStage, {
				now,
				lines,
				current: 1,
				nextUp,
				lastCall,
				phase,
				room,
				onScreen: settings.tvOnScreen,
				look: settings.tvLyrics,
				cheers: { recent: [], names: tv.people },
				viz: settings.tvBehind === 'viz' ? { live: false, energy: [] } : null
			})
	];
	let t: ReturnType<typeof setTimeout> | undefined;
	const next = () => {
		steps.shift()?.();
		if (steps.length) t = setTimeout(next);
	};
	t = setTimeout(next);
	return () => clearTimeout(t);
}
