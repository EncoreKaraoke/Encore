import type { Locator, Page } from '@playwright/test';

/** A Room settings page, found by its name at any size. Alone it is the page's h1; in the wide canvas it opens on
 *  the right of the two panes (ENC-NGSET-014, NG-072), a region named by the lit row with no title of its own. */
export const roomPageNamed = (page: Page, name: string | RegExp): Locator =>
	page
		.getByRole('heading', { level: 1, name })
		.or(page.locator('[data-region="settings-split"]').getByRole('region', { name }));
