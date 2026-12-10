// T-12 Finale (screens/tv/T-12 §3, §7): which card of the reel shows at a moment, and what each card says, from the
// night's recap alone (DL-BLD-39). Pure, so every card and every reload second is tested without a page.
import type { RecapTotals, TvRecapCardKind, TvSnapshot } from '$lib/contract';
import type { PersonView } from '$lib/party/types';
import { personIn } from '../person';

/** The card on show `now` (ms): one every `cardMs` from the reel's server-time start, held on the last (TV-44). */
export function reelIndex(now: number, startedAt: number, cardMs: number, cards: number): number {
	if (cards <= 0) return 0;
	return Math.min(cards - 1, Math.max(0, Math.floor((now - startedAt) / cardMs)));
}

/** When the card after `index` is due (ms), or null on the last one. */
export function nextCardAt(index: number, startedAt: number, cardMs: number, cards: number): number | null {
	return index >= cards - 1 ? null : startedAt + (index + 1) * cardMs;
}

export type RecapCardView =
	| { kind: 'songs'; stat: number; singers: number; people: number }
	| { kind: 'loud'; song: string; who: PersonView[]; cheers: number }
	| { kind: 'duet'; song: string; who: PersonView[] }
	| { kind: 'firsts'; who: PersonView[]; total: number }
	| { kind: 'cheers'; stat: number }
	/** `private`: someone tonight opted out, so the card says they aren't named (only then, #4830). */
	| { kind: 'thanks'; private: boolean };

/** What a card says. Only people the TV may name are drawn (OPEN-Q10): an opted-out singer is counted, never shown,
 *  so their chip is simply absent; a duet both of whose singers opted out shows its song only. */
export function cardOf(kind: TvRecapCardKind, recap: RecapTotals | undefined, tv: TvSnapshot): RecapCardView {
	const named = (ids: (string | undefined)[]) =>
		ids.map((id) => personIn(tv, id)).filter((p): p is PersonView => p !== null);
	const r = recap;
	switch (kind) {
		case 'songs':
			return { kind, stat: r?.songs ?? 0, singers: r?.singers ?? 0, people: r?.people ?? 0 };
		case 'loud':
			return {
				kind,
				song: r?.loud?.song.title ?? '',
				who: named([r?.loud?.singer.singerId, r?.loud?.partner?.singerId]),
				cheers: r?.loud?.cheers ?? 0
			};
		case 'duet': {
			// The most-cheered duet (§3); the first of a tie, as the server lists them.
			const best = (r?.duets ?? []).reduce<RecapTotals['duets'][number] | null>(
				(a, d) => (!a || d.cheers > a.cheers ? d : a),
				null
			);
			return { kind, song: best?.song.title ?? '', who: named([best?.singer.singerId, best?.partner.singerId]) };
		}
		case 'firsts': {
			const who = named((r?.firsts ?? []).map((p) => p.singerId));
			return { kind, who, total: who.length };
		}
		case 'cheers':
			return { kind, stat: r?.cheers ?? 0 };
		case 'thanks':
			return { kind, private: (r?.privateCount ?? 0) > 0 };
	}
}
