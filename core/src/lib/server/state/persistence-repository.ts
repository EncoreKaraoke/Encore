// Persistence: writes the authoritative queue + playback into SQLite as a row diff, inside the command's own transaction when there is one (#5428 slice 4). See ARCHITECTURE §9.

import { and, eq, inArray } from 'drizzle-orm';
import type { DB } from '../db/index';
import { queueEntries, playbackState } from '../db/schema';
import type { StatePersistence } from './store';
import type { QueueEntry } from '../../contract';

type EntryRow = typeof queueEntries.$inferSelect;

/** `queue_entries.status`'s value list, for the hub's operator log (`realtime/hub.ts`). */
export const ENTRY_STATUSES: readonly string[] = queueEntries.status.enumValues;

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

function rowOf(e: QueueEntry, roomId: string): EntryRow {
	return {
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
	};
}

// `roomId` binds this sink to ONE room: both tables are keyed by room_id, so every queue write and the playback upsert scope to this room and never touch another room's rows.
export function sqlitePersistence(db: DB, roomId: string): StatePersistence {
	// What this sink last wrote, as each row's JSON, so a write touches only the rows that changed. null until the first
	// write, and again after any rollback, when the next write replaces this room's rows whole.
	let onDisk: Map<string, string> | null = null;
	let playbackOnDisk: string | null = null;
	return {
		atomic(run) {
			try {
				return db.transaction(() => run());
			} catch (err) {
				onDisk = null;
				playbackOnDisk = null;
				throw err;
			}
		},
		persist({ entries, playback, positionAt = null }: Parameters<StatePersistence['persist']>[0]) {
			const rows = new Map(entries.map((e) => [e.id, JSON.stringify(rowOf(e, roomId))]));
			// Cleared while the write runs, so a throw leaves the next write to replace the rows whole.
			const was = onDisk;
			const playbackWas = playbackOnDisk;
			onDisk = null;
			playbackOnDisk = null;
			let playbackJson = '';
			db.transaction((tx) => {
				if (!was) {
					tx.delete(queueEntries).where(eq(queueEntries.roomId, roomId)).run();
				} else {
					const gone = [...was.keys()].filter((id) => !rows.has(id));
					if (gone.length)
						tx.delete(queueEntries)
							.where(and(eq(queueEntries.roomId, roomId), inArray(queueEntries.id, gone)))
							.run();
				}
				for (const [id, json] of rows) {
					if (was?.get(id) === json) continue;
					const row = JSON.parse(json) as EntryRow;
					// Ids are minted by clients, so a new one is a plain insert: an id another room holds fails this write
					// (rolled back and retried, as before) rather than overwriting that room's row. A known one updates only here.
					if (was?.has(id))
						tx.update(queueEntries)
							.set(row)
							.where(and(eq(queueEntries.roomId, roomId), eq(queueEntries.id, id)))
							.run();
					else tx.insert(queueEntries).values(row).run();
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
					pausedBy: playback.pausedBy ?? null,
					// Who else set the key or guide (#5674), so the singer's "Sam changed this." outlives a restart.
					keyBy: playback.keyBy ?? null,
					guideBy: playback.guideBy ?? null
				};
				playbackJson = JSON.stringify(row);
				if (playbackJson !== playbackWas)
					tx.insert(playbackState)
						.values({ roomId, ...row })
						.onConflictDoUpdate({ target: playbackState.roomId, set: row })
						.run();
			});
			onDisk = rows;
			playbackOnDisk = playbackJson;
		}
	};
}
