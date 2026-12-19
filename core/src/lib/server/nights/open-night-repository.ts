// #5429: the room's open night, its `nights` row not yet closed (one at most, `nights_open_idx`), keeps the night's
// live state: its phase, Start the party, End the night inside its Undo, and One more song. A new night row takes that
// state over, so it is never left on a night that lapsed (NIGHT_GAP_MS). See docs/SERVER.md#party-lifecycle.

import { and, eq, isNull, ne } from 'drizzle-orm';
import type { DB } from '../db/index';
import { readOnce } from '../db/row-cache';
import { nights } from '../db/schema';

export type OpenNight = typeof nights.$inferSelect;
type Tx = Pick<DB, 'select' | 'update'>;

/** The live columns as a night with none of it has them. */
const NONE = {
	partyStartedAt: null,
	phase: 'warmup',
	phaseMode: 'auto',
	lastCall: false,
	phaseSince: null,
	phaseHeld: null,
	endingAt: null,
	endedPaused: false,
	endAfterTurnId: null,
	endAfterBySingerId: null,
	endAfterAt: null,
	endAfterStagedAt: null
} as const;

const open = (roomId: string) => and(eq(nights.roomId, roomId), ne(nights.status, 'closed'));

/** The room's open night, kept until a write to `nights` (db/row-cache.ts), or undefined. */
export function openNight(db: DB, roomId: string): OpenNight | undefined {
	return readOnce(db, `nights:open:${roomId}`, () => db.select().from(nights).where(open(roomId)).all()[0]);
}

/** Night `id` becomes the room's open one, with the live state of the night that was (closed now, keeping none of it),
 *  or a fresh `open` night when there was none. A no-op when it is open already. */
export function takeOpen(tx: Tx, roomId: string, id: string): void {
	const was = tx.select().from(nights).where(open(roomId)).all()[0];
	if (was?.id === id) return;
	// End the night's close has ended it (`closed_at`), and a snapshot mid-close names the next night: nothing changes
	// hands. It stays `ending`, the marker a boot closes again after a crash (#3825), with who ended it, and the named
	// row waits, not yet open, for the close's last step to open it (`closeEnding`).
	if (was && was.closedAt !== null) return;
	// Who ended it is live only while `ending`: on a night End the night closed, it is that close's (a cold /ended).
	const ender = was?.status === 'ending' && {
		endedBySingerId: was.endedBySingerId,
		endedByPersonId: was.endedByPersonId
	};
	const noEnder = ender && { endedBySingerId: null, endedByPersonId: null };
	const closed = { status: 'closed' as const, ...NONE, ...noEnder };
	if (was) tx.update(nights).set(closed).where(eq(nights.id, was.id)).run();
	const live = was ? { ...pick(was), ...ender } : { status: 'open' as const };
	tx.update(nights).set(live).where(eq(nights.id, id)).run();
}

/** The next night a snapshot named while the room's close was in progress: its row, not yet begun nor open. */
export function namedMidClose(tx: Pick<DB, 'select'>, roomId: string): string | undefined {
	return tx
		.select({ id: nights.id })
		.from(nights)
		.where(and(eq(nights.roomId, roomId), eq(nights.status, 'closed'), isNull(nights.endedAt)))
		.all()[0]?.id;
}

/** The close's last step: the ending night is closed, and the next night a snapshot named meanwhile opens. */
export function closeEnding(db: DB, roomId: string): void {
	db.transaction((tx) => {
		const night = tx.select().from(nights).where(open(roomId)).all()[0];
		if (night?.status !== 'ending') return;
		tx.update(nights).set({ status: 'closed', endingAt: null }).where(eq(nights.id, night.id)).run();
		const next = namedMidClose(tx, roomId);
		if (next) tx.update(nights).set({ status: 'open' }).where(eq(nights.id, next)).run();
	});
}

function pick(n: OpenNight) {
	const { status, partyStartedAt, phase, phaseMode, lastCall, phaseSince, phaseHeld, endingAt } = n;
	const { endedPaused, endAfterTurnId, endAfterBySingerId } = n;
	const { endAfterAt, endAfterStagedAt } = n;
	return {
		status,
		partyStartedAt,
		phase,
		phaseMode,
		lastCall,
		phaseSince,
		phaseHeld,
		endingAt,
		endedPaused,
		endAfterTurnId,
		endAfterBySingerId,
		endAfterAt,
		endAfterStagedAt
	};
}
