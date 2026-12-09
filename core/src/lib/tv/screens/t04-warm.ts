// #4067: T-03 warms T-04's stage (`../warm`) for the turn it introduces. One task per band and one for the rows, then
// the stage around them: at 6× the whole stage in one task is ~90 ms.
import type { TvSnapshot } from '$lib/contract';
import type { TvTurnView } from '$lib/party/types';
import LyricStage from '../stage/LyricStage.svelte';
import TopBand from '../stage/TopBand.svelte';
import BottomBand from '../stage/BottomBand.svelte';
import LyricRow from '../stage/LyricRow.svelte';
import CheerLayer from '../stage/CheerLayer.svelte';
import type { BuiltLine } from '../stage/types';
import { hostIdOf } from '../person';
import { mountOff, warmOnce } from '../warm';
import { nowViewOf, stageRoomOf } from './t04';

/** Starts the warm-up; the returned stop ends it (T-03 left early). `nextUp`: the screen's own `tvViews` (the page's
 *  context, which a mount from a timer can't reach). */
export function warmStage(tv: TvSnapshot, nextUp: TvTurnView | null): () => void {
	const now = tv.now && nowViewOf(tv.now, tv.people, hostIdOf(tv));
	if (!now) return () => {};
	const room = stageRoomOf(tv.room);
	const { lastCall, phase, settings } = tv.room;
	// A row of each kind the turn can have: a duet's parts and its both line (its chips), else a solo line.
	const parts: BuiltLine['part'][] = now.partner ? ['a', 'b', 'both', 'a'] : [null, null, null, null];
	const lines = parts.map((part, i): BuiltLine => ({ id: `warm-${i}`, rows: ['...'], part }));
	const { singer, partner, song } = now;
	return warmOnce('T-04', [
		() => mountOff(TopBand, { singer, partner, song }),
		() =>
			mountOff(BottomBand, {
				position: now.positionSec,
				durationSec: now.durationSec,
				nextUp,
				lastCall,
				phase,
				room,
				onScreen: settings.tvOnScreen
			}),
		() => {
			for (const line of lines.slice(0, 3)) mountOff(LyricRow, { line, role: 'cur', singer, partner });
			mountOff(CheerLayer, { phase, turnId: now.turnId });
		},
		() =>
			mountOff(LyricStage, {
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
	]);
}
