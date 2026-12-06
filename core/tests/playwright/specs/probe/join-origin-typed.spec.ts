// #1460: a join address the host TYPES on Settings -> This machine reaches an open TV's lobby live, as a tapped
// "Use <address>" choice does (p25). The field commits on change, so typing then leaving the field is the commit. On
// the new TV the address is the warm-up lobby's join card ("Join at …"), so the night is held at warm-up.
import { test, expect } from '../../world/fixtures';
import { SEL } from '../../world/selectors';

test.use({ coreEnv: { ENCORE_PREVIEW_UI: '1' } });

const LOBBY = '[data-ui="enc-tv"][data-screen="T-02"]';

test('a typed join address moves the open TV lobby to it, without a reload', async ({ world }) => {
	// A switch gap on the new TV (#2154): its snapshot takes the join address from its socket's data at connect
	// (ws/room.ts), so a new address shows only after a reload. The server has it at once.
	test.fixme(true, 'the new TV shows a new join address only after a reload (#2154)');
	const phone = await world.openPhone('Host');
	await world.becomeHost(phone);
	const pin = await phone.request.put('/api/room/settings', {
		data: { patch: { phasePeakAt: 2878, phaseLateAt: 2879 } }
	});
	expect(pin.status(), 'pin the night to warm-up').toBe(200);
	const tv = await world.openTv();
	const card = tv.locator(`${LOBBY} [data-join-card]`);
	await expect(card).toBeVisible({ timeout: 15_000 });
	const qr = card.locator('svg.qr path');
	const qrBefore = await qr.getAttribute('d');
	await phone.goto('/settings/server');
	await expect(phone).toHaveURL(/\/settings\/server$/);
	const field = phone.locator(SEL.setting('join-origin'));
	await field.fill('http://192.168.7.42:3000');
	await field.blur();
	await expect(card).toContainText('192.168.7.42:3000', { timeout: 10_000 });
	// The QR moved with it: the server's new code for the new join URL.
	await expect.poll(() => qr.getAttribute('d')).not.toBe(qrBefore);
	// `SHOT_DIR=<dir>` also writes the moved lobby at 1920x1080 and 1280x720.
	if (process.env.SHOT_DIR) {
		await tv.screenshot({ path: `${process.env.SHOT_DIR}/tv-lobby-joined-1920.png` });
		await tv.setViewportSize({ width: 1280, height: 720 });
		await tv.screenshot({ path: `${process.env.SHOT_DIR}/tv-lobby-joined-1280.png` });
	}
});
