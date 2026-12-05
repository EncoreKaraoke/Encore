// C-23-AT-02 on an ENCORE_FIXTURES=1 build (#2609): `/room/host` at Theo's in each of its five states, host,
// lock-all, pending, nobody and other, passes quality(page) at 320, 390, 768 and 1280, 100 % and 130 % text; at 1280
// the split view's Host row is the page. The fixture reaches open sockets only (D-32), so the page is watched and
// reloaded first, then each state is loaded onto it.
import type { Page } from '@playwright/test';
import { test, expect } from '../../world/flow-room';
import { quality, watchQuality, formatFailures } from '../../../parity/quality';
import { en } from '$lib/copy/en';

const SIZES = {
	p320: { width: 320, height: 640 },
	p390: { width: 390, height: 844 },
	t768: { width: 768, height: 1024 },
	w1280: { width: 1280, height: 800 }
} as const;
// `host=me` keeps a state's locks and invite on this phone (fixtures.ts); `none` and Alex are the other two views.
const STATES: { name: string; state?: string; host: 'me' | 'none' | 'alex' }[] = [
	{ name: 'host', host: 'me' },
	{ name: 'lock-all', state: 'lock-all', host: 'me' },
	{ name: 'pending', state: 'handover-pending', host: 'me' },
	{ name: 'nobody', host: 'none' },
	{ name: 'other', host: 'alex' }
];

const setText = (page: Page, pct: 100 | 130) =>
	page.evaluate((p) => (document.documentElement.style.fontSize = p === 100 ? '' : `${p}%`), pct);

test('C-23-AT-02: every state of /room/host passes quality at 320/390/768/1280 × 100/130 %, and at 1280 its Host row is current', async ({
	room
}) => {
	test.setTimeout(300_000);
	const { guest } = await room.open('theo', { guest: '/room/host', host: '/room', tv: '/tv' });
	const page = guest.page;
	await watchQuality(page);
	await page.reload();
	await expect(page.locator('[data-screen="C-23"]')).toBeVisible();
	const failures: string[] = [];
	for (const s of STATES) {
		await room.load('theo', s.state, { host: s.host });
		await expect(page.locator('[data-screen="C-23"] [data-region="room-head"]')).toBeVisible();
		for (const [size, vp] of Object.entries(SIZES)) {
			await page.setViewportSize(vp);
			for (const text of [100, 130] as const) {
				await setText(page, text);
				await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
				// Wide, the rail's brand line is the product's name (OD-20), as you-phone and you-night allow it.
				const wide = size === 'w1280';
				const q = await quality(page, {
					surface: wide ? 'wide' : 'phone',
					skip: ['focus'],
					...(wide ? { encoreAllowed: [en.nav.brand] } : {})
				});
				if (q.length) failures.push(`${s.name} ${size} t${text}:\n${formatFailures(q)}`);
			}
		}
		// C-23 §3: at 1280 the split view marks Host as the page.
		await page.setViewportSize(SIZES.w1280);
		await setText(page, 100);
		const hostRow = page.locator('[data-region="room-areas"] [data-region="areas-host"] a');
		await expect(hostRow, `${s.name}: the Host row is current`).toHaveAttribute('aria-current', 'page');
	}
	expect(failures, failures.join('\n\n')).toEqual([]);
});
