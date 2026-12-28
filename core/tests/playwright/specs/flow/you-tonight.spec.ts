// ENC-NGYOU-001 (you.md §2 and §4): the You tab's hero and Tonight on fixture moments at Theo's, where this phone is
// Sam. AT-YOU-01 counts the blocks against the line the page was sent; the `invite` moment draws Priya's invite as
// the row (its Accept, AT-YOU-02, runs on a real room: probe/you-invite.spec.ts); AT-YOU-03 is the `long-line`
// moment, Sam's last song 15th. From 64em today's page stays.
import type { Page } from '@playwright/test';
import { test, expect, type FlowRoom } from '../../world/flow-room';
import { en } from '$lib/copy/en';
import { quality, watchQuality } from '../../../parity/quality';
import { toastSaying } from '../../world/toast';

const PAGE = '[data-screen="G-29"]';
const SLICE = `${PAGE} [data-region="slice"]`;
const tn = en.you.tonight;
const shotDir = process.env.PLAYLIST_SHOTS;

async function open(room: FlowRoom, state: string) {
	const { guest } = await room.open('theo', { guest: '/you', host: '/search', tv: '/tv' });
	await guest.page.setViewportSize({ width: 390, height: 844 });
	await room.load('theo', state);
	return guest;
}

async function shots(page: Page, name: string) {
	if (!shotDir) return;
	for (const width of [390, 360]) {
		await page.setViewportSize({ width, height: 844 });
		await page.screenshot({ path: `${shotDir}/${name}-${width}.png` });
	}
	await page.setViewportSize({ width: 390, height: 844 });
}

test('AT-YOU-01: a block per song up to your last, yours labelled with their place; a tap pushes Your song', async ({
	room
}) => {
	const guest = await open(room, 'rounds');
	const page = guest.page;
	await watchQuality(page);
	await guest.connected(() => page.reload());
	await room.load('theo', 'rounds');
	const snap = guest.room()!;
	const line = snap.turns.filter((x) => !x.out);
	const last = line.findLastIndex((x) => x.mine);
	await expect(page.locator(`${SLICE} .pl`)).toHaveCount(last + 1);
	const yours = line.flatMap((x, i) => (x.mine ? [{ id: x.id, i }] : []));
	expect(yours.length).toBeGreaterThan(1);
	const title = (songId: string) => snap.songs.find((s) => s.id === songId)!.title;
	for (const { id, i } of yours) {
		const block = page.getByRole('link', { name: tn.block(title(line[i].songId), i + 1) });
		await expect(block).toHaveAttribute('data-turn', id);
		await expect(page.locator(`${SLICE} .pl[data-turn="${id}"]`)).toHaveText(title(line[i].songId));
	}
	await expect(page.getByRole('link', { name: 'Valerie, 3rd' })).toBeVisible();
	// The others are one summary line to a screen reader.
	await expect(page.locator(`${SLICE} span.pl[aria-hidden="true"]`)).toHaveCount(last + 1 - yours.length);
	await expect(page.locator(PAGE)).toContainText(tn.summary(last + 1));
	// The hero: your dot and name; See in the line opens Now; no settings rows.
	await expect(page.locator(`${PAGE} [data-region="me"]`)).toContainText('Sam');
	await expect(page.getByRole('link', { name: tn.seeLine })).toHaveAttribute('href', '/now');
	await expect(page.getByRole('link', { name: en.you.name.title })).toHaveCount(0);
	await expect(page.getByRole('link', { name: en.you.account.title })).toHaveCount(0);
	await shots(page, 'you-tonight');
	for (const width of [320, 390]) {
		await page.setViewportSize({ width, height: 844 });
		expect(await quality(page), String(width)).toEqual([]);
	}
	await page.getByRole('link', { name: 'Valerie, 3rd' }).click();
	await expect(page).toHaveURL(new RegExp(`/you/song/${yours[0].id}`));
});

test('the invite row: who asked, the song, their place and wait, then Decline and Accept', async ({ room }) => {
	const guest = await open(room, 'invite');
	const page = guest.page;
	const row = page.locator(`${PAGE} [data-region="you-invite"]`);
	await expect(row).toContainText(en.line.invite('Priya'));
	await expect(row).toContainText('Islands in the Stream · Priya is 4th · ~12 min');
	await expect(row.getByRole('button')).toHaveText([en.wide.decline, en.host.invite.accept]);
	// Not yours until it is answered.
	await expect(page.locator(`${SLICE} [data-turn="t-priya"]`)).toHaveCount(0);
	await shots(page, 'you-invite');
	// Decline: the row goes at once and the toast offers Undo; taken, the row is back at once, not on a timer (#6304).
	await row.getByRole('button', { name: en.wide.decline }).click();
	await expect(row).toHaveCount(0);
	await toastSaying(page, en.toast.duet.toldNo('Priya')).getByRole('button', { name: en.toast.undo }).click();
	await expect(row).toBeVisible({ timeout: 1_000 });
});

test('#6304: a kept phone with songs tonight and no history yet reads its count, not New here', async ({ room }) => {
	const guest = await open(room, 'login');
	const snap = guest.room()!;
	expect(snap.me?.kept).toBe(true);
	expect(snap.turns.some((x) => x.mine)).toBe(true);
	const line = guest.page.locator(`${PAGE} [data-region="me"] .mut`);
	await expect(line).toHaveText(/^\d+ songs? tonight$/);
	await expect(line).not.toHaveText(en.you.home.newHere);
});

test('AT-YOU-03: a long line scrolls sideways from Now with a right-edge fade while there is more; blocks keep their size', async ({
	room
}) => {
	const guest = await open(room, 'long-line');
	const page = guest.page;
	const slice = page.locator(SLICE);
	await expect(slice.locator('.pl')).toHaveCount(15);
	await expect(slice).toHaveClass(/\bover\b/);
	const m = await slice.evaluate((el) => ({ left: el.scrollLeft, over: el.scrollWidth > el.clientWidth }));
	expect(m).toEqual({ left: 0, over: true });
	const widths = await slice.locator('.pl').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().width));
	expect(new Set(widths.map((w) => Math.round(w * 10))).size).toBe(1);
	await shots(page, 'you-tonight-long');
	await slice.evaluate((el) => el.scrollTo({ left: el.scrollWidth }));
	await expect(slice).not.toHaveClass(/\bover\b/);
	await expect(page.getByRole('link', { name: 'Rolling in the Deep, 15th' })).toBeInViewport();
});

test('out of the line: your kept songs outlined after the line, and Get back in', async ({ room }) => {
	const guest = await open(room, 'out-some');
	const page = guest.page;
	await expect(page.locator(`${PAGE} [data-region="you-out"]`)).toContainText(en.nowbar.outKept);
	await expect(
		page.locator(`${PAGE} [data-region="you-out"]`).getByRole('button', { name: en.line.getBackIn })
	).toBeVisible();
	await expect(page.locator(`${SLICE} .pl.held`)).toHaveCount(2);
	await expect(page.getByRole('link', { name: `Zombie, ${en.line.out}` })).toBeVisible();
	await shots(page, 'you-out');
});

test("from 64em today's page stays: your chip and About you's rows, no Tonight", async ({ room }) => {
	const guest = await open(room, 'rounds');
	const page = guest.page;
	await page.setViewportSize({ width: 1280, height: 800 });
	await expect(page.locator(`${PAGE} [data-region="group-about"]`)).toBeVisible();
	await expect(page.getByRole('link', { name: en.you.name.title })).toBeVisible();
	await expect(page.locator(`${PAGE} [data-region="tonight"]`)).toHaveCount(0);
});
