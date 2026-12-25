// D-35: one personal-history shape the phone renders without computing anything: Your nights (G-33), a past night and
// Tonight (G-34). See docs/SERVER.md#your-night. Relative imports only, like the rest of nights/.

import type { Song } from '../../contract/state';
import { signColourOf } from '../../contract/sign-colour';
import type { MeNights, MeSongs, MeStats, NightRecap, NightSummary, TonightRecap } from '../../contract/nights';
import { rememberedFor } from '../songs/remembered';
import type { PersonRef } from '../../contract/roles';
import { en } from '../../copy/en';
import type { NightsDeps } from './deps';
import type { StoredSinger } from '../singers/repository';
import { songOf } from '../songs/song-of';
import { heldWithoutMaker } from '../songs/held';
import { withArt } from '../songs/art';
import { recapNow } from './recap';
import type { HistoryOwner, Night, Performance } from './repository';
import { zoneOrServer } from './year';

/** "Sat 14 Nov" in the phone's zone (`encore_tz`), else the core's. */
export function nightDate(startedAt: number, tz: string | null): string {
	return new Intl.DateTimeFormat('en-GB', {
		weekday: 'short',
		day: 'numeric',
		month: 'short',
		timeZone: zoneOrServer(tz)
	})
		.format(startedAt)
		.replace(',', '');
}

/** The same day as `yyyy-mm-dd` (en-CA's numeric order), for a file name. */
export const nightDay = (startedAt: number, tz: string | null): string =>
	new Intl.DateTimeFormat('en-CA', {
		year: 'numeric',
		month: '2-digit',
		day: '2-digit',
		timeZone: zoneOrServer(tz)
	}).format(startedAt);

/** The stored `nights.place`, else the copy. shortcut: rooms have no name (no 03 §3 item adds `rooms.name`), so the
 *  "room's current name" step of D-35's fallback has nothing to read. */
const placeOf = (n: Night) => n.place || en.you.nights.placeUnknown;

/** A song as a history row carries it, held while nothing can make it (D-12). One that has left the library keeps its
 *  id and shows as one that can't play. */
function songFor(app: NightsDeps, id: string): Song {
	const m = app.mediaById.get(id);
	return m
		? withArt(m, heldWithoutMaker(songOf(m), app.workerHub.canMake()))
		: {
				id,
				title: '',
				artist: '',
				durationSec: 0,
				state: 'cant',
				duet: false,
				hasGuide: false,
				signColour: signColourOf(id)
			};
}

interface NightGroup {
	night: Night;
	turns: Performance[];
}

function byNight(rows: { p: Performance; n: Night }[]): NightGroup[] {
	const groups = new Map<string, NightGroup>();
	for (const { p, n } of rows) {
		const g = groups.get(n.id) ?? { night: n, turns: [] };
		g.turns.push(p);
		groups.set(n.id, g);
	}
	return [...groups.values()];
}

/** The caller's most-cheered song that night; the earlier on a tie. */
function best(turns: Performance[]): Performance {
	return turns.reduce((a, b) => (b.cheers > a.cheers ? b : a));
}

/** The other singer of a duet the owner was in. */
function otherOf(p: Performance, owner: HistoryOwner): PersonRef | null {
	if (!p.partnerSingerId) return null;
	const mine = p.singerId === owner.singerId || (!!owner.personId && p.personId === owner.personId);
	return { singerId: mine ? p.partnerSingerId : p.singerId };
}

function summaryOf(app: NightsDeps, g: NightGroup, tz: string | null): NightSummary {
	const top = best(g.turns);
	return {
		id: g.night.id,
		date: nightDate(g.night.startedAt, tz),
		place: placeOf(g.night),
		songCount: g.turns.length,
		cheers: g.turns.reduce((n, t) => n + t.cheers, 0),
		cheersUnit: g.night.cheersUnit,
		bestSongId: top.mediaId,
		bestSong: songFor(app, top.mediaId)
	};
}

/** `GET /api/me/nights`. With Keep off the list is empty: G-33's "switch off" block. `keep` reads the singer's own
 *  person even without the device cookie, as recording does (`recordTurn`). */
export function meNights(app: NightsDeps, me: StoredSinger, owner: HistoryOwner, tz: string | null): MeNights {
	const keep = app.nights.isRecording([me.id, me.personId]);
	const nights = byNight(keptHistory(app, me, owner))
		.sort((a, b) => b.night.startedAt - a.night.startedAt)
		.map((g) => summaryOf(app, g, tz));
	return { keep, count: nights.length, nights };
}

/** The rows Your nights is built from: ended nights, sung, and none with Keep off. */
function keptHistory(app: NightsDeps, me: StoredSinger, owner: HistoryOwner) {
	return app.nights.isRecording([me.id, me.personId]) ? app.nights.historyOf(owner, app.now()) : [];
}

/** `GET /api/me/songs` (NEW-05): Sung before, the latest first, each with the key and guide an add would use. */
export function meSongs(app: NightsDeps, me: StoredSinger, owner: HistoryOwner): MeSongs {
	const last = new Map<string, { at: number; times: number }>();
	for (const { p } of keptHistory(app, me, owner)) {
		const was = last.get(p.mediaId);
		last.set(p.mediaId, { at: Math.max(was?.at ?? 0, p.endedAt), times: (was?.times ?? 0) + 1 });
	}
	const at = rememberedFor(app, owner);
	return {
		songs: [...last]
			.sort((a, b) => b[1].at - a[1].at)
			.map(([id, s]) => ({ song: songFor(app, id), lastSungAt: s.at, timesSung: s.times, ...at(id) }))
	};
}

/** `GET /api/me/stats` (NEW-06): the totals of the same rows Your nights lists, so the two never disagree. */
export function meStats(app: NightsDeps, me: StoredSinger, owner: HistoryOwner): MeStats {
	const rows = keptHistory(app, me, owner);
	return {
		songs: rows.length,
		nights: new Set(rows.map(({ n }) => n.id)).size,
		cheers: rows.reduce((sum, { p }) => sum + p.cheers, 0)
	};
}

/** `GET /api/me/nights/{id}`, or null when the owner sang nothing in that ended night (404). */
export function nightRecap(app: NightsDeps, owner: HistoryOwner, id: string, tz: string | null): NightRecap | null {
	const g = byNight(app.nights.historyOf(owner, app.now(), id))[0];
	if (!g) return null;
	const summary = summaryOf(app, g, tz);
	const other = g.turns.map((t) => otherOf(t, owner)).find((p) => p !== null);
	// G-34's duet card names them, and they are seldom in tonight's room, so the name comes with the ref (as the
	// snapshot's `firstName`: the first word of the display name).
	const name = other ? app.singers.byId(other.singerId)?.displayName : undefined;
	const duet = other && { ...other, ...(name && { firstName: name.split(/\s+/)[0] ?? name }) };
	const room = app.nights.nightTotals(id);
	return {
		id,
		date: summary.date,
		day: nightDay(g.night.startedAt, tz),
		place: summary.place,
		songs: g.turns.map((t) => songFor(app, t.mediaId)),
		cheers: summary.cheers,
		cheersUnit: summary.cheersUnit,
		bestSongId: summary.bestSongId,
		...(duet && { with: duet }),
		top: room.topMediaId ? (app.mediaById.get(room.topMediaId)?.title ?? '') : '',
		singers: room.singers
	};
}

/** `GET /api/me/nights/tonight`: the room's recap exactly as the `recap` delta carries it (the one D-17 pass), and
 *  the caller's own songs from that same pass, oldest first. */
export function tonightRecap(app: NightsDeps, singerId: string): TonightRecap {
	const pass = recapNow(app);
	return { room: pass.recap, mine: [...pass.mine(singerId)].reverse() };
}
