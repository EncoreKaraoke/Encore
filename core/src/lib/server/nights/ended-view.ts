// D-39 (S-07, H-09 Night saved): `GET /api/room/ended`, a cold load of /ended. Read from the night record, not the
// live room, so it answers after the window and after a restart: the latest night this caller was in, ended under
// ENDED_FOR_MS ago. See docs/SERVER.md#party-lifecycle.

import type { EndedView } from '../../contract/night';
import type { PersonRef } from '../../contract/roles';
import type { EncoreApp } from '../app';
import { endedView, settleNightEnd } from './night-end';
import { recapNow, recapPass, recapSongOf } from './recap';

/** S-07 answers for this long after the night ended; after that /ended is S-03. */
export const ENDED_FOR_MS = 12 * 60 * 60 * 1000;

export interface EndedCaller {
	/** The singer this phone joined as, in any room (its session cookie). */
	singer: { id: string; roomId: string; joinedAt: number; personId: string | null } | null;
	/** The kept person this device is (its device cookie). */
	personId: string | null;
}

const firstNameOf = (app: EncoreApp, by: PersonRef) => {
	const name = app.singers.byId(by.singerId)?.displayName ?? '';
	return name.split(/\s+/)[0] ?? name;
};

const isMe = (by: PersonRef, c: EndedCaller) =>
	(!!c.singer && by.singerId === c.singer.id) || (!!c.personId && by.personId === c.personId);

/** The view, or null for a caller who was in no night that ended in the last 12 h (404). */
export function endedViewFor(app: EncoreApp, c: EndedCaller): EndedView | null {
	settleNightEnd(app);
	const room = app.activeRoomId;
	const now = app.now();
	const kept = c.personId !== null;
	const live = endedView(app);
	// Inside the window: the night is not closed yet, and the room's live recap is the night's.
	if (live && c.singer?.roomId === room) {
		const pass = recapNow(app);
		return {
			nightId: app.nights.nightOf(room, now),
			at: live.at,
			by: live.by,
			byMe: isMe(live.by, c),
			byFirstName: firstNameOf(app, live.by),
			undoUntil: live.undoUntil,
			recap: pass.recap,
			tonight: pass.mine(c.singer.id),
			kept
		};
	}
	const night = app.nights.lastClosed(room, now - ENDED_FOR_MS);
	if (!night) return null;
	const owners = [
		...(c.singer ? [{ singerId: c.singer.id, personId: c.singer.personId }] : []),
		...(c.personId ? [{ singerId: '', personId: c.personId }] : [])
	];
	const sang = owners.flatMap((o) => app.nights.historyOf(o, now, night.id));
	const wasIn = c.singer?.roomId === room && c.singer.joinedAt <= night.closedAt;
	if (!wasIn && !sang.length) return null;
	const pass = recapPass({
		turns: app.nights.recapTurns(room, night.startedAt).filter((t) => t.startedAt < night.closedAt),
		// shortcut: who was here is gone with the live room, so the people count is the night's singers.
		here: 0,
		now: night.closedAt,
		keeps: (o) => app.nights.isRecording([o.singerId, o.personId]),
		song: (id) => recapSongOf(id, app.mediaById.get(id)),
		sangBefore: (o, before) => app.nights.sangBefore(o, before)
	});
	const singerId = c.singer?.id ?? sang[0]?.p.singerId ?? '';
	// A night closed before D-39 names nobody: S-07 falls back to "Someone ended the night".
	const by = night.by ?? { singerId: '' };
	return {
		nightId: night.id,
		// The close stamps the night with the moment End now was pressed (`closeNight`).
		at: new Date(night.closedAt).toISOString(),
		by,
		byMe: isMe(by, c),
		byFirstName: by.singerId ? firstNameOf(app, by) : '',
		undoUntil: null,
		recap: { ...pass.recap, people: pass.recap.singers },
		tonight: singerId ? pass.mine(singerId) : [],
		kept
	};
}
