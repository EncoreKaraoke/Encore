// T-05 Song being made (screens/tv/T-05 §5, §9): what the screen says, from the `making` payload. Pure, so every
// state is unit-tested; T05Making renders it.
import type { JobType, TvMaking, TvSnapshot } from '$lib/contract';
import { t } from '$lib/copy/en-tv-screens';
import { OVERDUE_LABEL } from '$lib/phrasing/process-phrasing';

const ORDER: readonly JobType[] = ['fetch', 'stems', 'align'];

export interface MakingView {
	failed: boolean;
	hero: string;
	song: string;
	steps: TvMaking['steps'];
	footer: string;
}

export function makingView(tv: TvSnapshot, m: TvMaking): MakingView {
	const first = (id: string | undefined) => (id && tv.people[id]?.firstName) || '';
	// The singer's chip names them, so the lines under it don't (#4830).
	// In job order whatever order they came in; nothing after a failed step (R4C-12).
	const sorted = [...m.steps].sort((x, y) => ORDER.indexOf(x.job) - ORDER.indexOf(y.job));
	const cut = sorted.findIndex((s) => s.state === 'failed');
	const steps = cut < 0 ? sorted : sorted.slice(0, cut + 1);
	const failed = cut >= 0;
	// The next turn by someone else is named, a duet by both: "If longer, Priya & Mina go first". Never one picking another
	// song or on hold, which can't go first (#5005).
	const next = tv.line.turns.find((x) => x.singer.singerId !== m.for.singerId && !x.status);
	const nextB = next?.partner ? first(next.partner.singerId) : '';
	const nextName = next ? (nextB ? t.tv.t05.duo(first(next.singer.singerId), nextB) : first(next.singer.singerId)) : '';
	const usually = m.usuallyMin === undefined ? '' : t.tv.t05.usually(m.usuallyMin);
	const singsFirst = nextName ? t.tv.t05.singsFirst(nextName, !!nextB) : '';
	return {
		failed,
		hero: failed ? t.tv.t05.errorHero : t.tv.t05.hero,
		song: m.title ? t.tv.t04.titleArtist(m.title, m.artist) : '',
		steps,
		// Overdue, the history's estimate would contradict the singer's phone ("Taking longer than usual"): say who sings
		// first if someone can, else the phone's line, never both ("longer" twice).
		footer: failed
			? t.tv.t05.errorFooter
			: m.overdue
				? singsFirst || `${OVERDUE_LABEL}.`
				: [usually, singsFirst].filter(Boolean).join('. ')
	};
}
