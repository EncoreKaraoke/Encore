// #5274: `me.isAdmin` comes from the phone's own admin session cookies, the admin routes' check, never a client claim.
// It is what shows Open in Admin and Hide for the room on the admin's own phone.
import type { Browser } from '@playwright/test';
import { test, expect } from '../../world/fixtures';
import { TEST_HOST_KEY } from '../../world/core';
import { joinData } from '../../world/join';

/** A phone's `me.isAdmin` from its first socket snapshot, and from `PATCH /api/me` (null when it is not joined). */
async function isAdminOn(browser: Browser, baseURL: string, code: string, o: { admin: boolean; joined: boolean }) {
	const ctx = await browser.newContext({ baseURL });
	try {
		if (o.admin)
			expect((await ctx.request.post('/api/admin/session', { data: { key: TEST_HOST_KEY } })).status()).toBe(200);
		if (o.joined)
			expect((await ctx.request.post('/api/join', { data: joinData(code, o.admin ? 'Ada' : 'Gus') })).ok()).toBe(true);
		const page = await ctx.newPage();
		await page.goto('/health');
		const socket = await page.evaluate(
			() =>
				new Promise<boolean>((resolve, reject) => {
					const ws = new WebSocket(`${location.origin.replace('http', 'ws')}/ws`);
					ws.onopen = () => ws.send(JSON.stringify({ t: 'hello', start: true }));
					ws.onmessage = (m) => {
						const f = JSON.parse(m.data as string);
						if (f.t === 'snapshot') resolve(f.room.me.isAdmin);
					};
					ws.onerror = () => reject(new Error('socket error'));
				})
		);
		// A profile write answers with this phone's `me` (meFor); one that changes nothing writes nothing.
		const me = await ctx.request.patch('/api/me', { data: {} });
		const http = me.ok() ? ((await me.json()) as { data: { isAdmin: boolean } }).data.isAdmin : null;
		return { socket, http };
	} finally {
		await ctx.close();
	}
}

test('#5274: the admin’s session gives its phone isAdmin; a guest and a phone with no cookie read false', async ({
	world,
	browser
}) => {
	const at = (admin: boolean, joined: boolean) => isAdminOn(browser, world.baseURL, world.code, { admin, joined });
	expect(await at(true, true)).toEqual({ socket: true, http: true });
	expect(await at(false, true)).toEqual({ socket: false, http: false });
	expect(await at(false, false)).toEqual({ socket: false, http: null });
});
