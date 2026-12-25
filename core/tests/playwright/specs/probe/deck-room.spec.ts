// G-23 On deck in a real room, previewed (DL-BLD-58): the cases that need the room's own ack or `/turn`'s guard, which
// the fixture room (flow/deck.spec.ts) can't give. On deck is the Now bar drawer's subpage, `/now/deck` (DL-BLD-205). Zed sings a long song, Sam is next, Kai behind him.
import { test, expect, type World } from '../../world/fixtures';
import { queueReady, readySong } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';
import { toastSaying } from '../../world/toast';
import { DEMO_LIBRARY } from '../../world/seed';
import { en } from '$lib/copy/en';

const DECK = '[data-turn-screen="deck"]';
const SECS = 240;
// The library's songs as long as the worker makes them: an 8 s song's last 30 s would make Sam up after Zed's from the
// start (NG-037's You're up after this, #6237), with no Get ready.
test.use({ demoLibrary: [DEMO_LIBRARY.map((t) => ({ ...t, seconds: SECS })), { scope: 'test' }] });

async function room(world: World, guideMix = true) {
	// Long songs, so Zed is still singing at the end of each test; made with a guide mix unless a test says not.
	const worker = await startFakeWorker(world, { seconds: SECS, guideMix });
	const sam = await world.openPhone('Sam');
	for (const q of ['caroline', 'prayer', 'bohemian']) await readySong(world, sam, q);
	await queueReady(await world.openPhone('Zed'), 'caroline');
	await queueReady(sam, 'prayer');
	await queueReady(await world.openPhone('Kai'), 'bohemian');
	await sam.setViewportSize({ width: 390, height: 844 });
	return { worker, sam };
}

test.describe('previewed', () => {
	test('G-23-AT-03: the pill’s Get ready pushes the drawer’s On deck; Back is Discover, Get ready still on; Forward is On deck with no second flicker', async ({
		world
	}) => {
		test.setTimeout(240_000);
		const { worker, sam } = await room(world);
		await sam.goto('/');
		const bar = sam.locator('[data-region="nowbar"]');
		const ready = bar.getByRole('button', { name: en.nowbar.getReady });
		// NG-037: the bar is highlighted only for your song playing or starting, so You're next isn't (#5899).
		await expect(ready).toBeVisible({ timeout: 15_000 });
		await expect(bar.locator('[data-mine]')).toHaveCount(0);
		const length = await sam.evaluate(() => history.length);
		await ready.click();
		await sam.waitForURL((u) => u.pathname === '/now/deck');
		await expect(sam.getByRole('dialog', { name: en.drawer.label }).locator(DECK)).toBeVisible();
		expect(await sam.evaluate(() => history.length), 'Get ready pushed /now/deck').toBe(length + 1);
		await sam.goBack();
		await sam.waitForURL((u) => u.pathname === '/');
		await expect(ready).toBeVisible();
		await expect(bar.locator('[data-mine]')).toHaveCount(0);
		await sam.goForward();
		await sam.waitForURL((u) => u.pathname === '/now/deck');
		await expect(sam.locator(DECK)).toBeVisible();
		await expect(sam.locator(`${DECK} h1.lit`)).toHaveCount(0);
		await worker.stop();
	});

	test('G-23-AT-08: in the guide group → reaches Full and Space picks it; Tab to I’m ready, Enter says Ready and tags Waiting for Zed', async ({
		world
	}) => {
		test.setTimeout(240_000);
		const { worker, sam } = await room(world);
		await sam.goto('/turn');
		const deck = sam.locator(DECK);
		await expect(deck).toBeVisible({ timeout: 15_000 });
		const full = deck.getByRole('radio', { name: en.turn.guide.full });
		await deck.locator('[role="radio"][aria-checked="true"]').focus();
		for (let i = 0; i < 3 && !(await full.evaluate((el) => el === document.activeElement)); i++)
			await sam.keyboard.press('ArrowRight');
		await expect(full).toBeFocused();
		await sam.keyboard.press('Space');
		await expect(full).toHaveAttribute('aria-checked', 'true');
		// The guide's ⋯ (#5489) sits beside the group, so it is the next Tab stop before I'm ready.
		await sam.keyboard.press('Tab');
		await expect(deck.getByRole('button', { name: en.turn.guideMore })).toBeFocused();
		await sam.keyboard.press('Tab');
		await expect(deck.getByRole('button', { name: "I'm ready" })).toBeFocused();
		await sam.keyboard.press('Enter');
		await expect(toastSaying(sam, en.chips.tag.ready)).toBeVisible({ timeout: 10_000 });
		// The tag names the lead singer on stage, never both.
		await expect(deck.getByText(en.turn.deck.readyTag('Zed'))).toBeVisible();
		// The guide pick held: the room's answer kept it.
		await expect(full).toHaveAttribute('aria-checked', 'true');
		await worker.stop();
	});

	test('#5784: a song made with no guide mix shows the guide as Off, greyed out, with its reason', async ({
		world
	}) => {
		test.setTimeout(240_000);
		const { worker, sam } = await room(world, false);
		await sam.goto('/turn');
		const deck = sam.locator(DECK);
		await expect(deck).toBeVisible({ timeout: 15_000 });
		const radios = deck.getByRole('radio');
		await expect(radios).toHaveCount(3);
		for (const r of await radios.all()) await expect(r).toBeDisabled();
		await expect(deck.getByRole('radio', { name: en.turn.guide.off })).toHaveAttribute('aria-checked', 'true');
		await expect(deck.getByText(en.turn.sound.guideOff)).toBeVisible();
		await worker.stop();
	});

	test('G-23-AT-09: at +4 Key up is off, and the value reads "+4 much higher"', async ({ world }) => {
		test.setTimeout(240_000);
		const { worker, sam } = await room(world);
		await sam.goto('/turn');
		const key = sam.locator(DECK).getByRole('group', { name: en.turn.sound.key });
		await expect(key).toBeVisible({ timeout: 15_000 });
		const up = key.getByRole('button', { name: en.turn.key.up });
		const value = key.locator('[aria-live="polite"]');
		for (let n = 1; n <= 4; n++) {
			await up.click();
			await expect(value).toContainText(en.turn.key.value(n));
		}
		await expect(up).toBeDisabled();
		await expect(value).toHaveText(/^\s*\+4\s*much higher\s*$/);
		// Still the room's +4 after its answers, not rolled back.
		await expect(value).toContainText('+4', { timeout: 5_000 });
		await worker.stop();
	});

	test('G-23-AT-12: with Kai behind, Wait a turn says "You’re 2nd" and the drawer shows its song card in place; Undo is On deck again', async ({
		world
	}) => {
		test.setTimeout(240_000);
		const { worker, sam } = await room(world);
		await sam.goto('/turn');
		const deck = sam.locator(DECK);
		await expect(deck).toBeVisible({ timeout: 15_000 });
		await sam.waitForURL((u) => u.pathname === '/now/deck');
		const length = await sam.evaluate(() => history.length);
		await deck.getByRole('button', { name: en.line.menuLater }).click();
		const moved = toastSaying(sam, en.toast.mineLater(2));
		await expect(moved).toBeVisible({ timeout: 10_000 });
		// DL-BLD-205: no longer next, the subpage gives way to the drawer's song card on the same entry.
		await expect(deck).toHaveCount(0);
		await expect(sam.locator('[data-region="song-card"]')).toBeVisible();
		expect(new URL(sam.url()).pathname).toBe('/now/deck');
		expect(await sam.evaluate(() => history.length)).toBe(length);
		await moved.getByRole('button', { name: 'Undo' }).click();
		await expect(deck).toBeVisible({ timeout: 10_000 });
		await worker.stop();
	});
});
