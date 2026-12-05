// The host's words editor (proposal 32, PR 2): the song's lines as one box, one line per row, and back.
// Its editor left with the old song page at G-05's switch; Words comes back with A-12 in phase 7.

/** One of the document's lines, with when it starts (seconds; null when untimed). */
export interface TimedLine {
	text: string;
	start: number | null;
}

/** The document's lines in its own order. Its raw lines, never the TV's re-split rows, so an untouched line pairs
 *  with its old slot when the worker re-times the fix. Untrusted: junk drops out. */
export function timedLines(raw: unknown): TimedLine[] {
	const lines = raw && typeof raw === 'object' ? (raw as { lines?: unknown }).lines : undefined;
	if (!Array.isArray(lines)) return [];
	return lines.flatMap((l) => {
		if (!l || typeof l !== 'object') return [];
		const { text, words, start } = l as { text?: unknown; words?: unknown; start?: unknown };
		const said =
			typeof text === 'string' && text.trim()
				? text
				: Array.isArray(words)
					? words.flatMap((w) => (typeof w?.word === 'string' ? [w.word.trim()] : [])).join(' ')
					: '';
		const at = typeof start === 'number' && Number.isFinite(start) && start >= 0 ? start : null;
		return said.trim() ? [{ text: said.trim(), start: at }] : [];
	});
}

/** The lines as the host edits them. */
export const editableLines = (raw: unknown): string[] => timedLines(raw).map((l) => l.text);

/** A line's start as the laptop preview prints it, "1:05"; a dash when untimed. */
export function lineTime(start: number | null): string {
	if (start === null) return '–';
	const s = Math.floor(start);
	return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** The box back as the words to save: one per row, blank rows dropped. */
export function draftLines(draft: string): { text: string }[] {
	return draft.split('\n').flatMap((l) => (l.trim() ? [{ text: l.trim() }] : []));
}
