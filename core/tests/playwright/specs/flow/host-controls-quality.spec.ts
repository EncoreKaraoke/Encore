// C-23-AT-02 on an ENCORE_FIXTURES=1 build (#2609): `/room/host` at Theo's in each of its five states, host,
// lock-all, pending, nobody and other, passes quality(page) at 320, 390, 768 and 1280; at 1280 Room settings' list
// beside it lights its row (ENC-NGSET-014). The fixture reaches open sockets only (D-32), so the page is watched and
// reloaded first, then each state is loaded onto it.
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
// ENC-NGSET-008: the page no longer shows a pending invite (Make host waits on the person page), so `pending` is the
// host's view with an invite outstanding.
const STATES: { name: string; state?: string; host: 'me' | 'none' | 'alex' }[] = [
	{ name: 'host', host: 'me' },
	{ name: 'lock-all', state: 'lock-all', host: 'me' },
	{ name: 'pending', state: 'handover-pending', host: 'me' },
	{ name: 'nobody', host: 'none' },
	{ name: 'other', host: 'alex' }
];

test('C-23-AT-02: every state of /room/host passes quality at 320/390/768/1280, and at 1280 its Host row is current', async ({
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
		// Its page; the head is its own alone and Room settings' beside the list (ENC-NGSET-014).
		await expect(page.locator('[data-screen="C-23"]')).toBeVisible();
		for (const [size, vp] of Object.entries(SIZES)) {
			await page.setViewportSize(vp);
			await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
			// Wide, the rail's brand line is the product's name (OD-20), as you-phone and you-night allow it.
			const wide = size === 'w1280';
			const q = await quality(page, {
				surface: wide ? 'wide' : 'phone',
				skip: ['focus'],
				...(wide ? { encoreAllowed: [en.nav.brand] } : {})
			});
			if (q.length) failures.push(`${s.name} ${size}:\n${formatFailures(q)}`);
		}
		// NG-072's two panes (ENC-NGSET-014): at 1280 the list beside the page lights its row, Who can do what, which
		// is the host's only (AT-SET-11).
		if (s.host === 'me')
			await expect(
				page
					.locator('[data-region="settings-split"] nav')
					.getByRole('link', { name: new RegExp(`^${en.room.hub.who}`) })
			).toHaveAttribute('aria-current', 'page');
	}
	expect(failures, failures.join('\n\n')).toEqual([]);
});
