// G-34 Your night's cards (§7's card rules), from the server's recap alone: a past night's (D-35 `NightRecap`) or
// tonight's (`TonightRecap`, its room totals D-17's own). Titles come only from the recap's inline songs (DL-BLD-39).
import { t } from '$lib/copy';
import { SEP } from '$lib/copy/sep';
import type { NightRecap, TonightRecap } from '$lib/contract/nights';
import type { PersonRef } from '$lib/contract';

/** The page's load: a past night, tonight, or null when the read failed (a 404 is S-03 before this). */
export type NightLoad = { kind: 'past'; recap: NightRecap } | { kind: 'tonight'; recap: TonightRecap } | null;

export type CardColour = 'primary' | 'add' | 'cheer' | 'late';
export interface RecapCardView {
	label: string;
	big: string;
	sub: string;
	colour: CardColour;
}

const c = t.you.night.card;
const n = t.you.night;

/** A past night: who and where, what you sang, the cheers, a duet if there was one, and the room's top song. */
export function pastCards(r: NightRecap, nameOf: (p: PersonRef) => string): RecapCardView[] {
	const best = r.songs.find((s) => s.id === r.bestSongId) ?? r.songs[0];
	return [
		{ label: t.you.night.title, big: r.date, sub: r.place || t.you.nights.placeUnknown, colour: 'primary' },
		{ label: c.youSang, big: n.songsN(r.songs.length), sub: r.songs.map((s) => s.title).join(SEP), colour: 'add' },
		// A saved night counts cheers in people (D-06), so "{n} people", the #4980 ruling on G-34.
		r.cheers > 0
			? { label: c.roomCheered, big: n.peopleN(r.cheers), sub: n.mostFor(best?.title ?? ''), colour: 'cheer' }
			: { label: c.roomHeard, big: n.thanks, sub: best?.title ?? '', colour: 'cheer' },
		...(r.with
			? [{ label: c.sangWith, big: r.with.firstName ?? nameOf(r.with), sub: n.duetThatNight, colour: 'late' as const }]
			: []),
		{ label: c.topSong, big: r.top, sub: n.singersThatNight(r.singers), colour: 'primary' }
	];
}

/** Tonight: the room so far, what you sang (or that you cheered instead), your best, your duet, the loudest. */
export function tonightCards(
	r: TonightRecap,
	room: { name: string; meId: string | undefined },
	nameOf: (p: PersonRef) => string
): RecapCardView[] {
	const sang = r.mine.length > 0;
	const best = sang ? r.mine.reduce((a, b) => (b.cheers > a.cheers ? b : a)) : null;
	const duet = r.mine.find((m) => m.partner);
	const loud = r.room.loud;
	// C7's word for you, as a chip names you.
	const who = (p: PersonRef) => (p.singerId === room.meId ? t.singer.you : nameOf(p));
	return [
		{ label: t.you.night.title, big: t.room.sheet.tonight, sub: room.name, colour: 'primary' },
		sang
			? {
					label: c.youSang,
					big: n.songsN(r.mine.length),
					sub: r.mine.map((m) => m.song.title).join(SEP),
					colour: 'add'
				}
			: { label: c.youSang, big: c.notThisTime, sub: c.cheeredInstead, colour: 'add' },
		...(best
			? [
					best.cheers > 0
						? {
								label: c.roomCheered,
								big: n.peopleN(best.cheers),
								sub: n.forTitle(best.song.title),
								colour: 'cheer' as const
							}
						: { label: c.roomHeard, big: n.thanks, sub: best.song.title, colour: 'cheer' as const }
				]
			: []),
		...(duet?.partner
			? [{ label: c.sangWith, big: nameOf(duet.partner), sub: duet.song.title, colour: 'late' as const }]
			: []),
		...(loud
			? [
					{
						label: c.loudest,
						big: loud.song.title,
						sub: n.loudSub(who(loud.singer), loud.cheers, r.room.singers, r.room.people),
						colour: 'primary' as const
					}
				]
			: [])
	];
}
