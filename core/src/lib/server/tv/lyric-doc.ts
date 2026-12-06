// D-47 `LyricDoc`: a song's lyrics as the TV reads them for ONE turn (T-04, T-14). Each line is stamped with its duet
// part from `derive.ts parts(turn)`, so the same song sung solo later carries `null`. Pure.
import type { PersonRef } from '../../contract/roles';
import type { LyricDoc, LyricLine } from '../../contract/state';
import { DEFAULT_PARTS, parts } from '../../party/derive';
import { parseLyricsDoc } from '../../tv/lyrics';

type Part = 'a' | 'b' | 'both';
const isPart = (p: unknown): p is Part => p === 'a' || p === 'b' || p === 'both';

/** A number that moves whenever the document might: the TV caches by (songId, version, turnId). */
export function lyricsVersion(key: string): number {
	let h = 5381;
	for (let i = 0; i < key.length; i++) h = ((h * 33) ^ key.charCodeAt(i)) >>> 0;
	return h;
}

/** `raw` is the stored lyrics file (seconds); null when it has nothing to show. `offsetMs`: the song's own shift. */
export function lyricDocFor(
	raw: unknown,
	turn: { singer: PersonRef; partner: PersonRef | null },
	song: { id: string; version: number; offsetMs?: number }
): LyricDoc | null {
	const doc = parseLyricsDoc(raw);
	if (!doc) return null;
	const shift = song.offsetMs ?? 0;
	const ms = (sec: number | null) => (sec === null ? 0 : Math.max(0, Math.round(sec * 1000 + shift)));
	const lines: LyricLine[] = doc.lines.map((l, i) => {
		// The line's own part when the lyrics carry one, else party.js's duet pattern; a solo is the singer's alone.
		const p = isPart(l.part) ? l.part : DEFAULT_PARTS[i % DEFAULT_PARTS.length]!;
		const who = parts(turn, [p])[0];
		const part: LyricLine['part'] = !turn.partner
			? null
			: who === 'both'
				? 'both'
				: who === turn.singer.singerId
					? 'a'
					: 'b';
		return {
			startMs: ms(l.start),
			endMs: ms(l.end),
			text: l.text,
			words: l.words.map((w) => ({ startMs: ms(w.start), endMs: ms(w.end), text: w.word })),
			part,
			...(l.romanization && { romanization: l.romanization }),
			...(l.translation && { translation: l.translation })
		};
	});
	return { songId: song.id, version: song.version, lines };
}
