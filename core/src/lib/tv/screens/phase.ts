// T-09 Phase change (§4, §5, §9): the card for the phase the room just changed to, from the TV snapshot alone. Pure.
import type { Phase, TvSnapshot } from '$lib/contract';
import { t } from '$lib/copy/en-tv-screens';

export interface PhaseCard {
	word: string;
	sub: string;
	/** The phase word's glow (§3). */
	glow: 'orange' | 'pink' | 'lilac';
	/** The lit sign above it, catching once: OPEN at warm-up, LAST CALL late at last call, none otherwise (R4C-10). */
	sign: 'open' | 'last-call' | null;
}

const CARDS: Record<Phase, Omit<PhaseCard, 'sign'>> = {
	warmup: { word: t.tv.t09.warmup.word, sub: t.tv.t09.warmup.sub, glow: 'orange' },
	peak: { word: t.tv.phase.peak.word, sub: t.tv.t09.peak.sub, glow: 'pink' },
	late: { word: t.tv.t09.late.word, sub: t.tv.t09.late.sub, glow: 'lilac' }
};

/** The phase it changed to is the payload's `to`, else the room's phase now. */
export function phaseCard(tv: TvSnapshot): PhaseCard {
	const to = tv.scenePayload.scene === 'phase' ? tv.scenePayload.to : tv.room.phase;
	const sign = to === 'warmup' ? 'open' : to === 'late' && tv.room.lastCall ? 'last-call' : null;
	return { ...CARDS[to], sign };
}
