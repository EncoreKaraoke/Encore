// A list repeats its row buttons once per row, so a name without the song is the same name N times, and a screen
// reader's list of buttons cannot tell the rows apart (batch 7 probes). Driven in the built app, by ROLE + NAME.
import { test, expect } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { startFakeWorker } from '../../world/workers';
import { openBrowseFromHome, openLine, queueReady, readySong } from '../../world/actors';
import type { Locator } from '@playwright/test';
import { en } from '$lib/copy/en';

/** Every accessible name the buttons compute to, in order — read from the accessibility tree, not the attribute, so
 * a wrapper's override or an `aria-labelledby` is what gets compared. */
async function names(buttons: Locator): Promise<string[]> {
	const out: string[] = [];
	for (const b of await buttons.all()) {
		const m = /^- button "((?:[^"\\]|\\.)*)"/m.exec(await b.ariaSnapshot());
		out.push(m ? m[1] : '');
	}
	return out;
}

test("every Search row names its own song on its Add and its ⋯ (ENC-NGSR-002's flat row)", async ({ world }) => {
	const phone = await world.openPhone('Maya');
	const titles = await Promise.all(['believin', 'caroline', 'prayer'].map((q) => world.awaitDemoTrack(q)));
	await openBrowseFromHome(phone);
	// "in" matches all three demo tracks (Believin', Caroline, Livin'), none of them processed yet.
	await phone.locator(SEL.search).fill('in');
	const rows = phone.locator(`[data-region="search-results"] ${SEL.flatRow}`);
	for (const t of titles) {
		const row = rows.filter({ hasText: t.title });
		await expect(row.first()).toBeVisible({ timeout: 15_000 });
		// The names a voice or screen-reader user reaches THIS row's actions by.
		await expect(row.getByRole('button', { name: new RegExp(`^Add ${t.title}\\b`) })).toHaveCount(1);
		await expect(row.getByRole('button', { name: en.song.more(t.title) })).toHaveCount(1);
	}
	for (const name of [/^Add /, /^More for /]) {
		const all = await names(rows.getByRole('button', { name }));
		expect(all.length).toBeGreaterThanOrEqual(3);
		expect(new Set(all).size, `duplicate names: ${all.join(' | ')}`).toBe(all.length);
	}
});

test("every line row names its song and singer on its ⋯ and its grip, so two singers' same song differ", async ({
	world
}) => {
	const worker = await startFakeWorker(world);
	try {
		const phone = await world.openPhone('Maya');
		const theo = await world.openPhone('Theo');
		const songs = [];
		for (const q of ['believin', 'caroline', 'bohemian']) songs.push(await readySong(world, phone, q));
		for (const q of ['believin', 'caroline', 'bohemian']) await queueReady(phone, q);
		// The same song as one of Maya's waiting turns, so only the singer tells the two rows' names apart.
		await queueReady(theo, 'caroline');
		// Now's line (G-20, ENC-NGBE-090): each row's ⋯ and grip carry "{song}, {singer}" (LineRow's label).
		await openLine(phone);
		const rows = phone.locator('[data-region="line"] [data-line-row]');
		// Everyone (G-20 §4): Maya's first song is on stage, her second and Theo's share round 2, and her third is a
		// later round, which only Mine lists. The two caroline rows differ only by their singer.
		const caroline = songs[1];
		for (const who of ['Maya', 'Theo'])
			await expect(rows.getByRole('button', { name: `More for ${caroline}, ${who}`, exact: true })).toHaveCount(1);
		const mores = await names(rows.getByRole('button', { name: /^More for / }));
		expect(new Set(mores).size, `duplicate names: ${mores.join(' | ')}`).toBe(mores.length);
		// Mine: both of Maya's waiting songs, each grip named for its own song.
		await phone
			.locator('[data-region="line"]')
			.getByRole('button', { name: en.line.mineN(2) })
			.click();
		await expect(rows).toHaveCount(2);
		const grips = await names(rows.getByRole('button', { name: /^Move / }));
		expect(grips).toHaveLength(2);
		expect(new Set(grips).size, `duplicate names: ${grips.join(' | ')}`).toBe(grips.length);
	} finally {
		await worker.stop();
	}
});
