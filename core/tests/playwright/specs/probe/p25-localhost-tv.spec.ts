// P25: the README's TV path. On the machine plugged into the TV, open http://localhost:<port>/tv: the new TV's
// "go to" line names the box's home-network address (never Docker's bridge), its QR encodes that address, the startup
// line names the same address, and Settings -> This machine, opened on that machine, offers every address as a one-tap
// choice that the TV follows. This core binds 127.0.0.1 and has no LAN, so ENCORE_TEST_INTERFACES stands in for the
// interface list: what this proves is the pick and its surfaces, not that a phone reaches the box.
// `SHOT_DIR=<dir>` also writes the TV at 1920x1080 and Settings at 390 and 320.
import { test, expect } from '../../world/fixtures';
import { soundOn } from '../../world/tv-room';
import { UNREACHABLE_JOIN } from '../../../../src/lib/tv/join-address';
import { t } from '$lib/copy/en-tv';
import type { Browser, Page } from '@playwright/test';
import type { World } from '../../world/fixtures';

const ipv4 = (address: string) => ({ address, family: 'IPv4', internal: false, netmask: '255.255.255.0' });
test.use({
	coreEnv: {
		ENCORE_PREVIEW_UI: '1',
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

test('a TV opened at localhost advertises the home-network address, and Settings offers each one', async ({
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
		// The new TV prints the address phones type with its scheme, `http://`, where the old TV dropped it.
		await expect.soft(tv.locator('[data-screen="T-01"]')).toContainText(t.tv.t01.address(`http://${lan}`).join(''));
		await expect.poll(() => frames.join('')).toContain(`"joinUrl":"http://${lan}/join/${world.code}"`);
		await shot(tv, `tv-attract-${host}-1920`);
		await ctx.close();
	}

	// The host, at the TV machine's keyboard: join at localhost, then open Settings -> This machine there.
	const origin = `http://localhost:${port}`;
	const host = await browser.newContext({ baseURL: origin, viewport: { width: 390, height: 844 } });
	const phone = await host.newPage();
	await world.joinAs(phone, 'Host');
	// Somebody joined, so the TV shows its lobby, whose warm-up join card names the address too.
	const { ctx: lobby, tv } = await openNextTv(browser, world, origin);
	const lobbyScreen = tv.locator('[data-screen="T-02"]');
	await expect(lobbyScreen).toContainText(t.tv.t02.joinAt(`http://${lan}`));
	await shot(tv, 'tv-lobby-1920');

	// Only the host picks the join address: a guest reads this scope locked.
	await world.becomeHost(phone);
	await phone.goto('/settings/server');
	await expect(phone).toHaveURL(/\/settings\/server$/);
	const use20 = phone.getByRole('button', { name: `Use ${lan}` });
	const use21 = phone.getByRole('button', { name: `Use 192.168.1.21:${port}` });
	await expect(use20).toBeVisible();
	await expect(use21).toBeVisible();
	// Docker's bridge and the 172.x NAT address are never offered.
	await expect(phone.getByRole('button', { name: /^Use 192\.168\.99\.|^Use 172\./ })).toHaveCount(0);
	// What an empty field means is the field's own placeholder (#1468).
	await expect(phone.locator('#join-origin')).toHaveAttribute('placeholder', `http://${lan}`);
	await expect(phone.getByText(UNREACHABLE_JOIN)).toHaveCount(0);
	await phone.locator('#joining').scrollIntoViewIfNeeded();
	await shot(phone, 'settings-server-390');
	await phone.setViewportSize({ width: 320, height: 844 });
	await phone.locator('#joining').scrollIntoViewIfNeeded();
	await shot(phone, 'settings-server-320');
	await phone.setViewportSize({ width: 390, height: 844 });

	// One tap saves it: the field shows it, its own button goes, and the TV's join card follows.
	await use21.click();
	await expect(phone.locator('#join-origin')).toHaveValue(`http://192.168.1.21:${port}`);
	await expect(use21).toHaveCount(0);
	await expect
		.poll(async () => {
			await tv.goto(`/tv?ui=next&room=${world.code}`);
			return lobbyScreen.innerText();
		})
		.toContain(t.tv.t02.joinAt(`http://192.168.1.21:${port}`));
	await lobby.close();
	await host.close();
});
