// G-03 Join: welcome back, on `vite dev` with the fixture door (D-32): `?state=returning` makes `/join/{code}` greet a
// phone the preview recognises (Sam, slot 2). Its layout at 320 × 130 %, focus and Tab order, I'm someone else, the
// offline state, that nothing but the fixture or the phone's own cookies makes Welcome back, and reduced motion.
// shortcut: Start singing itself needs the room socket `vite dev` doesn't serve; its 401 / 409 fall back to the name
// view is unit-tested (`returnFallsToName`).
import { test, expect, type Page } from '@playwright/test';
import { startGallery, type Gallery } from '../playwright/world/gallery';
import { activeRoomCode } from '../playwright/world/join';

let gallery: Gallery;
let code = '';
test.beforeAll(async () => {
	test.setTimeout(180_000);
	process.env.ENCORE_FIXTURES = '1';
	gallery = await startGallery('/components/enc/frame');
	code = await activeRoomCode(gallery.baseURL);
});
test.afterAll(async () => gallery?.stop());

const BACK = '[data-screen="G-03"]';

async function open(page: Page, q = '?at=arrive&state=returning', size = { width: 390, height: 844 }) {
	await page.setViewportSize(size);
	await page.goto(`${gallery.baseURL}/join/${code}${q}`);
}

test('G-03-AT-01, AT-06: at 320 × 130 % the three actions are in view; focus starts on "Hi again, Sam"; Tab reaches them in order', async ({
	page
}) => {
	await open(page, '?at=arrive&state=returning', { width: 320, height: 640 });
	await page.evaluate(() => (document.documentElement.dataset.text = '130'));
	const screen = page.locator(BACK);
	const heading = screen.getByRole('heading', { level: 1, name: 'Hi again, Sam' });
	await expect(heading).toBeFocused({ timeout: 30_000 });
	const start = screen.getByRole('button', { name: 'Start singing' });
	const other = screen.getByRole('button', { name: "I'm someone else" });
	await expect(start).toBeInViewport({ ratio: 1 });
	const login = screen.getByRole('button', { name: 'Log in', exact: true });
	await expect(other).toBeInViewport({ ratio: 1 });
	await expect(login).toBeInViewport({ ratio: 1 });
	await page.keyboard.press('Tab');
	await expect(start).toBeFocused();
	await page.keyboard.press('Tab');
	await expect(other).toBeFocused();
	await page.keyboard.press('Tab');
	await expect(login).toBeFocused();
});

/** Live once the heading has focus: the page's first act after it hydrates. */
const live = (page: Page) =>
	expect(page.locator(BACK).getByRole('heading', { level: 1 })).toBeFocused({ timeout: 30_000 });

test('G-03-AT-10: I’m someone else opens the name view, empty, with no history entry', async ({ page }) => {
	await open(page);
	await live(page);
	const entries = await page.evaluate(() => history.length);
	await page.getByRole('button', { name: "I'm someone else" }).click();
	await expect(page.locator('[data-screen="G-01"]')).toBeVisible();
	await expect(page.locator('#join-name')).toHaveValue('');
	await expect(page.locator('#join-name')).toBeFocused();
	expect(await page.evaluate(() => history.length)).toBe(entries);
});

test('G-03-AT-05 (offline): Start singing dims and says why on a tap; I’m someone else still works', async ({
	page
}) => {
	await open(page);
	await live(page);
	await page.context().setOffline(true);
	// The banner's own region: G-03 draws it in its column, not in the shell's slot (#3491).
	await expect(page.locator('[data-region="conn-banner"]')).toContainText('Reconnecting', { timeout: 10_000 });
	// Lean §3.6b P3: dimmed by the connection, still focusable, the reason read out and toasted on a tap.
	const start = page.locator(BACK).getByRole('button', { name: 'Start singing' });
	await expect(start).toHaveAttribute('aria-disabled', 'true');
	// Not natively disabled; Playwright's toBeEnabled would count aria-disabled, so the tap below is forced too.
	await expect(start).not.toHaveAttribute('disabled');
	const reason = (await start.getAttribute('aria-describedby'))!.split(' ').pop()!;
	await expect(page.locator(`[id="${reason}"]`)).toBeHidden();
	await expect(page.locator(`[id="${reason}"]`)).toHaveText('Reconnecting… try again in a moment');
	await start.click({ force: true });
	await expect(page.locator('[data-region="toast"]')).toContainText('Reconnecting… try again in a moment');
	await page.locator(BACK).getByRole('button', { name: "I'm someone else" }).click();
	await expect(page.locator('[data-screen="G-01"]')).toBeVisible();
});

test('G-03-AT-09: with no recognised cookie and no fixture, /join/{code} is the name view, never Welcome back', async ({
	page
}) => {
	await open(page, '');
	await expect(page.locator('[data-screen="G-01"]')).toBeVisible({ timeout: 30_000 });
	await expect(page.locator(BACK)).toHaveCount(0);
});

test('G-03-AT-07: with reduced motion nothing on Welcome back is running', async ({ page }) => {
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await open(page);
	await expect(page.locator(BACK)).toBeVisible({ timeout: 30_000 });
	const running = await page.evaluate(
		() =>
			document
				.querySelector('[data-screen="G-03"]')!
				.getAnimations({ subtree: true })
				.filter((a) => a.playState === 'running').length
	);
	expect(running).toBe(0);
});
