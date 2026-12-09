// T-04's bottom band host chip (sections 3 and 4, TVS-20, R4C-26): inline before the join mark, it gives way when Next
// up's title would be cut under 8 em. The chip is in Who's here too, so the title wins. Pure, so it is a unit test.

/** Whether the chip shows. `title` and `scroll` are the title's shown and whole widths, `em` its font size. `chip` is
 *  null while the chip shows, or, while it is hidden, the width it and its gap took: the title would lose that. */
export function hostFits(m: { title: number; scroll: number; em: number; chip: number | null }): boolean {
	const room = m.chip === null ? m.title : m.title - m.chip;
	return m.scroll <= room + 0.5 || room >= 8 * m.em;
}
