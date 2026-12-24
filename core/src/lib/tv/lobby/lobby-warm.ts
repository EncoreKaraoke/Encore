// #3797: T-09 warms T-02 (`../warm`) for the room it shows. Who's here and the join QR, then the line and idea cards,
// then the lobby around them: at 6× the whole lobby in one task is ~70 ms.
import type { TvSnapshot } from '$lib/contract';
import { mountOff, warmOnce } from '../warm';
import TvQr from '../qr/TvQr.svelte';
import T02Between from '../screens/T02Between.svelte';
import WhosHere from './WhosHere.svelte';
import LineCard from './LineCard.svelte';
import IdeaCard from './IdeaCard.svelte';

/** Starts the warm-up; the returned stop ends it (T-09 left early). */
export function warmLobby(tv: TvSnapshot): () => void {
	const song = { title: '...', artist: '...' };
	return warmOnce('T-02', [
		() => {
			mountOff(WhosHere, { here: tv.here, people: tv.people, notices: [] });
			mountOff(TvQr, { svg: tv.room.qrSvg, code: tv.room.code, size: 'tv-mid' as const });
		},
		() => {
			mountOff(LineCard, { turns: tv.line.turns, more: tv.line.more, title: '...', maxRows: 3, people: tv.people });
			mountOff(IdeaCard, { song, sign: 'pink' });
			mountOff(IdeaCard, { song, sign: 'pink', add: true });
		},
		() => mountOff(T02Between, { tv })
	]);
}
