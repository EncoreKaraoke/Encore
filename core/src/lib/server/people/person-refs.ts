// Every column that names a kept person (#3826), so an account merge reaches them all. A schema column naming a person
// that is in neither list fails tests/unit/server/people/person-refs.test.ts, which also checks Delete me clears them.
import { getTableName, sql, type Column } from 'drizzle-orm';
import {
	lyricsReports,
	nightDiscards,
	nightOptOuts,
	nights,
	participants,
	performanceCheers,
	performances,
	personDevices,
	rooms,
	searchLog
} from '../db/schema';

/** `move` re-keys the column; `move-or-drop` does where the survivor has no row of its own under the same key, and
 *  drops the rest (the column is part of a primary or unique key). */
export const PERSON_REFS: readonly { column: Column; merge: 'move' | 'move-or-drop' }[] = [
	{ column: personDevices.personId, merge: 'move' },
	{ column: participants.personId, merge: 'move' },
	{ column: performances.personId, merge: 'move' },
	{ column: performances.partnerPersonId, merge: 'move' },
	{ column: performanceCheers.personKey, merge: 'move-or-drop' },
	{ column: nightOptOuts.subjectId, merge: 'move-or-drop' },
	{ column: nightDiscards.personId, merge: 'move' },
	{ column: searchLog.personId, merge: 'move' },
	{ column: lyricsReports.byPersonId, merge: 'move' },
	{ column: rooms.endedByPersonId, merge: 'move' },
	{ column: nights.endedByPersonId, merge: 'move' }
];

/** Person columns `PeopleRepository.merge` handles by name: the person row itself, the login (the survivor's wins),
 *  playlist ownership (keyed with `owner_kind`), and a waiting merge (a merge is refused while one waits). Delete me
 *  removes each merge record naming the person (`PeopleRepository.delete`). */
export const PERSON_REFS_BY_NAME = [
	'people.id',
	'person_logins.person_id',
	'playlists.owner_id',
	'account_merges.person_id',
	'account_merges.into_person_id'
] as const;

export const refName = (column: Column) => `${getTableName(column.table)}.${column.name}`;

/** Re-key every `PERSON_REFS` column from `fromId` to `intoId`, inside the caller's transaction. */
export function movePersonRefs(tx: { run: (q: ReturnType<typeof sql>) => unknown }, fromId: string, intoId: string) {
	for (const { column, merge } of PERSON_REFS) {
		const table = sql.identifier(getTableName(column.table));
		const col = sql.identifier(column.name);
		const or = merge === 'move-or-drop' ? sql`OR IGNORE ` : sql``;
		tx.run(sql`UPDATE ${or}${table} SET ${col} = ${intoId} WHERE ${col} = ${fromId}`);
		if (merge === 'move-or-drop') tx.run(sql`DELETE FROM ${table} WHERE ${col} = ${fromId}`);
	}
}
