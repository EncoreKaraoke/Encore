// D-47 `LyricDoc`: a song's lyrics as the TV reads them for ONE turn (T-04, T-14). Each line is stamped with its duet
// part from `derive.ts parts(turn)`, so the same song sung solo later carries `null`. Pure.
import type { PersonRef } from '../../contract/roles';
import type { LyricDoc, LyricLine } from '../../contract/state';
import { DEFAULT_PARTS, parts } from '../../party/derive';
import { parseLyricsDoc } from '../../tv/lyrics';

type Part = 'a' | 'b' | 'both';
const isPart = (p: unknown): p is Part => p === 'a' || p === 'b' || p === 'both';

/** A time in the stored file (seconds, null for none) on the song's clock in ms, its own shift `offsetMs` applied. */
export const songMs = (sec: number | null, offsetMs = 0): number =>
	sec === null ? 0 : Math.max(0, Math.round(sec * 1000 + offsetMs));

/** `raw` is the stored lyrics file (seconds); null when it has nothing to show. `offsetMs`: the song's own shift. */
export function lyricDocFor(
	raw: unknown,
	turn: { singer: PersonRef; partner: PersonRef | null },
	song: { id: string; version: number; offsetMs?: number }
): LyricDoc | null {
	const doc = parseLyricsDoc(raw);
	if (!doc) return null;
	const ms = (sec: number | null) => songMs(sec, song.offsetMs);
	// The worker labels its parts 'A' and 'B' (04-alignment §11.1). Once it named a voice, a line it left unlabelled
	// is unknown, never guessed (#4878); a song it attributed nothing in takes party.js's duet pattern.
	const own = doc.lines.map((l) => l.part?.toLowerCase());
	const attributed = own.some((p) => p === 'a' || p === 'b');
	const lines: LyricLine[] = doc.lines.map((l, i) => {
		const mine = own[i];
		const p = isPart(mine) ? mine : attributed ? null : DEFAULT_PARTS[i % DEFAULT_PARTS.length]!;
		const who = p && parts(turn, [p])[0];
		// A solo is the singer's alone.
		const part: LyricLine['part'] =
			!turn.partner || !who ? null : who === 'both' ? 'both' : who === turn.singer.singerId ? 'a' : 'b';
		return {
			startMs: ms(l.start),
			endMs: ms(l.end),
			text: l.text,
			words: l.words.map((w) => ({ startMs: ms(w.start), endMs: ms(w.end), text: w.word })),
			part,
			...(l.romanization && { romanization: l.romanization }),
			...(l.readings && { readings: l.readings }),
			...(l.translation && { translation: l.translation })
		};
	});
	return { songId: song.id, version: song.version, lines };
}
