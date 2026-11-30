// #1460: a join address the host TYPES on Settings -> This machine reaches an open TV's lobby live, as a tapped
// "Use <address>" choice does (p25). The field commits on change, so typing then leaving the field is the commit.
import { test, expect } from '../../world/fixtures';
import { SEL } from '../../world/selectors';

test('a typed join address moves the open TV lobby to it, without a reload', async ({ world }) => {
	const phone = await world.openPhone('Host');
	const tv = await world.openTv();
	await expect(tv.locator(SEL.lobby)).toBeVisible();
	await world.becomeHost(phone);
	await phone.goto('/settings/server');
	await expect(phone).toHaveURL(/\/settings\/server$/);
	const qrBefore = await tv.locator(SEL.qrImage).getAttribute('src');
	const field = phone.locator(SEL.setting('join-origin'));
	await field.fill('http://192.168.7.42:3000');
	await field.blur();
	await expect(tv.locator(SEL.lobbyAddress).first()).toContainText('192.168.7.42:3000', { timeout: 10_000 });
	// The QR moved with it: a new server-rendered image of the new join URL.
	await expect.poll(() => tv.locator(SEL.qrImage).getAttribute('src')).not.toBe(qrBefore);
	// `SHOT_DIR=<dir>` also writes the moved lobby at 1920x1080 and 1280x720.
	if (process.env.SHOT_DIR) {
		await tv.screenshot({ path: `${process.env.SHOT_DIR}/tv-lobby-joined-1920.png` });
		await tv.setViewportSize({ width: 1280, height: 720 });
		await tv.screenshot({ path: `${process.env.SHOT_DIR}/tv-lobby-joined-1280.png` });
	}
});
