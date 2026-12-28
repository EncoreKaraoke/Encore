// C-10 Everyone (ENC-NGSET-007): who is in the room tonight, here then away (the wide room view keeps the two
// groups). Each row's second line says the host, how long a phone has been quiet, or how many songs are in line.
// See docs/FRONTEND.md#c-10-people.
import { t } from '$lib/copy';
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

/** ENC-NGSET-007 Everyone (settings-people): one list, the host first, then you, then by when each joined; anyone
 *  away after, by how long their phone has been quiet. */
export function everyoneOf(people: readonly PersonView[], meId: string | null): PersonView[] {
	const { here, away } = groupPeople(people, meId);
	return [...here.filter((p) => p.isHost), ...here.filter((p) => !p.isHost), ...away];
}

/** A row's second line: "Host", "Away 12 min" or "2 in line"; nothing for someone here with no songs in line.
 *  `now` is the minute clock, in ms. */
export function lineOf(p: PersonView, inLine: number, now: number): string | undefined {
	if (p.isHost) return t.singer.host;
	if (p.away) return t.room.person.awayMin(quietMin(p, now));
	return inLine ? k.inLine(inLine) : undefined;
}

/** How many turns in the line are `singerId`'s, as the singer or the partner. */
export function inLineOf(
	party: { lineOrder: readonly TurnId[]; turns: ReadonlyMap<TurnId, Pick<Turn, 'singer' | 'partner'>> },
	singerId: string
): number {
	return party.lineOrder.filter((id) => {
		const turn = party.turns.get(id);
		return turn?.singer.singerId === singerId || turn?.partner?.singerId === singerId;
	}).length;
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
