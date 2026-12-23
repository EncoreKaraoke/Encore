// ENC-NGF-003: which way a navigation moves, for push.ts. Apart from it so a unit test needs no SvelteKit.

export type Move = 'in' | 'out';

/** Into a page pushed from a `data-push` link (`clicked`, its path and query) or Forward to one; out of one by Back.
 *  `pushed` holds the pages pushed in this document. Anything else is no move. */
export function moveOf(
	nav: { type: string; delta?: number; from: string; to: string },
	clicked: string | null,
	pushed: ReadonlySet<string>
): Move | null {
	const { type, delta = 0, from, to } = nav;
	if (type !== 'popstate') return clicked === to ? 'in' : null;
	if (delta > 0 && pushed.has(to)) return 'in';
	if (delta < 0 && pushed.has(from)) return 'out';
	return null;
}
