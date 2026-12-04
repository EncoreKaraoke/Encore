// C11 lyric stage shapes (02 C11, T-04 §4). The static shell takes lines already built; the live engine
// (ENC-TVF-010, lyricsEngine.ts) builds them from the LyricDoc and drives them from the SongClock.
import type { PersonView } from '$lib/party/types';

export type LineRole = 'prev' | 'cur' | 'next' | 'far';
/** Who sings a duet line (03 D-47): the singer, the partner, both, or not a duet line. */
export type LinePart = 'a' | 'b' | 'both' | null;

/** shortcut: rows come pre-split (TV-08) and words unmeasured; the engine measures word edges (TV-20, TV-21). */
export interface BuiltLine {
	id: string;
	rows: [string] | [string, string];
	part: LinePart;
}

export interface StageCheers {
	people: number;
	/** The 2 newest. */
	recent: PersonView[];
	wave: boolean;
}

/** The join mark's data. `qrPath` is the one `<path>` of the server's QR SVG, `qrSize` its module count. */
export interface StageRoom {
	code: string;
	qrPath: string;
	qrSize: number;
}
