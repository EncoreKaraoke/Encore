// ENC-NGW-001: the wide canvas's own words (wide.md §5). Everything else on it is the phone's.
export const wide = {
	search: (name: string) => `What’ll you sing, ${name}?`,
	roomLabel: (n: number) => `Room · ${n} here`,
	line: 'Line',
	foldLine: 'Collapse Line',
	openLine: 'Open Line',
	/** ENC-NGW-002 (F-101): every Add's toast on the canvas, with See. */
	added: (round: number) => `Added · round ${round}`,
	see: 'See',
	/** The Tonight bar for a screen reader: your songs by their place in the line. */
	tonightSr: (places: readonly number[]) =>
		places.length ? `Your songs are ${places.join(', ')} in line` : 'None of your songs are in line'
} as const;
