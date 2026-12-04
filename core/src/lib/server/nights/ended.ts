// D-39 cold /ended (S-07, H-09's Night saved): the caller's most recent ended night, from the night record rather than
// the live room, so it answers after the Undo window and after a restart. Inside the window it is the live end, so a
// reload may still Undo. Only this caller's own songs and kept state. See docs/SERVER.md#end-the-night.

import type { Cookies } from '@sveltejs/kit';
import type { EndedView } from '../../contract/night';
import type { PersonRef } from '../../contract/roles';
import type { EncoreApp } from '../app';
import { readDevice } from '../people/keep';
import { SESSION_COOKIE } from '../singers/repository';
import { endedView } from './night-end';
import { recapNow, recapPass, recapSongOf } from './recap';

/** A night that ended longer ago than this is S-03, not S-07. */
export const ENDED_FOR_MS = 12 * 3_600_000;

type Req = { request: Request; url: URL };

const firstName = (name: string | undefined) => name?.split(/\s+/)[0] ?? '';

export function endedFor(app: EncoreApp, cookies: Pick<Cookies, 'get' | 'set'>, req: Req): EndedView | null {
	const now = app.now();
	const singer = app.singers.bySessionToken(cookies.get(SESSION_COOKIE));
	const device = readDevice(app, cookies, req);
	const personId = device?.person.id ?? singer?.personId ?? null;
	const kept = !!personId;
	const isMe = (by: PersonRef) => (!!singer && by.singerId === singer.id) || (!!personId && by.personId === personId);
	const nameOf = (by: PersonRef) =>
		firstName(app.singers.byId(by.singerId)?.displayName) ||
		firstName(by.personId ? app.people.byId(by.personId)?.displayName : undefined);

	// Inside the Undo: the live end, for a phone of tonight's room.
	const live = endedView(app);
	if (live && singer?.roomId === app.activeRoomId) {
		const pass = recapNow(app);
		return {
			nightId: app.nights.nightOf(app.activeRoomId, now),
			at: live.at,
			by: live.by,
			byMe: isMe(live.by),
			byFirstName: nameOf(live.by),
			undoUntil: live.undoUntil,
			recap: pass.recap,
			tonight: pass.mine(singer.id),
			kept
		};
	}

	const joined = singer ? { roomId: singer.roomId, at: singer.joinedAt } : null;
	const owner = { singerId: singer?.id, personId };
	const night = app.nights.lastClosed(owner, joined, now - ENDED_FOR_MS);
	if (!night) return null;
	const by: PersonRef = {
		singerId: night.endedBySingerId ?? '',
		...(night.endedByPersonId && { personId: night.endedByPersonId })
	};
	const turns = app.nights.recapTurns(night.roomId, night.startedAt).filter((t) => t.startedAt <= night.endedAt);
	const pass = recapPass({
		turns,
		here: app.nights.nightTotals(night.id).singers,
		now: night.endedAt,
		keeps: (o) => app.nights.isRecording([o.singerId, o.personId]),
		song: (id) => recapSongOf(id, app.mediaById.get(id)),
		sangBefore: (o, before) => app.nights.sangBefore(o, before)
	});
	// A kept phone with no singer cookie for that night sang as whichever singer its person was.
	const mineAs =
		singer?.id ??
		turns.find((t) => t.personId === personId)?.singerId ??
		turns.find((t) => t.partnerPersonId === personId)?.partnerSingerId ??
		null;
	return {
		nightId: night.id,
		at: new Date(night.closedAt!).toISOString(),
		by,
		byMe: isMe(by),
		byFirstName: by.singerId || by.personId ? nameOf(by) : '',
		undoUntil: null,
		recap: pass.recap,
		tonight: mineAs ? pass.mine(mineAs) : [],
		kept
	};
}
