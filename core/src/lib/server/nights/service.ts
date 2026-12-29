// Writing a turn into its singer's night (whose history a call may touch is `historyOwnerOf`, http/caller.ts). See
// docs/SERVER.md#your-night.

import type { EncoreApp } from '../app';
import type { QueueEntry, UpForGrabsSong } from '../../contract';
import { tonightPlays } from './tonight';
import { upForGrabs, GRABS_WINDOW_MS } from '../media/up-for-grabs';
import { GUEST_NIGHTS_RETENTION_MS, NIGHT_SWEEP_EVERY_MS, type TurnCounts, type TurnEnd } from './repository';

export type RecordDeps = Pick<
	EncoreApp,
	'activeRoomId' | 'nights' | 'now' | 'outbox' | 'people' | 'playLog' | 'rooms' | 'singers'
>;
type GrabsDeps = Pick<
	EncoreApp,
	'activeRoomId' | 'mediaById' | 'nights' | 'now' | 'pendingDeletes' | 'playLog' | 'state'
>;
type SweepDeps = Pick<
	EncoreApp,
	'crates' | 'nights' | 'now' | 'playlists' | 'presence' | 'searchLog' | 'singers' | 'state'
>;

/** The hub's `onTurnEnded`. What the turn ended with is read now; only the write waits for `defer`, so it lands
 *  after the handoff's frames are flushed. Never throws: a lost row is not worth a broken handoff. Returns the turn's
 *  cheers (NEW-08). */
export function recordTurn(
	app: RecordDeps,
	entry: QueueEntry,
	end: TurnEnd,
	endedWith: { keyShift: number; guideLevel: number | null },
	defer: (write: () => void) => unknown = setImmediate
): number {
	// A joined duet's partner (D-07); an ask nobody took is a solo.
	const partnerId = entry.duet?.state === 'joined' ? (entry.partnerId ?? null) : null;
	const singerIds = partnerId ? [entry.singerId, partnerId] : [entry.singerId];
	const counts = app.nights.take(entry.id, { singerIds, at: app.now() });
	// Cut at the close (#5357): it stopped at End now, a minute before, so that is when it ended.
	const endedAt = (end === 'cut' && app.rooms.endedAt(app.activeRoomId)) || app.now();
	const personAtEnd = app.singers.byId(entry.singerId)?.personId ?? null;
	defer(() => {
		try {
			const singer = app.singers.byId(entry.singerId);
			// A Delete me between the end and this write unlinked the singer; the turn was the person's, so it goes too.
			if (!singer || (personAtEnd && !app.people.exists(personAtEnd))) return;
			// Read here, as the singer is: a partner's Delete me in between leaves them a guest or gone, and the turn the
			// lead's solo, not a row their foreign keys refuse (#5605).
			const mate = partnerId ? app.singers.byId(partnerId) : null;
			const partner = mate ? { partnerSingerId: mate.id, partnerPersonId: mate.personId } : {};
			const turn = {
				roomId: singer.roomId,
				singerId: singer.id,
				personId: singer.personId,
				mediaId: entry.mediaId,
				entryId: entry.id,
				startedAt: app.playLog.startedAt(entry.id) ?? endedAt,
				endedAt,
				end,
				...endedWith,
				...partner,
				// shortcut: rooms have no name (no 03 §3 item adds `rooms.name`), so `nights.place` stays null.
				place: null
			};
			// "Don't keep my nights": never written, but held so tonight's recap still counts them (D-17, OD-12).
			if (app.nights.isRecording([singer.id, singer.personId])) app.nights.record(turn, cheerersNow(app, counts));
			else app.nights.holdUnkept(turn, counts);
			// The write lands after the handoff's frames, so the recap and `sungTonight` go out in one more broadcast.
			app.outbox.roomChanged();
		} catch (err) {
			console.warn(`[core] could not record a turn in its night: ${(err as Error).message}`);
		}
	});
	return counts.cheers ?? 0;
}

/** The cheerers as they are at the write (#5743): a Delete me, merge or prune since the turn ended moved or removed
 *  their participant, so each is read again, or the cheer rows' foreign keys refuse the whole turn. */
function cheerersNow(app: Pick<EncoreApp, 'singers'>, counts: TurnCounts): TurnCounts {
	const cheerers: TurnCounts['cheerers'] = new Map();
	for (const { by, at } of counts.cheerers.values()) {
		const s = app.singers.byId(by.singerId);
		if (!s) continue;
		const key = s.personId ?? s.id;
		if (!cheerers.has(key))
			cheerers.set(key, { by: s.personId ? { singerId: s.id, personId: s.personId } : { singerId: s.id }, at });
	}
	return { ...counts, cheerers };
}

/** How far back "Tonight" looks. shortcut: a party longer than this shows only its last two days; widen if one is. */
const TONIGHT_LOOKBACK_MS = 48 * 3_600_000;

/** Up for grabs from the box's own log: tonight's songs and the queue's are left out, and so is a song being deleted. */
export function upForGrabsFor(app: GrabsDeps): UpForGrabsSong[] {
	const now = app.now();
	// Tonight starts at the room's last End the night (#4880), as the recap's does.
	const since = Math.max(now - TONIGHT_LOOKBACK_MS, app.nights.closedAt(app.activeRoomId) ?? -Infinity);
	const taken = new Set([
		...tonightPlays(app.playLog.since(since), now).map((p) => p.mediaId),
		...app.state.entries.map((e) => e.mediaId)
	]);
	return upForGrabs({
		catalog: [...app.mediaById.values()].filter((m) => !app.pendingDeletes.has(m.id)),
		plays: app.playLog.topSongs(Number.MAX_SAFE_INTEGER, now - GRABS_WINDOW_MS),
		taken
	});
}

/** For a periodic tick: the guest sweep at most once a day, the first a day after `since` (boot runs its own). */
export function dailyNightSweep(app: SweepDeps, since: number): () => void {
	let last = since;
	return () => {
		if (app.now() - last < NIGHT_SWEEP_EVERY_MS) return;
		last = app.now();
		sweepGuestNights(app);
	};
}

export function sweepGuestNights(app: SweepDeps): void {
	try {
		const gone = app.nights.sweepGuests(app.now());
		if (gone > 0) console.log(`[core] guest nights: deleted ${gone} turn(s) older than 90 days`);
	} catch (err) {
		console.warn(`[core] guest nights sweep skipped: ${(err as Error).message}`);
	}
	// The same 90-day rule for a guest's playlists, in its own try so one table's failure never skips the other.
	try {
		const gone = app.playlists.sweepGuests(app.now());
		if (gone > 0) console.log(`[core] guest playlists: deleted ${gone} after 90 days unused`);
	} catch (err) {
		console.warn(`[core] guest playlists sweep skipped: ${(err as Error).message}`);
	}
	// After both, so a guest's last turn and playlists are gone before their row is checked (#3953).
	try {
		const { entries, playback } = app.state;
		const live = [
			...app.presence.online(),
			...entries.flatMap((e) => [e.singerId, e.partnerId ?? '']),
			playback.pausedBy ?? '',
			// #5674: whoever set the key or guide of the song on now, which its singer's sheet names.
			playback.keyBy ?? '',
			playback.guideBy ?? ''
		];
		const gone = app.singers.pruneIdleGuests(app.now() - GUEST_NIGHTS_RETENTION_MS, live);
		// A cheer on the song on now, held in memory, would name them when it is written (#5617).
		app.nights.forgetGuests(gone);
		if (gone.length > 0) console.log(`[core] guest singers: deleted ${gone.length} idle for 90 days`);
	} catch (err) {
		console.warn(`[core] guest singers sweep skipped: ${(err as Error).message}`);
	}
	// D-36: search_log keeps 7 days, and its write-time delete runs only when someone searches.
	try {
		app.searchLog.sweep(app.now());
	} catch (err) {
		console.warn(`[core] search log sweep skipped: ${(err as Error).message}`);
	}
	// D-09: a deleted crate is kept only for its Undo; the daily sweep takes those deleted over a day ago.
	try {
		app.crates.purgeDeleted(app.now() - 86_400_000);
	} catch (err) {
		console.warn(`[core] deleted crates sweep skipped: ${(err as Error).message}`);
	}
}
