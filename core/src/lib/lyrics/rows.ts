// A lyric line's rows and its word-timed wipe, shared by the TV's lyric engine (ENC-TVF-010) and the singer's phone
// (G-24, #3694), so both draw the same words the same way (AR-06: neither surface imports the other's code). Pure
// but for `measureEdges`, which reads one Range per word. Times are seconds.

/** A timed word, as `$lib/tv/lyrics`'s `LyricWord` has it. */
export interface RowWord {
	word: string;
	start: number;
	end: number;
}

// CHARACTERS THAT WRITE NO SPACE BESIDE THEIR OWN KIND: Han, kana, and — through `scx`, Script_Extensions —
// the CJK punctuation and the prolonged-sound mark the UCD files under "Common", plus the fullwidth
// punctuation block with its Latin letters and digits left out. HANGUL IS DELIBERATELY ABSENT: Korean spaces
// its words like Latin does, so it is only "CJK" typographically.
const CJK_JOINS = /[\p{scx=Han}\p{scx=Hiragana}\p{scx=Katakana}！-／：-＠［-｀｛-･]/u;

const lastChar = (s: string | undefined): string | undefined => (s ? [...s].at(-1) : undefined);
const firstChar = (s: string | undefined): string | undefined => (s ? [...s][0] : undefined);

/**
 * Does a space belong between these two characters? `undefined` on either side is the edge of a line.
 *
 * ONE RULE FOR BOTH RENDERERS — the reel's inter-word gap and the text `lineFromWords` rebuilds — because a
 * Japanese line joined with spaces in one and without in the other would read as two different songs. A
 * CJK/Latin boundary KEEPS its space: the two scripts mix within a line of lyrics, and running them together
 * is unreadable either way.
 */
function spaceBetweenChars(before: string | undefined, after: string | undefined): boolean {
	if (before === undefined) return false;
	if (!CJK_JOINS.test(before)) return true; // Latin and Hangul space their words, end of line included
	return after !== undefined && !CJK_JOINS.test(after);
}

/** The separator rendered AFTER word `i` of a line: '' where the next CJK character joins straight on. */
export function wordGap(words: readonly Pick<RowWord, 'word'>[], i: number): string {
	return spaceBetweenChars(lastChar(words[i]?.word), firstChar(words[i + 1]?.word)) ? ' ' : '';
}

/** A line's words as one string, spaced by the same rule the reel renders them with. */
export function joinWords(words: readonly Pick<RowWord, 'word'>[]): string {
	return words.map((w, i) => (i === 0 ? '' : wordGap(words, i - 1)) + w.word).join('');
}

/** A word's time and where its letters sit in its row's text. */
interface TimedWord {
	start: number;
	end: number;
	from: number;
	to: number;
}
/** One row's span and words; `start` is its first word's start, so a second row starts later (TV-21's delay). */
export interface RowTiming {
	start: number;
	end: number;
	words: TimedWord[];
}

/** The split point of a too-long line: the word boundary nearest the middle of its text, never three rows. */
function splitAt(words: readonly RowWord[]): number {
	const text = words.map((w, i) => w.word + wordGap(words, i));
	const total = text.join('').trimEnd().length;
	let at = 0;
	let best = 0;
	let bestGap = Infinity;
	for (let i = 0; i < words.length - 1; i++) {
		at += text[i]!.length;
		const gap = Math.abs(total / 2 - at);
		if (gap < bestGap) [best, bestGap] = [i + 1, gap];
	}
	return best;
}

function rowOf(words: readonly RowWord[]): { text: string; timing: RowTiming } {
	let text = '';
	const timed = words.map((w, i) => {
		const from = text.length;
		text += w.word;
		const to = text.length;
		if (i < words.length - 1) text += wordGap(words, i);
		return { start: w.start, end: w.end, from, to };
	});
	return { text, timing: { start: timed[0]!.start, end: timed.at(-1)!.end, words: timed } };
}

/** TV-08: one row, or two split near the middle when the line is over `max` characters. */
export function splitRows(words: readonly RowWord[], max: number): { text: string; timing: RowTiming }[] {
	const text = words.map((w, i) => w.word + wordGap(words, i)).join('');
	if (text.trimEnd().length <= max || words.length < 2) return [rowOf(words)];
	const at = splitAt(words);
	return [rowOf(words.slice(0, at)), rowOf(words.slice(at))];
}

/** A word's left and right edge in its row, in px from the row's left. */
interface WordEdge {
	left: number;
	right: number;
}

/** TV-21: the wipe's keyframes for one row of `width` px: the clip reaches each word's left edge at its start and
 *  its right edge at its end, as offsets of the row's span; the fill holds still by the mirror. `hold` seconds past
 *  the last word, the row stays fully wiped (the offsets are then of the span and the hold).
 *  In % of the row, not px (#3678): a row is measured one line ahead at the dim size and wiped at the current line's
 *  bigger one, and a word's share of its row is the same at both. In px the clip started a third of the row in and ran
 *  at two thirds of the words' pace. */
export function rowKeyframes(
	row: RowTiming,
	edges: readonly WordEdge[],
	width: number,
	hold = 0
): { wipe: Keyframe[]; fill: Keyframe[] } {
	const span = Math.max(row.end - row.start, 0.001);
	const scale = span / (span + Math.max(hold, 0));
	const at = (t: number) => Math.min(1, Math.max(0, (t - row.start) / span)) * scale;
	const points: [number, number][] = [[0, 0]];
	row.words.forEach((w, i) => {
		const e = edges[i] ?? { left: 0, right: 0 };
		points.push([at(w.start), e.left], [at(w.end), e.right]);
	});
	if (scale < 1) points.push([scale, width]);
	points.push([1, width]);
	// Offsets must never go back; an edge never moves the clip backwards either.
	let o = 0;
	let x = 0;
	const steps = points.map(([offset, px]) => [(o = Math.max(o, offset)), (x = Math.max(x, px))] as const);
	// The uncovered share of the row, as a % shift: -100% hides it all, 0 shows it all.
	const left = (px: number) => +((Math.min(px, width) / Math.max(width, 0.001) - 1) * 100).toFixed(3) || 0;
	return {
		wipe: steps.map(([offset, px]) => ({ offset, transform: `translateX(${left(px)}%)` })),
		fill: steps.map(([offset, px]) => ({ offset, transform: `translateX(${-left(px) || 0}%)` }))
	};
}

/** Each word's edges in the row, one Range pass per word at build (TV-58), relative to the row's own box. */
export function measureEdges(text: Text, row: RowTiming): WordEdge[] {
	const box = (text.parentElement ?? (text.parentNode as Element)).getBoundingClientRect();
	const range = document.createRange();
	return row.words.map((w) => {
		range.setStart(text, Math.min(w.from, text.length));
		range.setEnd(text, Math.min(w.to, text.length));
		const r = range.getBoundingClientRect();
		return { left: r.left - box.left, right: r.right - box.left };
	});
}
