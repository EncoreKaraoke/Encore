// Write-behind persistence: snapshots the authoritative queue + playback into SQLite. Replace-the-world per flush is fine — the queue is small (a party), and this never sits on the read/broadcast hot path. See ARCHITECTURE §9.

import { eq } from 'drizzle-orm';
import type { DB } from '../db/index';
import { queueEntries, playbackState } from '../db/schema';
import type { StatePersistence } from './store';
import type { QueueEntry } from '../../contract';

type EntryRow = typeof queueEntries.$inferSelect;

/** QueueEntry.partnerId/duet as their D-07 columns; the expiry is stored as ms. */
export function duetColumnsOf(
	e: Pick<QueueEntry, 'partnerId' | 'duet'>
): Pick<EntryRow, 'partnerSingerId' | 'duetState' | 'duetTo' | 'duetExpiresAt' | 'duetAsked'> {
	const expires = e.duet?.expiresAt ? Date.parse(e.duet.expiresAt) : NaN;
	return {
		partnerSingerId: e.partnerId ?? null,
		duetState: e.duet?.state ?? null,
		duetTo: e.duet?.to ?? null,
		duetExpiresAt: Number.isFinite(expires) ? expires : null,
		duetAsked: e.duet?.asked === true
	};
}

/** A hydrated row as the QueueEntry it was saved from: the five D-07 columns back into `partnerId` and `duet`. */
export function entryOfRow(row: EntryRow): QueueEntry {
	const { partnerSingerId, duetState, duetTo, duetExpiresAt, duetAsked, ...rest } = row;
	const duet = duetState
		? {
				state: duetState,
				...(duetTo ? { to: duetTo } : {}),
				...(duetExpiresAt != null ? { expiresAt: new Date(duetExpiresAt).toISOString() } : {}),
				...(duetAsked ? { asked: true as const } : {})
			}
		: null;
	return { ...rest, partnerId: partnerSingerId, duet };
}

// `roomId` binds this sink to ONE room: both tables are keyed by room_id, so the queue replace and the playback upsert scope to this room and never touch another room's rows.
export function sqlitePersistence(db: DB, roomId: string): StatePersistence {
	return {
		persist({ entries, playback, positionAt = null }: Parameters<StatePersistence['persist']>[0]) {
			db.transaction((tx) => {
				// Replace-the-world, but only for THIS room — an unscoped delete would wipe every other room's queue on every flush.
				tx.delete(queueEntries).where(eq(queueEntries.roomId, roomId)).run();
				if (entries.length) {
					tx.insert(queueEntries)
						.values(
							entries.map((e) => ({
								id: e.id,
								mediaId: e.mediaId,
								singerId: e.singerId,
								status: e.status,
								rotationSeq: e.rotationSeq,
								addedAt: e.addedAt,
								keyShift: e.keyShift ?? 0,
								guideLevel: e.guideLevel ?? null,
								deferred: e.deferred ?? false,
								retries: e.retries ?? 0,
								forRoom: e.forRoom ?? false,
								surprise: e.surprise ?? false,
								ready: e.ready ?? false,
								outAt: e.outAt ?? null,
								...duetColumnsOf(e),
								roomId // stamped from the sink's bound room — in-memory entries carry no room field
							}))
						)
						.run();
				}
				// Named ONCE and reused as both the insert and the conflict update, so the two cannot drift —
				// a `Math.floor` written twice is a floor that can be dropped from one of them.
				const row = {
					currentEntryId: playback.currentEntryId,
					// `position_sec` is an INTEGER column; sub-second precision lives in-memory/on the wire and is floored HERE, at the persistence boundary, so a telemetry frame is never broadcast as an exact `0` that guide-sync.ts reads as a restart.
					positionSec: Math.floor(playback.positionSec),
					// When the floored second was true: the report's time, less the fraction the floor dropped (#4192).
					positionAt:
						positionAt === null
							? null
							: Math.round(positionAt - (playback.positionSec - Math.floor(playback.positionSec)) * 1000),
					isPlaying: playback.isPlaying,
					keyShift: playback.keyShift,
					background: playback.background,
					guideLevel: playback.guideLevel,
					// The wait before the song on stage starts by itself, so a restart inside it still starts it (#4087).
					introUntil: playback.introUntil ?? null,
					heldUntilMs: playback.heldUntilMs ?? null,
					// "Paused by Jo" (D-05), so a restart does not turn it into a pause nobody sent (#4147).
					pausedBy: playback.pausedBy ?? null
				};
				tx.insert(playbackState)
					.values({ roomId, ...row })
					.onConflictDoUpdate({ target: playbackState.roomId, set: row })
					.run();
			});
		}
	};
}
