// ENC-NGW-007 (wide.md §4 Search): on the canvas the top band's field is Search's own. Focus takes the centre column
// to `/search` (Recent and Searched tonight in place of the shelves); what is typed there runs through the Search page
// mounted under it, which hands the band its handlers while it is the page.

/** What the band's field asks of the Search page under it. */
export interface BandSearchPage {
	/** The field's report, 150 ms after the last key, or its clear ×. */
	input(q: string): void;
	keydown(e: KeyboardEvent): void;
}

class BandSearch {
	/** The band field's text. */
	value = $state('');
	/** The Search page while it is the centre column's; else null. */
	page = $state<BandSearchPage | null>(null);

	/** Search mounts under the band: the field shows its query and reports to it. Returns the unmount. */
	attach(page: BandSearchPage, q: string): () => void {
		this.page = page;
		this.value = q;
		return () => {
			if (this.page !== page) return;
			this.page = null;
			this.value = '';
		};
	}
}

export const bandSearch = new BandSearch();
