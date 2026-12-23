// G-18 AT-04: a cold `/now` that crosses the 64em split before the room comes in still opens its drawer. Crossing
// remounts the page with no new navigation; the drawer waited for one, so it never opened.
import { test, expect } from '../../world/flow-room';

const DRAWER = '[data-drawer]';

test('G-18 AT-04: a cold /now resized across 64em before its first snapshot still opens the drawer', async ({
	room
}) => {
	const { guest } = await room.open('theo', { guest: '/search', host: '/search', tv: '/tv' });
	const page = guest.page;
	let release = () => {};
	const gate = new Promise<void>((go) => (release = go));
	let opened = () => {};
	const socket = new Promise<void>((go) => (opened = go));
	// The socket opens, but the server's frames wait at the gate: no snapshot until the page has been resized.
	await page.routeWebSocket(/\/ws\?role=phone/, (ws) => {
		opened();
		const server = ws.connectToServer();
		ws.onMessage((m) => server.send(m));
		server.onMessage(async (m) => {
			await gate;
			ws.send(m);
		});
	});
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto('/now');
	await socket; // the app is up and the router has run, on the phone shell
	await page.setViewportSize({ width: 1280, height: 800 });
	await expect(page.locator(DRAWER)).toHaveCount(0);
	release();
	await expect(page.locator(DRAWER)).toBeVisible({ timeout: 10_000 });
});
