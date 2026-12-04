// D-28's Room > Screens routes, for the probes that list screens or act on one as a page's session.
import type { APIResponse, Page } from '@playwright/test';
import type { ScreenRow } from '../../../src/lib/screens';

/** GET /api/room/screens' rows. */
export async function screenRows(page: Page): Promise<ScreenRow[]> {
	return ((await (await page.request.get('/api/room/screens')).json()) as { data: { screens: ScreenRow[] } }).data
		.screens;
}

export type ScreenAction = 'rename' | 'show' | 'remove' | 'restore' | 'make-tv' | 'reload';

/** One change to screen `id`: `name` for a rename, `shows` ('all' | 'board' | 'words') for a layout. */
export function screenAct(
	page: Page,
	action: ScreenAction,
	id: string,
	extra: { name?: string; shows?: string } = {}
): Promise<APIResponse> {
	const at = `/api/room/screens/${encodeURIComponent(id)}`;
	if (action === 'rename') return page.request.patch(at, { data: { name: extra.name } });
	if (action === 'show') return page.request.patch(at, { data: { shows: extra.shows } });
	if (action === 'remove') return page.request.delete(at);
	return page.request.post(`${at}/${action}`, { data: {} });
}
