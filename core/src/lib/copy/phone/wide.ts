// ENC-NGW-001: the wide canvas's own words (wide.md §5). Everything else on it is the phone's.
export const wide = {
	search: (name: string) => `What’ll you sing, ${name}?`,
	/** ENC-NGW-007: Search in place, in the next-gen Search's words (search.md §5), which the phone takes up with
	 *  ENC-NGSR-001 and -002. */
	find: {
		recent: 'Recent',
		tonight: 'Searched tonight',
		noMatch: (q: string) => `No match for "${q}"`,
		try: 'Try',
		error: "Search didn't load",
		paused: 'Online search paused · songs here only'
	},
	roomLabel: (n: number) => `Room · ${n} here`,
	line: 'Line',
	foldLine: 'Collapse Line',
	openLine: 'Open Line',
	yours: 'Yours',
	/** The Tonight bar for a screen reader: your songs by their place in the line. */
	tonightSr: (places: readonly number[]) =>
		places.length ? `Your songs are ${places.join(', ')} in line` : 'None of your songs are in line'
} as const;
