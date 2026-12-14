// #5676 Skip a break: the song on stage's lyric lines, read once when the stage moves to it, so a playback op (which
// runs at once, never waiting on the store) can check the gap a skip names. The lines are the ones the TV builds from
// the same file and offset (`lyric-gaps.ts spansOf`). Relative imports only: server.ts reaches this.

import type { Media } from '../../contract';
import { spansOf, type Span } from '../../lyric-gaps';
import { parseLyricsDoc } from '../../tv/lyrics';
import { songMs } from '../tv/lyric-doc';

/** The lines of a stored lyrics file (seconds) on the song's clock, its offset applied as the TV's doc has it. */
export function stageSpans(raw: unknown, offsetMs = 0): Span[] | null {
	const doc = parseLyricsDoc(raw);
	if (!doc) return null;
	const ms = (sec: number | null) => songMs(sec, offsetMs);
	return spansOf({
		lines: doc.lines.map((l) => ({
			startMs: ms(l.start),
			endMs: ms(l.end),
			words: l.words.map((w) => ({ startMs: ms(w.start), endMs: ms(w.end) }))
		}))
	});
}

/** Which file and offset a song's lines come from: a lyrics fix or a new offset reads it again. */
const keyOf = (m: Media) => `${m.id}\n${m.lyricsRef ?? ''}\n${m.lyricsOffsetMs ?? 0}`;

/** The song on stage's lines. `load` reads them when the stage moves to a song (or its lyrics change). */
export class StageLyrics {
	#key: string | null = null;
	#spans: Span[] | null = null;
	readonly #read: (ref: string) => Promise<unknown>;

	constructor(read: (ref: string) => Promise<unknown>) {
		this.#read = read;
	}

	load(media: Media | undefined): void {
		const key = media ? keyOf(media) : null;
		if (key === this.#key) return;
		this.#key = key;
		this.#spans = null;
		if (!media?.lyricsRef) return;
		void this.#read(media.lyricsRef)
			.then((raw) => {
				if (this.#key === key) this.#spans = stageSpans(raw, media.lyricsOffsetMs);
			})
			// An unreadable file has no lines: no break of it can be skipped.
			.catch(() => {});
	}

	/** `media`'s lines while it is the song loaded, else null (not read yet, or no timed lyrics). */
	spans(media: Media): Span[] | null {
		return this.#key === keyOf(media) ? this.#spans : null;
	}
}
