// THE STAGE IS FOR THE ROOM (proposal 09, redesign T6). A join address no phone can open is the HOST's problem, so the
// host's phone says so on /settings/server and the new TV never does: not on T-01, not on T-02, not over a song (T-04).
// The world binds core to 127.0.0.1 with no party address set, so the advertised address is loopback by default: the
// precondition is the fixture's own, and the first claim asserts it rather than assumes it.
import { test, expect } from '../../world/fixtures';
import { startFakeWorker } from '../../world/workers';
import { queueReady, readySong, transportTap } from '../../world/actors';

test.use({ coreEnv: { ENCORE_PREVIEW_UI: '1' } });

const NOTICE = "Phones can't open this address";
const ROOT = '[data-ui="enc-tv"]';

test('the unreachable-address notice is on the host phone, and never on the TV', async ({ world }) => {
	const tv = await world.openTv();
	const scene = tv.locator(ROOT);
	await expect(scene).toHaveAttribute('data-connection', 'online', { timeout: 20_000 });
	const worker = await startFakeWorker(world);
	try {
		const phone = await world.openPhone('StageWords');
		await world.becomeHost(phone);
		// THE PREMISE: the host is told. Without it the address was routable, and the TV's silence below proves nothing.
		await phone.goto('/settings/server');
		await expect(phone.locator('#joining'), 'the Joining card does not warn about the address').toContainText(NOTICE);
		await phone.goto('/');

		// T-02: someone joined, nothing queued. The room's screen, so no host notice.
		await expect(scene).toHaveAttribute('data-screen', 'T-02', { timeout: 20_000 });
		await expect(scene, 'the lobby shows the host notice').not.toContainText(NOTICE);

		// T-04: a song plays. The band's join is there (non-vacuity), the notice is not.
		await readySong(world, phone, 'caroline');
		await queueReady(phone, 'caroline');
		await expect(scene).toHaveAttribute('data-screen', 'T-04', { timeout: 30_000 });
		await expect(tv.locator(`${ROOT} .t04 .join`).first(), 'no join on the stage').toBeVisible();
		await expect(tv.locator(`${ROOT} p.ly`).first(), 'no lyrics on the stage').toBeVisible({ timeout: 25_000 });
		await expect(scene, 'the stage shows the host notice text').not.toContainText(NOTICE);
		// The fake worker's lyrics are ASR, and nothing on the stage names the source.
		await expect(scene, 'the stage names its lyric source').not.toContainText('Auto-transcribed');

		await world.becomeHost(phone);

		// BACK TO T-02: the room drained, and the notice stays off the TV.
		await transportTap(phone, 'skip');
		await expect(scene).toHaveAttribute('data-screen', 'T-02', { timeout: 20_000 });
		await expect(scene, 'the drained lobby shows the host notice').not.toContainText(NOTICE);
	} finally {
		await worker.stop();
	}
});

test('T-01, the empty room, never shows the host notice either', async ({ world, browser }) => {
	const tv = await world.openTv();
	const scene = tv.locator(ROOT);
	await expect(scene).toHaveAttribute('data-screen', 'T-01', { timeout: 20_000 });
	// The same premise, read by the host without joining the room, so T-01 stays up.
	const host = await (await browser.newContext({ baseURL: world.baseURL })).newPage();
	await world.becomeHost(host);
	await host.goto('/settings/server');
	await expect(host.locator('#joining')).toContainText(NOTICE);
	await expect(scene).toHaveAttribute('data-screen', 'T-01');
	await expect(scene, 'T-01 shows the host notice').not.toContainText(NOTICE);
	await host.context().close();
});
