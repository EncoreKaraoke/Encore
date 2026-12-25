// The line's turns and the song on stage as a snapshot shows them: each turn's row, its place, round and minutes to
// start (D-25), and `now`. The room, its people and `me` stay in `room-snapshot.ts`. Split from it (#5852).
// Relative imports only: server.ts reaches this.

import { effectiveGuideLevel, type Media, type PlaybackState, type QueueEntry } from '../../contract';
import { ROUND_CAP } from '../../contract/queue/queue-order';
import type { PersonRef } from '../../contract/roles';
import type { Now, Song, Turn } from '../../contract/state';
import { etasOf } from '../../party/derive';
import { readyMinutes } from '../jobs/eta';
import { playableMadeKey } from '../media/made-keys';
import { turnRole } from './duet-op';
import { firstLineSec } from './lead-in';
import type { RoomFacts, Sync } from './room-snapshot';

const iso = (ms: number) => new Date(ms).toISOString();

/** The joined partner as a PersonRef, as the turn's singer is one; null for a solo or an ask not yet taken. */
function partnerOf(e: QueueEntry): PersonRef | null {
	return e.duet?.state === 'joined' && e.partnerId ? { singerId: e.partnerId } : null;
}

export function turnOf(
	e: QueueEntry,
	place: number,
	viewer: string | undefined,
	song: Song | undefined,
	guide: number,
	overdue: (songId: string) => boolean,
	readySec: (songId: string) => number | null,
	media: Media | undefined,
	unmade: (songId: string, key: number) => boolean
): Turn {
	const making = song?.state === 'prep';
	const made = playableMadeKey(media, e.keyShift ?? 0);
	const cantMake = !made && !!e.keyShift && unmade(e.mediaId, e.keyShift);
	const late = making && overdue(e.mediaId);
	const sec = making && !late ? readySec(e.mediaId) : null;
	return {
		id: e.id,
		singer: { singerId: e.singerId },
		partner: partnerOf(e),
		duet: e.duet ? { ...e.duet } : null,
		songId: e.mediaId,
		status:
			e.status === 'picking'
				? 'picking'
				: song?.state === 'held'
					? 'held'
					: song?.state === 'cant'
						? 'failed'
						: song && song.state !== 'ready'
							? 'preparing'
							: 'queued',
		place,
		// D-25: filled from the whole line in buildRoomSnapshot (placed).
		etaMin: null,
		// The singer's and a JOINED partner's (D-07): an invite you have not answered is not yours yet.
		mine: !!viewer && turnRole(e, viewer) !== null,
		keyShift: e.keyShift ?? 0,
		...(made && { madeKey: made.key }),
		...(cantMake && { keyUnmade: true as const }),
		guideLevel: e.guideLevel ?? guide,
		guidePreset: e.guideLevel ?? null,
		ready: e.ready ?? false,
		retries: e.retries ?? 0,
		out: false,
		round: 1,
		...(e.surprise && viewer && e.singerId === viewer ? { surprise: true as const } : {}),
		...(e.forRoom && { forRoom: true as const }),
		...(late && { overdue: true as const }),
		...(sec != null && { readyMin: readyMinutes(sec) })
	};
}

export function nowOf(
	sync: Sync,
	playback: PlaybackState,
	songs: Map<string, Song>,
	facts: RoomFacts,
	guide: number
): Now | null {
	const entry = sync.entries.find((e) => e.id === playback.currentEntryId);
	if (!entry) return null;
	const beat = facts.beat(entry.mediaId, playback.positionSec);
	const pausedBy = !playback.introUntil && !playback.isPlaying ? playback.pausedBy : null;
	const media = sync.media?.find((m) => m.id === entry.mediaId);
	return {
		...(beat && { beat }),
		turnId: entry.id,
		singer: { singerId: entry.singerId },
		partner: partnerOf(entry),
		// #5332 nit 16: an invite lives on into the intro, so its invitee can still answer it; as a turn's duet.
		...(entry.duet && { duet: { ...entry.duet } }),
		songId: entry.mediaId,
		// D-37: a song waiting for its singer's Start is in its intro.
		state: playback.introUntil ? 'intro' : playback.isPlaying ? 'playing' : 'paused',
		startedAt: playback.startedAt ? iso(playback.startedAt) : null,
		...(playback.introUntil && { introUntil: iso(playback.introUntil) }),
		// D-11: held for a failure's notice reads `paused` but is no pause, so the TV shows the notice (#5231).
		...(playback.heldUntilMs && { heldUntil: iso(playback.heldUntilMs) }),
		positionSec: playback.positionSec,
		positionAt: iso(facts.positionAt ?? facts.now),
		headRev: facts.headRev,
		durationSec: songs.get(entry.mediaId)?.durationSec ?? 0,
		keyShift: playback.keyShift,
		// #5645: the key the TV's file was made in, so a TV that can't shift live shows the key it really plays.
		...(playback.bakedKey && { bakedKey: playback.bakedKey }),
		// #5645: on a TV that can't shift live, the key set mid-song was tried and the box couldn't make it.
		...(facts.canKey === false &&
			playback.keyShift !== (playback.bakedKey ?? 0) &&
			facts.keyUnmade(entry.mediaId, playback.keyShift) && { keyUnmade: true as const }),
		// The level the TV plays (tv-snapshot.ts): the song's own, else the room's default. Raw, a song with no override
		// read as Off on the phone while the TV played the default guide (#3672).
		guideLevel: effectiveGuideLevel(playback, guide),
		// D-37: the TV's own lyrics URL (D-47, `tvLyricsUrl`), versioned so a re-save of the same file is a new URL and an
		// open phone reads the words again (#6258); null = no lyrics.
		lyricsUrl: media?.lyricsRef ? tvLyricsUrl(entry.id, lyricsVersionOf(media)) : null,
		// DL-OWN-22: G-24 counts to it on the lead-in path (03 D-37 Intro timing), and only there: after a Restart the TV
		// is on T-04, so the phone sings too. Sent only then, the count's `now` stays one while the lyrics warm.
		...(facts.leadIn && { firstLineSec: firstLineSec(media) }),
		// The room's TV says whether it can re-pitch (`tv:caps`); until it says, it can (today's TVs try, and fall back).
		canKey: facts.canKey,
		// D-05: only while it is paused (T-06's band, G-24's tag).
		...(pausedBy && { pausedBy: { singerId: pausedBy } }),
		// #5674: who set the key or guide, for the singer's toast and "Sam changed this.".
		...(playback.keyBy && { keyBy: { singerId: playback.keyBy } }),
		...(playback.guideBy && { guideBy: { singerId: playback.guideBy } }),
		...(entry.forRoom && { forRoom: true as const }),
		...(facts.calling && { calling: true as const })
	};
}

/** The URL the stage reads a song's words from, or null when it has none. */
export const lyricsUrlOf = (m: Pick<Media, 'lyricsRef'> | undefined): string | null =>
	m?.lyricsRef ? `/media/${m.lyricsRef}` : null;

/** A song's `LyricDoc` version: its words, its edit and its shift, so a lyrics fix or a nudge moves it. The TV caches
 *  by (songId, version, turnId). Here, not in lyric-doc.ts, because server.ts reaches this file.
 *  The shown file's own stamp too (its candidate's `createdAt`): a re-time of the words already showing rewrites that
 *  file under the same name after the edit has counted, so only the stamp moves when the new timing lands (#6258). */
export function lyricsVersionOf(
	m: Pick<Media, 'lyricsRef' | 'lyricsEditRev' | 'lyricsOffsetMs' | 'lyricsCandidates'>
): number {
	const made = m.lyricsCandidates?.find((c) => c.ref === m.lyricsRef)?.createdAt ?? 0;
	const key = `${m.lyricsRef}:${m.lyricsEditRev ?? 0}:${m.lyricsOffsetMs ?? 0}:${made}`;
	let h = 5381;
	for (let i = 0; i < key.length; i++) h = ((h * 33) ^ key.charCodeAt(i)) >>> 0;
	return h;
}

/** D-47: where the TV and the phones read a turn's `LyricDoc` (routes/api/tv/turns/[turnId]/lyrics). `v`, the words'
 *  version, makes a lyrics fix a new URL, so T-04 and G-24 read it again mid-song; the route doesn't read it. */
export const tvLyricsUrl = (turnId: string, v?: number) =>
	`/api/tv/turns/${encodeURIComponent(turnId)}/lyrics${v === undefined ? '' : `?v=${v}`}`;

/** D-25: each waiting turn's round, its place, and its minutes to start through the shared `etaOf`, all in one pass
 *  (`etasOf`, #4244). `rounds` is the line's `fairRoundsOf`, capped at 5 here (#5675: the round the insert and G-20's
 *  markers use, so the stage singer's next song is round 2). `place` keeps its own count, null after the singer's first
 *  waiting turn, so Everyone and Waiting read as before. A turn's numbers depend only on the turns ahead of it, so a
 *  reorder changes the moved range's turns and nobody else's. */
export function placed(line: Turn[], songs: Map<string, Song>, now: Now | null, rounds: readonly number[]): Turn[] {
	const order = { lineOrder: line.map((t) => t.id), turns: new Map(line.map((t) => [t.id, t])), songs, now };
	const etas = etasOf(order);
	const seen = new Map<string, number>();
	return line.map((t, i) => {
		const k = (seen.get(t.singer.singerId) ?? 0) + 1;
		seen.set(t.singer.singerId, k);
		const round = Math.min(rounds[i]!, ROUND_CAP) as Turn['round'];
		return { ...t, round, place: k > 1 || t.out ? null : t.place, etaMin: etas[i]! };
	});
}
