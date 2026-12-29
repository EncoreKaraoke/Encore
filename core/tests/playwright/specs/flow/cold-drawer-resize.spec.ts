// G-18 AT-04: a cold `/now` that crosses onto the canvas before the room comes in still opens its song card, there
// Now in place (#6040). Crossing remounts the page with no new navigation; the card waited for one, so it never opened.
import { test, expect } from '../../world/flow-room';

const NOWV = '[data-region="now-in-place"]';

test('G-18 AT-04: a cold /now resized onto the canvas before its first snapshot still opens Now in place', async ({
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
	await expect(page.locator(NOWV)).toHaveCount(0);
	release();
	await expect(page.locator(NOWV)).toBeVisible({ timeout: 10_000 });
	await expect(page.locator('[data-drawer]')).toHaveCount(0);
});
