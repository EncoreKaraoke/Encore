// T-04 Mid-song lyric stage (screens/tv/T-04): the TV snapshot as C11's views, the turn's LyricDoc as the engine's
// LyricsDoc, and the song clock the stage reads. Pure, so each is unit-tested.
import type { LyricDoc, PersonRef, TvSnapshot, TvTurn } from '$lib/contract';
import type { NowView, PersonView, SongView, TvTurnView } from '$lib/party/types';
import type { LyricsDoc } from '../lyrics';
import { personOf } from '../notices/queue';
import { qrOfSvg } from '../qr/tv-qr';
import type { SongClock } from '../stage/lyricsEngine';
import type { StageRoom } from '../stage/types';

type TvNow = NonNullable<TvSnapshot['now']>;

const song = (id: string, s: { title: string; artist: string } | undefined, durationSec = 0): SongView => ({
	id,
	title: s?.title ?? '',
	artist: s?.artist ?? '',
	durationSec,
	state: 'ready',
	duet: false,
	signColour: 'pink',
	tags: []
});

/** A person the TV doesn't know (not in `people`) still has a chip, unnamed: never a crash mid-song. */
const who = (ref: PersonRef | null | undefined, people: TvSnapshot['people']): PersonView | null =>
	ref ? (personOf(ref.singerId, people) ?? null) : null;

export function nowViewOf(now: TvNow, people: TvSnapshot['people']): NowView | null {
	const singer = who(now.singer, people);
	if (!singer) return null;
	return {
		turnId: now.turnId,
		singer,
		partner: who(now.partner, people),
		song: { ...song(now.songId, now.song, now.durationSec), duet: !!now.partner },
		state: now.state,
		startedAt: now.startedAt,
		positionSec: now.positionSec,
		positionAt: now.positionAt,
		durationSec: now.durationSec,
		...(now.pausedBy && { pausedBy: who(now.pausedBy, people) ?? undefined }),
		keyShift: now.keyShift,
		guideLevel: now.guideLevel,
		...(now.beat && { beat: now.beat }),
		lyricsUrl: now.lyricsUrl || null,
		canKey: now.canKey
	};
}

export function turnViewOf(turn: TvTurn | null, people: TvSnapshot['people']): TvTurnView | null {
	const singer = turn && who(turn.singer, people);
	if (!turn || !singer) return null;
	return {
		id: turn.id,
		singer,
		partner: who(turn.partner, people),
		song: song(turn.songId, turn.song),
		place: turn.place,
		...(turn.lastSong && { lastSong: true })
	};
}

/** The join mark's QR from the server's one-path SVG; an unreadable one draws an empty mark. */
export function stageRoomOf(room: TvSnapshot['room']): StageRoom {
	const shape = qrOfSvg(room.qrSvg);
	return { code: room.code, qrPath: shape?.d ?? '', qrSize: 0, viewBox: shape?.viewBox ?? '0 0 1 1' };
}

/** D-47's LyricDoc (ms, a part per line) as the engine's LyricsDoc (seconds). */
export function lyricsOfDoc(doc: LyricDoc): LyricsDoc {
	const sec = (ms: number) => ms / 1000;
	return {
		language: null,
		words: [],
		lines: doc.lines.map((l) => ({
			start: sec(l.startMs),
			end: sec(l.endMs),
			text: l.text,
			words: l.words.map((w) => ({ word: w.text, start: sec(w.startMs), end: sec(w.endMs) })),
			...(l.part && { part: l.part })
		}))
	};
}

/** The song runs in these states; paused it holds. */
const RUNS: ReadonlySet<TvNow['state']> = new Set(['playing', 'instrumental']);

/** The song clock off the server's playhead (`positionSec` at `positionAt`), held at the duration.
 *  shortcut: slice 1 of T-04 has no audio on the new TV, so the clock is the server's; slice 2 plays the song and
 *  moves the stage onto the TVF-004 AudioContext clock (`clock.ts`), anchored to the same playhead. This compares
 *  the TV's `Date.now()` with the server's `positionAt`, so a TV whose clock is off shifts the lyrics by that much;
 *  slice 2's anchor reads the server's time through `ClockOffset` (`copy-clock.ts`, over `tv:ping`/`tv:pong`). */
export function serverClock(now: () => TvNow | null, wall: () => number = Date.now): SongClock {
	return {
		songSec() {
			const n = now();
			if (!n) return 0;
			const ran = RUNS.has(n.state) ? Math.max(0, (wall() - Date.parse(n.positionAt)) / 1000) : 0;
			return Math.min(n.durationSec || Infinity, n.positionSec + ran);
		},
		get playing() {
			const n = now();
			return !!n && RUNS.has(n.state);
		}
	};
}
