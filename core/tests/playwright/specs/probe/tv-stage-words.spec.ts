// THE STAGE IS FOR THE ROOM (proposal 09, redesign T6). A join address no phone can open is the HOST's problem, so the
// host's phone says so on /settings/server and the TV never does: not on attract, not in the lobby, not over a song.
// The world binds core to 127.0.0.1 with no party address set, so the advertised address is loopback by default: the
// precondition is the fixture's own, and the first claim asserts it rather than assumes it.
import { test, expect } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { startFakeWorker } from '../../world/workers';
import { openBrowseFromHome, transportTap } from '../../world/actors';

const NOTICE = "Phones can't open this address";

test('the unreachable-address notice is on the host phone, and never on the TV', async ({ world }) => {
	const tv = await world.openTv();
	await tv.locator(SEL.tvConnected).waitFor({ state: 'attached', timeout: 20_000 });
	const worker = await startFakeWorker(world);
	try {
		const phone = await world.openPhone('StageWords');
		await world.becomeHost(phone);
		// THE PREMISE: the host is told. Without it the address was routable, and the TV's silence below proves nothing.
		await phone.goto('/settings/server');
		await expect(phone.locator('#joining'), 'the Joining card does not warn about the address').toContainText(NOTICE);
		await phone.goto('/');

		// LOBBY: someone joined, nothing queued. The room's screen, so no host notice.
		await expect(tv.locator(SEL.lobby)).toBeVisible({ timeout: 20_000 });
		await expect(tv.locator('.tv'), 'the lobby shows the host notice').not.toContainText(NOTICE);

		// THE STAGE: a song plays. The corner join card is there (non-vacuity), the notice is not.
		const track = await world.awaitDemoTrack('caroline');
		const res = await phone.request.post('/api/process', { data: { mediaId: track.id } });
		expect(res.ok(), `/api/process refused: ${res.status()}`).toBe(true);
		await openBrowseFromHome(phone);
		await phone.locator(SEL.search).fill('caroline');
		await phone.locator(SEL.addTurn).first().click({ timeout: 60_000 });
		await expect(tv.locator(SEL.lowerThird)).toBeVisible({ timeout: 30_000 });
		await expect(tv.locator('.corner').first(), 'no corner join card on the stage').toBeVisible();
		await expect(tv.locator('.tv'), 'the stage shows the host notice text').not.toContainText(NOTICE);
		// The fake worker's lyrics are ASR, so the reel wears the amber tint (non-vacuity) and nothing names the source.
		await expect(tv.locator(SEL.lyricsUnverified), 'guessed lyrics lost their amber tint').toBeAttached({
			timeout: 25_000
		});
		await expect(tv.locator(SEL.lowerThird), 'the stage names its lyric source').not.toContainText('Auto-transcribed');

		// TIME LEFT IN THE NOW-SINGING CARD is ASCII too: `-0:02`, never the phone's typographic `−0:02`.
		await world.becomeHost(phone);
		const set = await phone.request.put('/api/room/settings', { data: { patch: { tvProgressStyle: 'card' } } });
		expect(set.ok(), `PUT /api/room/settings -> ${set.status()}`).toBe(true);
		const left = tv.locator(`${SEL.lowerThird} .card-row .t`).last();
		await expect(left, 'time left in the card is not an ASCII -m:ss').toHaveText(/^-\d+:\d\d$/, { timeout: 20_000 });

		// BACK TO THE LOBBY: the room drained, and the notice stays off the TV.
		await transportTap(phone, 'skip');
		await expect(tv.locator(SEL.lobby)).toBeVisible({ timeout: 20_000 });
		await expect(tv.locator('.tv'), 'the drained lobby shows the host notice').not.toContainText(NOTICE);
	} finally {
		await worker.stop();
	}
});

test('attract, the empty room, never shows the host notice either', async ({ world, browser }) => {
	const tv = await world.openTv();
	await expect(tv.locator(SEL.attract)).toBeVisible({ timeout: 20_000 });
	// The same premise, read by the host without joining the room, so attract stays up.
	const host = await (await browser.newContext({ baseURL: world.baseURL })).newPage();
	await world.becomeHost(host);
	await host.goto('/settings/server');
	await expect(host.locator('#joining')).toContainText(NOTICE);
	await expect(tv.locator(SEL.attract)).toBeVisible();
	await expect(tv.locator('.tv'), 'attract shows the host notice').not.toContainText(NOTICE);
	await host.context().close();
});
