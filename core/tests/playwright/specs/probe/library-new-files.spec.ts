// Proposal 33 PR 5: a file copied into the library folder mid-party is found without a restart, by the host's "Look
// for new files" and by the folder watch on its own, once each. See docs/SERVER.md#managing-the-library.
import { test, expect, type World } from '../../world/fixtures';
import { readySong } from '../../world/actors';
import { seedDemoLibrary } from '../../world/seed';
import { startFakeWorker } from '../../world/workers';
import { toastSaying } from '../../world/toast';
import type { Page, TestInfo } from '@playwright/test';

/** How many search results name the file: one once it is found, never two. */
async function found(page: Page, file: string): Promise<number> {
	const q = file.split('-')[0]!;
	const body = (await (await page.request.get(`/api/search?q=${q}`)).json()) as Record<string, unknown>;
	const all = ['ready', 'processing', 'results'].flatMap((k) => (body[k] ?? []) as { sourceRef?: string }[]);
	return all.filter((m) => m.sourceRef?.includes(file)).length;
}

// The file is listed at once, made when picked, so the toast says no "being made" (#5200).
const FOUND_ONE = 'Found 1 new file';

const copyIn = (world: World, file: string, hz: number) =>
	seedDemoLibrary(world.mediaDir, [{ file, seconds: 8, hz: [hz] }]);

async function frame(page: Page, testInfo: TestInfo, name: string): Promise<void> {
	for (const width of [390, 320]) {
		await page.setViewportSize({ width, height: 844 });
		const path = testInfo.outputPath(`${name}-${width}.png`);
		await page.screenshot({ path });
		await testInfo.attach(`${name}-${width}.png`, { path, contentType: 'image/png' });
	}
	await page.setViewportSize({ width: 390, height: 844 });
}

test('a file copied in mid-party is found by Look for new files, and by the folder watch, once each', async ({
	world
}, testInfo) => {
	test.setTimeout(120_000);
	await startFakeWorker(world);
	const host = await world.openPhone('Host');
	await world.becomeHost(host);
	await readySong(world, host, 'caroline');

	// The button: the host need not wait for the watch. A guest is refused.
	await host.goto('/admin/library');
	const look = host.getByRole('button', { name: 'Look for new files' });
	await expect(look).toBeVisible();
	await frame(host, testInfo, 'manage');
	// At 320 the button doesn't split from its label: one line, inside the screen (#1657).
	await host.setViewportSize({ width: 320, height: 844 });
	const box = (await look.boundingBox())!;
	expect(box.height, 'Look for new files on one line').toBeLessThanOrEqual(48);
	expect(box.x + box.width).toBeLessThanOrEqual(320);
	await host.setViewportSize({ width: 390, height: 844 });
	copyIn(world, 'zephyr-tune.wav', 300);
	await look.click();
	// Exactly one, whichever scan indexed it first (#1657).
	await expect(toastSaying(host, FOUND_ONE)).toBeVisible();
	expect(await found(host, 'zephyr-tune')).toBe(1);
	await look.click();
	await expect(toastSaying(host, 'No new files')).toBeVisible();
	expect(await found(host, 'zephyr-tune')).toBe(1);

	const guest = await world.openPhone('Ana');
	expect((await guest.request.post('/api/admin/library/rescan')).status()).toBe(403);

	// The watch: no tap at all.
	copyIn(world, 'quokka-song.wav', 350);
	await expect.poll(() => found(host, 'quokka-song'), { timeout: 20_000 }).toBe(1);
	expect(await found(host, 'zephyr-tune')).toBe(1);
	// The watch got there first, and the button still counts it, once (#1657).
	await look.click();
	await expect(toastSaying(host, FOUND_ONE).last()).toBeVisible();
	await look.click();
	await expect(toastSaying(host, 'No new files').last()).toBeVisible();
});
