// #2502 (D-19): room codes are minted as 4 letters then 2 digits. Coexistence on a real build: the old TV shows the
// code (the world reads it off /tv's attract panel and checks its shape), and the old phone's six boxes at `/` take it
// typed and move on to the name.
import { test, expect } from '../../world/fixtures';
import { SEL } from '../../world/selectors';

test('#2502: the old phone’s code boxes take a minted code, typed in lower case, and open the name step', async ({
	world,
	browser
}) => {
	expect(world.code).toMatch(/^[A-Z]{4}[0-9]{2}$/);
	const page = await (await browser.newContext({ baseURL: world.baseURL })).newPage();
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto('/');
	await page.locator(SEL.joinCard).waitFor();
	await page.locator(`${SEL.joinCard} input`).first().click();
	await page.keyboard.type(world.code.toLowerCase());
	await expect(page.locator(SEL.nameInput)).toBeVisible({ timeout: 10_000 });
	await page.context().close();
});
