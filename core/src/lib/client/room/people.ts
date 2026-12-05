// C-10 People (§3, §7): who is in the room tonight, in two groups. Here: you first, then by when each joined. Away:
// by how long their phone has been quiet. Each row's helper is where they are and how many songs they sang tonight.
// See docs/FRONTEND.md#c-10-people.
import { t } from '$lib/copy';
import type { PersonView } from '$lib/party/types';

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

/** "Here since 20:41 · 3 songs tonight", "You · the host · 0 songs tonight", "Away · phone quiet 12 min · 1 song
 *  tonight". `time` formats a join time as the phone's clock; `now` is the minute clock, in ms. */
export function helperOf(p: PersonView, me: boolean, now: number, time: (iso: string) => string): string {
	const where = p.away
		? k.awayFor(Math.max(0, Math.floor((now - Date.parse(p.awaySince ?? p.joinedAt)) / 60_000)))
		: me
			? p.isHost
				? k.whereYouHost
				: k.whereYou
			: k.hereSince(time(p.joinedAt));
	return `${where} · ${k.songs(p.sungTonight)}`;
}
