// The host's words editor (proposal 32, PR 2): the song's lines as one box, one line per row, and back.
// See docs/FRONTEND.md#the-song-page.

/** The document's lines as the host edits them, in its own order. Its raw lines, never the TV's re-split rows,
 *  so an untouched line pairs with its old slot when the worker re-times the fix. Untrusted: junk drops out. */
export function editableLines(raw: unknown): string[] {
	const lines = raw && typeof raw === 'object' ? (raw as { lines?: unknown }).lines : undefined;
	if (!Array.isArray(lines)) return [];
	return lines.flatMap((l) => {
		if (!l || typeof l !== 'object') return [];
		const { text, words } = l as { text?: unknown; words?: unknown };
		const said =
			typeof text === 'string' && text.trim()
				? text
				: Array.isArray(words)
					? words.flatMap((w) => (typeof w?.word === 'string' ? [w.word.trim()] : [])).join(' ')
					: '';
		return said.trim() ? [said.trim()] : [];
	});
}

/** The box back as `/api/lyrics-edit`'s lines: one per row, blank rows dropped. */
export function draftLines(draft: string): { text: string }[] {
	return draft.split('\n').flatMap((l) => (l.trim() ? [{ text: l.trim() }] : []));
}
