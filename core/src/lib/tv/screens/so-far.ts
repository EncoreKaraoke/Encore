// T-11 So far (§5, §9): the three cards from the server's recap (D-17), never counted on the TV. Pure.
import type { PersonView } from '$lib/party/types';
import type { RecapSong, RecapTotals, TvSnapshot } from '$lib/contract';
import { t } from '$lib/copy/en-tv';
import { personOf } from './attract';

export interface SoFar {
	songs: { stat: number; sub: string };
	/** Null: "No cheers yet". `singer` absent: the song only (a singer the snapshot doesn't name, OD-12). */
	loud: { song: RecapSong; singer?: PersonView; partner?: PersonView; sub: string } | null;
	cheers: { stat: number; sub: string };
}

const EMPTY: RecapTotals = {
	songs: 0,
	singers: 0,
	people: 0,
	cheers: 0,
	loud: null,
	duets: [],
	firsts: [],
	privateCount: 0
};

export function soFarOf(tv: TvSnapshot): SoFar {
	const r = tv.recap ?? EMPTY;
	const lo = r.loud && r.loud.cheers > 0 ? r.loud : null;
	const singer = lo ? personOf(tv, lo.singer.singerId) : null;
	// A duet's partner is named only with the singer, never alone.
	const partner = singer && lo?.partner ? personOf(tv, lo.partner.singerId) : null;
	return {
		songs: { stat: r.songs, sub: r.songs ? t.tv.recap.bySingers(r.singers) : t.tv.recap.firstToCome },
		loud: lo && {
			song: lo.song,
			...(singer && { singer }),
			...(partner && { partner }),
			sub: t.tv.recap.cheeredBy(lo.cheers)
		},
		cheers: { stat: r.cheers, sub: t.tv.t11.counting }
	};
}
