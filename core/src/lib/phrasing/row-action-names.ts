// The ONE wording for a list row's song as a screen reader hears it. A list renders the same buttons once per row, so
// a name without the song is the same name N times. The old Queue tab's per-row button names went with `/queue`.

/** The song as a row shows it: the title, and the artist when the row shows one. */
export function songRef(title: string, artist?: string | null): string {
	return artist ? `${title} by ${artist}` : title;
}
