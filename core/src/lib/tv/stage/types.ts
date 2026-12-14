// C11 lyric stage shapes (02 C11, T-04 §4). The static shell takes lines already built; the live engine
// (ENC-TVF-010, lyricsEngine.ts) builds them from the LyricDoc and drives them from the SongClock.
import type { RowTiming } from './lyricsEngine';

export type LineRole = 'prev' | 'cur' | 'next' | 'far';
/** Who sings a duet line (03 D-47): the singer, the partner, both, or not a duet line. */
export type LinePart = 'a' | 'b' | 'both' | null;

/** A line as the stage draws it: one row, or as many as fit its column (TV-08). The engine's `buildLines` adds its
 *  time span and each row's word timings, which its WAAPI wipe reads (TV-21); the gallery's still lines carry none. */
export interface BuiltLine {
	id: string;
	rows: [string, ...string[]];
	part: LinePart;
	start?: number;
	end?: number;
	timing?: RowTiming[];
	/** The whole line's reading (proposal 46) and its English (proposal 49), as the lyrics carry them. */
	reading?: string;
	english?: string;
	/** The reading's own wipe (#5492): each word's time and its slice of `reading`. Absent, the reading stays still. */
	readingTiming?: RowTiming;
}

/** The join mark's data. `qrPath` is the one `<path>` of the server's QR SVG, `qrSize` its module count. */
export interface StageRoom {
	code: string;
	qrPath: string;
	qrSize: number;
	/** The server's own viewBox (its quiet zone included), when the path is read off `room.qrSvg`. */
	viewBox?: string;
}
