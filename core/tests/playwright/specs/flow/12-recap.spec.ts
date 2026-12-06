// ENC-QA-013 (#2041): flow 12, end of night recap (flows/12-recap.md), step by step on phone viewports. Alex ends the
// night from the Room sheet (H-09): with a song waiting the confirm offers One more song; End now takes every phone to
// Party's over (S-07), where Bo keeps their songs and opens their night (G-34), then finds it again under You › Your
// nights (G-33). A real room for the phones, so every op runs on the server; the TV's Last song sign (T-03), the
// highlight reel (T-12) and the night's own recap are fixture moments.
// Where the flow and the screens differ, the screens win: the host's control is "End the night", the confirm is
// "End the night for everyone?" with "One more song, then end"; the reel's cards are songs, loudest, best duet, first
// timers and cheers (no "top song" card; the loudest stands in, on G-34 too); S-07's button is "Keep my songs"; a night with no
// songs ends on "Thanks for singing" on the TV and "Thanks for coming." on the phone.
import type { Page } from '@playwright/test';
import type { RoomSnapshot } from '$lib/contract/state';
import { test, expect, expectScreen } from '../../world/flow-room';
import type { World } from '../../world/fixtures';
import { readySong, queueReady } from '../../world/actors';
import { putRoom } from '../../world/reactions';
import { startFakeWorker } from '../../world/workers';
import { openTvRoom } from '../../world/tv-room';
import { en } from '$lib/copy/en';
import { t as tvEn } from '$lib/copy/en-tv';

const PHONE = { width: 390, height: 844 };
const S07 = '[data-screen="S-07"]';
const c = en.confirm.endNight;
const e = en.state.ended;

/** The Room sheet over the drawer (`/now?room=1`), then its End the night row: the confirm. */
async function openConfirm(page: Page) {
	await page.goto('/now?room=1');
	await page
		.locator('[data-room-sheet]')
		.getByRole('button', { name: new RegExp(`^${en.room.sheet.endNight}`) })
		.click();
	const confirm = page.getByRole('alertdialog', { name: c.title });
	await expect(confirm).toBeVisible();
	return confirm;
}

/** The room in the first snapshot the page's next socket is sent; call it before the navigation. */
function nextSnapshot(page: Page): Promise<RoomSnapshot> {
	return new Promise((resolve) =>
		page.once('websocket', (ws) =>
			ws.on('framereceived', ({ payload }) => {
				if (typeof payload !== 'string' || !payload.includes('"t":"snapshot"')) return;
				resolve((JSON.parse(payload) as { room: RoomSnapshot }).room);
			})
		)
	);
}

/** Alex and Bo at 390 on Discover; with `waiting`, Zed's long song is on and Alex's is in the line behind it. */
async function room(world: World, waiting: boolean) {
	const worker = waiting ? await startFakeWorker(world, { seconds: 120 }) : null;
	const alex = await world.openPhone('Alex');
	const bo = await world.openPhone('Bo');
	if (worker) {
		const zed = await world.openPhone('Zed');
		await putRoom(zed, { songIntroEnabled: false });
		await readySong(world, zed, 'caroline');
		await readySong(world, zed, 'prayer');
		await queueReady(zed, 'caroline');
		await queueReady(alex, 'prayer');
	}
	for (const p of [alex, bo]) {
		await p.setViewportSize(PHONE);
		await p.goto('/');
	}
	return { worker, alex, bo };
}

test('flow 12: End the night with songs waiting → End the night for everyone? → One more song → the next song is the last', async ({
	world
}) => {
	test.setTimeout(240_000);
	const { worker, alex } = await room(world, true);

	const confirm =
		await test.step('End the night → songs still waiting → the confirm: End now / One more song', async () => {
			const confirm = await openConfirm(alex);
			await expect(confirm).toContainText(c.body(1));
			await expect(confirm.getByRole('button', { name: c.yes })).toBeVisible();
			await expect(confirm.getByRole('button', { name: c.alt })).toBeVisible();
			return confirm;
		});

	await test.step('One more song → Next song is the last; the party goes on', async () => {
		const sent = alex.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/api/room/night/end'));
		await confirm.getByRole('button', { name: c.alt }).click();
		expect((await sent).postDataJSON()).toEqual({ when: 'after-next' });
		await expect(alex.getByText(en.toast.lastSong)).toBeVisible({ timeout: 10_000 });
		await expect(confirm).toHaveCount(0);
		await expect(alex).not.toHaveURL(/\/ended$/);
		// The room marks Alex's waiting turn, behind Zed's on stage, as the one the night ends after.
		const snap = nextSnapshot(alex);
		await alex.reload();
		const { room: view, turns } = await snap;
		const mine = turns.filter((t) => t.mine);
		expect(mine).toHaveLength(1);
		expect(view.endAfter?.turnId).toBe(mine[0].id);
	});
	await worker?.stop();
});

test('flow 12: the next song is marked Last song on the TV', async ({ world, browser }) => {
	const tv = await openTvRoom(browser, world.baseURL, { at: 'late', state: 'T-03/last' });
	try {
		await expectScreen(tv.page, 'T-03');
		await expect(tv.root).toContainText(tvEn.tv.t03.lastSong);
	} finally {
		await tv.close();
	}
});

test('flow 12: End now → Night saved for the host, Party’s over for a guest → Keep my songs → My night → Your nights', async ({
	world
}) => {
	test.setTimeout(180_000);
	const { alex, bo } = await room(world, false);

	await test.step('nothing waiting → End now → host: Night saved, with Undo for 1 minute', async () => {
		const confirm = await openConfirm(alex);
		await expect(confirm).toContainText(c.body(0));
		await expect(confirm.getByRole('button', { name: c.alt })).toHaveCount(0);
		await confirm.getByRole('button', { name: c.yes }).click();
		await expect(alex).toHaveURL(/\/ended$/);
		await expectScreen(alex, 'S-07');
		await expect(alex.locator(`${S07} h1`)).toHaveText(e.saved);
		await expect(alex.getByRole('button', { name: e.undo })).toBeVisible();
		await expect(alex.getByText(e.undoReason)).toBeVisible();
	});

	await test.step("each phone → Party's over: who ended it, no stats when nobody sang, and Keep my songs", async () => {
		await expect(bo).toHaveURL(/\/ended$/);
		await expectScreen(bo, 'S-07');
		await expect(bo.locator(`${S07} h1`)).toHaveText(e.title);
		await expect(bo.locator(S07)).toContainText(e.byNoSongs('Alex'));
		await expect(bo.locator(`${S07} [data-region="ended-facts"]`)).toHaveCount(0);
		await expect(bo.getByRole('button', { name: e.keep })).toBeVisible();
	});

	await test.step('Keep → Kept for next time; See your night', async () => {
		await bo.getByRole('button', { name: e.keep }).click();
		await expect(bo.getByText(en.toast.kept)).toBeVisible({ timeout: 10_000 });
		await bo.getByRole('link', { name: e.seeNight }).click();
		await expect(bo).toHaveURL(/\/you\/nights\/tonight$/);
		await expectScreen(bo, 'G-34');
		await expect(bo.locator('[data-screen="G-34"] h1')).toHaveText(en.you.night.tonightTitle);
	});

	await test.step('close → You › Your nights to see it again', async () => {
		await bo.goto('/you');
		await expectScreen(bo, 'G-29');
		await bo.getByRole('link', { name: /^Your nights/ }).click();
		await expect(bo).toHaveURL(/\/you\/nights$/);
		await expectScreen(bo, 'G-33');
	});
});

test('flow 12: the ender’s Undo within the minute → the party resumes', async ({ world }) => {
	const { alex, bo } = await room(world, false);
	const confirm = await openConfirm(alex);
	await confirm.getByRole('button', { name: c.yes }).click();
	await expect(bo).toHaveURL(/\/ended$/);
	await alex.getByRole('button', { name: e.undo }).click();
	await expect(alex.getByText(en.toast.partyBack)).toBeVisible({ timeout: 10_000 });
	await expect(alex).toHaveURL(/\/$/);
	await expect(bo).toHaveURL(/\/$/);
});

test('flow 12: TV night recap → songs sung, loudest, best duet, first timers, cheers, then Thanks for singing', async ({
	world,
	browser
}) => {
	const tv = await openTvRoom(browser, world.baseURL, { at: 'finale', state: 'T-12' });
	try {
		await expectScreen(tv.page, 'T-12');
		const kinds: string[] = [];
		for (let k = 1; k <= 6; k++) {
			await tv.load('finale', 'T-12', { card: String(k) });
			await expect(tv.page.locator('.pips span')).toHaveText(`${k} of 6`);
			kinds.push((await tv.page.locator('.fin').getAttribute('data-reel-card'))!);
		}
		expect(kinds).toEqual(['songs', 'loud', 'duet', 'firsts', 'cheers', 'thanks']);
		await expect(tv.page.locator('.fin')).toContainText('Thanks for singing');
	} finally {
		await tv.close();
	}
});

test('flow 12: each phone → My night: your songs, your cheers, the night’s loudest', async ({ world }) => {
	const page = await world.openPhone('Sam');
	await page.setViewportSize(PHONE);
	await page.goto('/you/nights/tonight?at=finale');
	await expectScreen(page, 'G-34');
	await expect(page.locator('[data-screen="G-34"] [data-card="1"]')).toContainText('You sang 1 song');
	await expect(page.locator('[data-screen="G-34"] [data-card="1"]')).toContainText('Valerie');
	await expect(page.locator('[data-screen="G-34"]')).toContainText('The room cheered');
	await expect(page.locator('[data-screen="G-34"]')).toContainText(en.you.night.card.loudest);
});

test('flow 12: a phone offline at the end → its recap appears next time the app opens', async ({ world }) => {
	const { alex, bo } = await room(world, false);
	await bo.context().setOffline(true);
	const confirm = await openConfirm(alex);
	await confirm.getByRole('button', { name: c.yes }).click();
	await expect(alex).toHaveURL(/\/ended$/);
	await bo.context().setOffline(false);
	await bo.goto('/');
	await expect(bo).toHaveURL(/\/ended$/);
	await expectScreen(bo, 'S-07');
	await expect(bo.getByRole('button', { name: e.keep })).toBeVisible();
	await expect(bo.getByRole('link', { name: e.seeNight })).toBeVisible();
});

// shortcut: the flow's late-night "Wrap up? End the party / Keep going" on the host's Now bar has no screen spec or
// build yet; it lands with them.
test.fixme('flow 12: late night, the line empty for 10 min → host Now bar: Wrap up?', async () => {});
