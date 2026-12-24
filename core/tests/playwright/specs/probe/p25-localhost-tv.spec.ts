// P25: the README's TV path. On the machine plugged into the TV, open http://localhost:<port>/tv: the new TV's
// "go to" line names the box's home-network address (never Docker's bridge), its QR encodes that address, the startup
// line names the same address, and the admin's Network and joining (A-14), opened on that machine, offers every address
// as a one-tap choice that the TV follows. This core binds 127.0.0.1 and has no LAN, so ENCORE_TEST_INTERFACES stands in for the
// interface list: what this proves is the pick and its surfaces, not that a phone reaches the box.
// `SHOT_DIR=<dir>` also writes the TV at 1920x1080 and A-14 at 390 and 320.
import { test, expect } from '../../world/fixtures';
import { soundOn } from '../../world/tv-room';
import { t } from '$lib/copy/en-tv';
import type { Browser, Page } from '@playwright/test';
import type { World } from '../../world/fixtures';

const ipv4 = (address: string) => ({ address, family: 'IPv4', internal: false, netmask: '255.255.255.0' });
test.use({
	coreEnv: {
		ENCORE_TEST_INTERFACES: JSON.stringify({
			lo: [{ ...ipv4('127.0.0.1'), internal: true }],
			docker0: [ipv4('192.168.99.1')],
			eth0: [ipv4('172.17.0.5')],
			wlan0: [ipv4('192.168.1.20')],
			usb0: [ipv4('192.168.1.21')]
		})
	}
});

const shot = async (page: Page, name: string) => {
	if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png` });
};

/** The new TV at `origin`, sound already on so T-07 does not cover it, keeping every frame its socket receives: the QR
 *  is a path drawn from the snapshot's `joinUrl`, so the frames are where the URL it encodes can be read. */
async function openNextTv(browser: Browser, world: World, origin: string) {
	const ctx = await browser.newContext({ baseURL: origin, viewport: { width: 1920, height: 1080 } });
	await ctx.addCookies([{ ...world.tvCookie, url: origin }]);
	await ctx.addInitScript(soundOn);
	const tv = await ctx.newPage();
	const frames: string[] = [];
	tv.on('websocket', (ws) =>
		ws.on('framereceived', (f) => void (typeof f.payload === 'string' && frames.push(f.payload)))
	);
	await tv.goto(`/tv?ui=next&room=${world.code}`);
	return { ctx, tv, frames };
}

test('a TV opened at localhost advertises the home-network address, and A-14 offers each one', async ({
	world,
	browser
}) => {
	test.setTimeout(120_000);
	const port = new URL(world.baseURL).port;
	const lan = `192.168.1.20:${port}`;

	// The startup line names the address phones should open, not 0.0.0.0 or 127.0.0.1. Soft, like the TV checks below,
	// so a regression reports every surface that is wrong rather than only the first.
	expect.soft(world.core.log()).toContain(`Encore on http://${lan} (open /tv on the TV)`);

	for (const host of ['localhost', '127.0.0.1']) {
		const { ctx, tv, frames } = await openNextTv(browser, world, `http://${host}:${port}`);
		// The TV prints the address as people type it, with no scheme (DL-BLD-87, #3860); the QR's URL keeps it.
		await expect.soft(tv.locator('[data-screen="T-01"]')).toContainText(t.tv.t01.address(lan).join(''));
		await expect.poll(() => frames.join('')).toContain(`"joinUrl":"http://${lan}/join/${world.code}"`);
		await shot(tv, `tv-attract-${host}-1920`);
		await ctx.close();
	}

	// The host, at the TV machine's keyboard: join at localhost, then open the admin's Network and joining there.
	const origin = `http://localhost:${port}`;
	const host = await browser.newContext({ baseURL: origin, viewport: { width: 390, height: 844 } });
	const phone = await host.newPage();
	await world.joinAs(phone, 'Host');
	// Somebody joined, so the TV shows Between, whose QR (#6052: no typed address) encodes the address too.
	const { ctx: lobby, tv, frames } = await openNextTv(browser, world, origin);
	await expect(tv.locator('[data-screen="T-02"] [data-box="vis"] svg.qr')).toBeVisible({ timeout: 15_000 });
	await expect.poll(() => frames.join('')).toContain(`"joinUrl":"http://${lan}/join/${world.code}"`);
	await shot(tv, 'tv-lobby-1920');

	// Only the admin picks the join address, on A-14 (This machine's Joining went there with #2177).
	await world.becomeHost(phone);
	await phone.goto('/admin/network');
	const radio = (address: string) =>
		phone.getByRole('radio', { name: new RegExp(`^http://${address.replace(/\./g, '\\.')}`) });
	const use20 = radio(lan);
	const use21 = radio(`192.168.1.21:${port}`);
	await expect(use20).toBeVisible();
	await expect(use21).toBeVisible();
	// Docker's bridge and the 172.x NAT address are never offered.
	await expect(phone.getByRole('radio', { name: /^http:\/\/(192\.168\.99\.|172\.)/ })).toHaveCount(0);
	await shot(phone, 'admin-network-390');
	await phone.setViewportSize({ width: 320, height: 844 });
	await shot(phone, 'admin-network-320');
	await phone.setViewportSize({ width: 390, height: 844 });

	// One tap saves it, and the TV's QR follows.
	await use21.click();
	await expect(use21).toBeChecked();
	await expect
		.poll(async () => {
			frames.length = 0;
			await tv.goto(`/tv?ui=next&room=${world.code}`);
			await tv.locator('[data-screen="T-02"]').waitFor();
			return frames.join('');
		})
		.toContain(`"joinUrl":"http://192.168.1.21:${port}/join/${world.code}"`);
	await lobby.close();
	await host.close();
});
