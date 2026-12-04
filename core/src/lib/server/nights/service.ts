// Writing a turn into its singer's night, and whose history a /api/me/* call may touch. See docs/SERVER.md#your-night.

import type { Cookies } from '@sveltejs/kit';
import type { EncoreApp } from '../app';
import { songDisplay, type QueueEntry, type Tonight, type UpForGrabsSong } from '../../contract';
import { buildTonight, tonightPlays } from './tonight';
import { upForGrabs, GRABS_WINDOW_MS } from '../media/up-for-grabs';
import { keptCaller } from '../people/keep';
import { SESSION_COOKIE, type StoredSinger } from '../singers/repository';
import { NIGHT_SWEEP_EVERY_MS, type HistoryOwner, type TurnEnd } from './repository';
import { yearIn, zoneOrServer } from './year';

/** "Your year": this calendar year in zone `tz` (the phone's, else the core's), the owner's own numbers only. The old
 *  You tab's alone since D-35's GET /api/me/nights carries no year; deleted with that screen. */
export function yourYear(app: EncoreApp, owner: HistoryOwner, tz: string | null) {
	const span = yearIn(app.now(), zoneOrServer(tz));
	const year = app.nights.yearFor(owner, span.from, span.to);
	const top = year.mostSung;
	return {
		year: span.year,
		nights: year.nights,
		songs: year.songs,
		mostSung: top
			? { mediaId: top.mediaId, title: app.mediaById.get(top.mediaId)?.title ?? null, times: top.times }
			: null
	};
}

/** The hub's `onTurnEnded`. What the turn ended with is read now; only the write waits for `defer`, so it lands
 *  after the handoff's frames are flushed. Never throws: a lost row is not worth a broken handoff. */
export function recordTurn(
	app: EncoreApp,
	entry: QueueEntry,
	end: TurnEnd,
	endedWith: { keyShift: number; guideLevel: number | null },
	defer: (write: () => void) => unknown = setImmediate
): void {
	const counts = app.nights.take(entry.id);
	const endedAt = app.now();
	const personAtEnd = app.singers.byId(entry.singerId)?.personId ?? null;
	// A joined duet's partner, read at the end like the singer (D-07); an ask nobody took is a solo.
	const partnerId = entry.duet?.state === 'joined' ? (entry.partnerId ?? null) : null;
	const partner = partnerId
		? { partnerSingerId: partnerId, partnerPersonId: app.singers.byId(partnerId)?.personId ?? null }
		: {};
	defer(() => {
		try {
			const singer = app.singers.byId(entry.singerId);
			// A Delete me between the end and this write unlinked the singer; the turn was the person's, so it goes too.
			if (!singer || (personAtEnd && !app.people.exists(personAtEnd))) return;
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
			if (app.nights.isRecording([singer.id, singer.personId])) app.nights.record(turn, counts);
			else app.nights.holdUnkept(turn, counts);
			// The write lands after the handoff's frames, so the recap and `sungTonight` go out in one more broadcast.
			app.roomChanged?.();
		} catch (err) {
			console.warn(`[core] could not record a turn in its night: ${(err as Error).message}`);
		}
	});
}

/** Tonight's singer from the session cookie, and their kept person only when this phone's device cookie names them,
 *  as for Delete me. Never an id from the URL or the body: a copied singer cookie must not become the whole person. */
export function historyOwner(
	app: EncoreApp,
	cookies: Pick<Cookies, 'get' | 'set'>,
	req: { request: Request; url: URL }
): { me: StoredSinger; owner: HistoryOwner } | null {
	const me = app.singers.bySessionToken(cookies.get(SESSION_COOKIE));
	if (!me) return null;
	const personId = me.personId ? (keptCaller(app, cookies, req)?.device.person.id ?? null) : null;
	return { me, owner: { singerId: me.id, personId } };
}

/** How far back "Tonight" looks. shortcut: a party longer than this shows only its last two days; widen if one is. */
const TONIGHT_LOOKBACK_MS = 48 * 3_600_000;

/** The room's night for the TV, or null when there is none to show. */
export function tonightFor(app: EncoreApp): Tonight | null {
	const now = app.now();
	const plays = tonightPlays(app.playLog.since(now - TONIGHT_LOOKBACK_MS), now);
	const turns = app.nights.turnsForEntries(plays.map((p) => p.entryId)).filter((t) => t.roomId === app.activeRoomId);
	return buildTonight({
		plays,
		turns,
		keeps: (singerId, personId) => app.nights.isRecording([singerId, personId]),
		singer: (id) => {
			const s = app.singers.byId(id);
			return s ? { name: s.displayName, color: s.color } : null;
		},
		title: (mediaId) => songDisplay(app.mediaById.get(mediaId)).title || 'A song',
		now
	});
}

/** Up for grabs from the box's own log: tonight's songs and the queue's are left out, and so is a song being deleted. */
export function upForGrabsFor(app: EncoreApp): UpForGrabsSong[] {
	const now = app.now();
	const taken = new Set([
		...tonightPlays(app.playLog.since(now - TONIGHT_LOOKBACK_MS), now).map((p) => p.mediaId),
		...app.state.entries.map((e) => e.mediaId)
	]);
	return upForGrabs({
		catalog: [...app.mediaById.values()].filter((m) => !app.pendingDeletes.has(m.id)),
		plays: app.playLog.topSongs(Number.MAX_SAFE_INTEGER, now - GRABS_WINDOW_MS),
		taken
	});
}

/** For a periodic tick: the guest sweep at most once a day, the first a day after `since` (boot runs its own). */
export function dailyNightSweep(app: EncoreApp, since: number): () => void {
	let last = since;
	return () => {
		if (app.now() - last < NIGHT_SWEEP_EVERY_MS) return;
		last = app.now();
		sweepGuestNights(app);
	};
}

export function sweepGuestNights(app: EncoreApp): void {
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
