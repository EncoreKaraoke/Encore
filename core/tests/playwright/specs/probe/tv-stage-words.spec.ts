// THE STAGE IS FOR THE ROOM (proposal 09, redesign T6). A join address no phone can open is the HOST's problem, so the
// new TV never says so: not on T-02, not over a song (T-04). The old phone's notice went with /settings/server (#2177);
// D-13's "Phones can join" reads not ready for it now (join-fact.test.ts), and A-14's reach checks tell the admin. The world binds core to 127.0.0.1 with no party address set, so the
// advertised address is loopback: the case the old notice was drawn for.
import { test, expect } from '../../world/fixtures';
import { startFakeWorker } from '../../world/workers';
import { queueReady, readySong, transportTap } from '../../world/actors';

test.use({ coreEnv: { ENCORE_PREVIEW_UI: '1' } });

const NOTICE = "Phones can't open this address";
const ROOT = '[data-ui="enc-tv"]';

test('the unreachable-address notice is never on the TV', async ({ world }) => {
	const tv = await world.openTv();
	const scene = tv.locator(ROOT);
	await expect(scene).toHaveAttribute('data-connection', 'online', { timeout: 20_000 });
	const worker = await startFakeWorker(world);
	try {
		const phone = await world.openPhone('StageWords');
		await world.becomeHost(phone);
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
