// D-28 and D-41's Room > Screens routes, for the probes that list screens or act on one as a page's session.
import type { APIResponse, Locator, Page } from '@playwright/test';
import type { Screen } from '../../../src/lib/contract/screens';

/** One D-41 row, with what the probes read off the old Screens page: `name` is the given name or "Screen N" by join
 *  order (the page's number while no screen has left), `isTv` the seat, `show` what it shows, and `canBeTv` false
 *  for a cookieless screen (`s<socket key>`), which can never hold the seat. */
export interface ProbeScreen {
	id: string;
	name: string;
	isTv: boolean;
	show: Screen['shows'];
	status: Screen['status'];
	canBeTv: boolean;
}

/** GET /api/room/screens' rows, main first then by when each joined. Only the screens open now, as the Screens page
 *  lists them, unless `all` (removed and away ones too). */
export async function screenRows(page: Page, { all = false } = {}): Promise<ProbeScreen[]> {
	const rows = ((await (await page.request.get('/api/room/screens')).json()) as { data: Screen[] }).data;
	const byJoin = [...rows].sort((a, b) => a.joinedAt.localeCompare(b.joinedAt));
	return rows
		.map((s) => ({
			id: s.id,
			name: s.name ?? `Screen ${byJoin.indexOf(s) + 1}`,
			isTv: s.main,
			show: s.shows,
			status: s.status,
			canBeTv: !/^s\d+$/.test(s.id)
		}))
		.filter((s) => all || s.status === 'ok');
}

/** C-08's open row for the screen named `name`, opened in place on /room/screens (the host's control since #2821;
 *  ENC-NGSET-005). */
export async function openScreenRow(page: Page, name: string): Promise<Locator> {
	await page.goto('/room/screens');
	await page
		.locator('[data-region="screen-list"]')
		.getByRole('button', { name: new RegExp(`^${name}`), expanded: false })
		.click();
	const open = page.locator('[data-region="screen-open"]');
	await open.waitFor();
	return open;
}

/** C-08's Show in that row, in the order C-08 draws them: Lyrics and line, Lyrics, Up next. */
export const showsPicker = (open: Locator): Locator => open.getByRole('group', { name: 'Show' }).getByRole('radio');

export type ScreenAction = 'rename' | 'show' | 'remove' | 'restore' | 'resync' | 'make-tv' | 'reload';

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
