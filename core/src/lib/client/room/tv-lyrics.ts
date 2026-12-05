// C-04 TV look: lyrics: the timing's words and the preview's sung part. Pure, so unit-tested.
// See docs/FRONTEND.md#c-04-tv-look-lyrics.
import { t } from '$lib/copy';

const k = t.room.tvLyrics;

/** The stepper's value: "+0.3 s", "−0.3 s" (U+2212), "0.0 s" (C-04 §8). */
export function signedSeconds(nudge: number): string {
	const n = Math.round(nudge * 10) / 10;
	return `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toFixed(1)} s`;
}

/** The stepper's sub line: "Words right on time", "Words 0.3 s later", "Words 0.3 s earlier". */
export function nudgeText(nudge: number): string {
	const n = Math.round(nudge * 10) / 10;
	if (n === 0) return k.onTime;
	return n > 0 ? k.laterBy(n.toFixed(1)) : k.earlierBy(Math.abs(n).toFixed(1));
}

/** The preview's current line, split where the singer is: the sung 55 %, cut back to the last space (app.js:1504). */
export function sungSplit(line: string, sung = 0.55): [string, string] {
	const at = Math.round(line.length * sung);
	const space = line.lastIndexOf(' ', at);
	const cut = space > 0 ? space : at;
	return [line.slice(0, cut), line.slice(cut)];
}
