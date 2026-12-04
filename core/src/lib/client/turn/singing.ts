// G-24 §3.3 Singing, the pure parts: where the song is now, and which lyric line the card shows. The phone follows the
// server's playhead (`positionSec` at `positionAt`, D-37) and reads the turn's `LyricDoc`, the same lines the TV shows
// (D-47); it never reads beat data on the singer's own phone (AR-41).
import type { LyricLine, Now } from '$lib/contract/state';

/** The turn's lyrics, as the TV reads them: each line with its duet part for this turn (D-47). */
export const turnLyricsUrl = (turnId: string): string => `/api/tv/turns/${encodeURIComponent(turnId)}/lyrics`;

/** Seconds into the song at `clockMs`: moving while it plays, held while paused, never past its length. */
export function positionAt(
	now: Pick<Now, 'state' | 'positionSec' | 'positionAt' | 'durationSec'>,
	clockMs: number
): number {
	const moving = now.state === 'playing' || now.state === 'instrumental';
	const sec = moving ? now.positionSec + Math.max(0, clockMs - Date.parse(now.positionAt)) / 1000 : now.positionSec;
	return Math.min(Math.max(0, sec), now.durationSec || Infinity);
}

export interface LyricAt {
	/** The line being sung, or null before the first. */
	current: LyricLine | null;
	/** The one after it (the first line before the song's words start). */
	next: LyricLine | null;
	/** How far through the current line, 0 to 1, for its pink fill. */
	fill: number;
}

/** The card's two lines at `sec` (§3.3 row 5): the last line that has started, and the one after it. */
export function lyricAt(lines: readonly LyricLine[], sec: number): LyricAt {
	const ms = sec * 1000;
	let i = -1;
	for (let j = 0; j < lines.length; j++) if (lines[j]!.startMs <= ms) i = j;
	const current = i >= 0 ? lines[i]! : null;
	const next = lines[i + 1] ?? null;
	const span = current ? current.endMs - current.startMs : 0;
	const fill = !current ? 0 : span > 0 ? Math.min(1, Math.max(0, (ms - current.startMs) / span)) : 1;
	return { current, next, fill };
}
