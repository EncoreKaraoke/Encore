// C-10 People (§3, §7): who is in the room tonight, in two groups. Here: you first, then by when each joined. Away:
// by how long their phone has been quiet. Each row's helper is where they are and how many songs they sang tonight.
// See docs/FRONTEND.md#c-10-people.
import { t } from '$lib/copy';
import { SEP } from '$lib/copy/sep';
import type { PersonView, Turn, TurnId } from '$lib/party/types';
import { reorderLine } from '$lib/client/drawer/line';

const k = t.room.people;

export interface PeopleGroups {
	here: PersonView[];
	away: PersonView[];
}

/** Away beats here (D-20 keeps an away person's row); anyone neither has gone and isn't listed. */
export function groupPeople(people: readonly PersonView[], meId: string | null): PeopleGroups {
	const here = people
		.filter((p) => p.here && !p.away)
		.sort((a, b) => Number(b.id === meId) - Number(a.id === meId) || a.joinedAt.localeCompare(b.joinedAt));
	const away = people
		.filter((p) => p.away)
		.sort((a, b) => (a.awaySince ?? a.joinedAt).localeCompare(b.awaySince ?? b.joinedAt));
	return { here, away };
}

/** "Since 20:41 · 3 songs", "You · the host · 0 songs", "Phone quiet 12 min · 1 song": the groups say Here and
 *  Away, and the page is tonight's. `time` formats a join time as the phone's clock; `now` is the minute clock, in ms. */
export function helperOf(p: PersonView, me: boolean, now: number, time: (iso: string) => string): string {
	const where = p.away
		? k.awayFor(quietMin(p, now))
		: me
			? p.isHost
				? k.whereYouHost
				: t.singer.you
			: k.since(time(p.joinedAt));
	return `${where}${SEP}${k.songs(p.sungTonight)}`;
}

/** C-11 §5's Tonight value: yourself "Hosting" or "Here"; anyone else "Here since 21:10" or "Away 12 min". */
export function tonightOf(p: PersonView, me: boolean, now: number, time: (iso: string) => string): string {
	const c = t.room.person;
	if (me) return p.isHost ? c.hosting : c.here;
	return p.away ? c.awayMin(quietMin(p, now)) : k.hereSince(time(p.joinedAt));
}

const quietMin = (p: PersonView, now: number) =>
	Math.max(0, Math.floor((now - Date.parse(p.awaySince ?? p.joinedAt)) / 60_000));

/** C-11 Remove (§7): takes `singerId`'s turns out of the line at once. The returned rollback puts back only those
 *  turns, so a change another phone made to the line meanwhile stays (#5457). */
export function takeOutTurnsOf(
	party: { lineOrder: TurnId[]; turns: ReadonlyMap<TurnId, Pick<Turn, 'singer' | 'out'>> },
	singerId: string
): () => void {
	const ids = party.lineOrder.filter((id) => party.turns.get(id)?.singer.singerId === singerId);
	const next = party.lineOrder.filter((id) => !ids.includes(id));
	return reorderLine(party, next, ids)();
}
