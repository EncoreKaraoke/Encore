// ENC-DUET-128 (G-28; D-04, D-07, AR-32): Sing together on a real build, previewed (DL-BLD-58), in a real room: Jo
// sings, Sam asks Priya to sing another song with them, and Priya answers from the drawer's invite banner. The server
// runs every op for real: the invite, the accept, the decline after the toast's Undo window, and the asker's toasts.
// AT-05's named people at Theo's and AT-04's frames run on fixtures (flow/sing-together-fixture.spec.ts).
import type { Page } from '@playwright/test';
import { test, expect, type World } from '../../world/fixtures';
import { readySong, UP_BANNER } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';
import { holdStage } from '../../world/playback';
import { toast, toastSaying } from '../../world/toast';
import { quality, watchQuality } from '../../../parity/quality';

const SHELF = '[data-shelf="ready-tonight"]';
const SONG = '[data-region="song-sheet"]';
const WHO = '[data-region="duet-sheet"]';
const INVITE = '[data-region="duet-invite"]';
const FOOT = '[data-region="sheet-foot"]';

/** Every `cmd` op the page sends, as it leaves its socket. */
function recordOps(page: Page): { op: string; [k: string]: unknown }[] {
	const sent: { op: string }[] = [];
	page.on('websocket', (ws) => {
		if (!ws.url().includes('role=phone')) return;
		ws.on('framesent', (f) => {
			try {
				const m = JSON.parse(String(f.payload)) as { t?: string; op?: { op: string } };
				if (m.t === 'cmd' && m.op) sent.push(m.op);
			} catch {
				// not JSON
			}
		});
	});
	return sent as never;
}

const card = (page: Page, title: string) => page.locator(`${SHELF} [data-song-card="tile"]`).filter({ hasText: title });

/** Jo, Sam and Priya in one room with three ready songs; Jo's is on stage, paused (`holdStage`: no TV here, so
 *  a playing demo track ends mid-test and Sam's turn comes up), so Sam's duet waits in the line. */
async function room(world: World) {
	const worker = await startFakeWorker(world);
	const jo = await world.openPhone('Jo');
	const titles: string[] = [];
	for (const q of ['caroline', 'prayer', 'bohemian']) titles.push(await readySong(world, jo, q));
	const [mine, other, onStage] = titles as [string, string, string];
	await jo.goto('/');
	await expect(jo.locator(SHELF)).toBeVisible({ timeout: 15_000 });
	await card(jo, onStage).getByRole('button', { name: /^Add / }).click();
	// An Add in an empty room goes straight on stage (#3256): Jo's phone shows the You're up banner (ENC-NGSH-003).
	await expect(jo.locator(UP_BANNER)).toBeVisible({ timeout: 10_000 });
	await holdStage(jo);
	const sam = await world.openPhone('Sam');
	const samOps = recordOps(sam);
	await watchQuality(sam);
	const priya = await world.openPhone('Priya');
	const priyaOps = recordOps(priya);
	for (const p of [sam, priya]) {
		await p.goto('/');
		await expect(p.locator(SHELF)).toBeVisible({ timeout: 15_000 });
	}
	return { worker, sam, samOps, priya, priyaOps, mine, other };
}

/** Sam: the song's card, its sheet, then Sing together in its place. */
async function singTogether(sam: Page, title: string): Promise<void> {
	// The art's top-left: at 320 the rail's corner ＋ (a 44 px target, ENC-NGRM-001) covers the tile's middle.
	await card(sam, title)
		.locator('.open')
		.click({ position: { x: 8, y: 8 } });
	await expect(sam.locator(SONG)).toBeVisible({ timeout: 10_000 });
	await sam.locator(`${SONG} ${FOOT}`).getByRole('button', { name: 'Sing together' }).click();
	await expect(sam.locator(WHO)).toBeVisible({ timeout: 10_000 });
}

/** Priya: the drawer at The line, and its invite banner. */
async function openInvite(priya: Page, from: string): Promise<void> {
	await priya.goto('/line');
	const banner = priya.locator('[data-region="duet-invite-banner"]');
	await expect(banner).toContainText(`${from} asked you to sing`, { timeout: 10_000 });
	await priya.screenshot({ path: test.info().outputPath('g28-banner.png') });
	await banner.click();
	await expect(priya.locator(INVITE)).toBeVisible({ timeout: 10_000 });
}

test.describe('previewed', () => {
	test('G-28-AT-03, AT-05, AT-06, AT-07: Sam asks Priya (not Jo, who sings); Back and Forward; one line.add; Priya says yes', async ({
		world
	}, testInfo) => {
		const shot = (page: Page, name: string) => page.screenshot({ path: testInfo.outputPath(`g28-${name}.png`) });
		test.setTimeout(240_000);
		const { worker, sam, samOps, priya, priyaOps, mine } = await room(world);
		await singTogether(sam, mine);
		// AT-03: the song sheet's entry was replaced, so Back lands on Discover with no sheet; Forward reopens this one.
		await expect(sam).toHaveURL(/\/duet\/[^/?]+$/);
		const who = sam.locator(WHO);
		await expect(who.getByRole('heading', { name: 'Sing it with…' })).toBeFocused();
		await expect(who).toContainText(mine);
		// AT-05: the open call and Priya; not Sam, and not Jo, who is singing. No footer until a pick.
		await expect(who.getByRole('radio')).toHaveCount(2);
		await expect(who.getByRole('radio').nth(1)).toContainText('Priya');
		await expect(who.locator(FOOT)).toHaveCount(0);
		await shot(sam, 'who');
		await who.locator('[data-who="open"]').click();
		await expect(who.getByRole('button', { name: 'Post it as open' })).toBeVisible();
		await shot(sam, 'who-open');
		await who.locator('[data-who="open"]').click();
		await expect(who.locator(FOOT)).toHaveCount(0);
		await sam.goBack();
		await expect(sam.locator(WHO)).toHaveCount(0);
		await expect(sam.locator(SONG)).toHaveCount(0);
		await expect(sam).toHaveURL(/:\d+\/$/);
		await sam.goForward();
		await expect(sam.locator(WHO)).toBeVisible();
		// AT-06: Send to Priya is one line.add with an invite to her; the sheet closes and the toast names the song.
		await sam.locator(`${WHO} [role="radio"]`).nth(1).click();
		await shot(sam, 'who-priya');
		await sam.getByRole('button', { name: 'Send invite to Priya' }).click();
		await expect(sam.locator(WHO)).toHaveCount(0);
		await expect(toastSaying(sam, `Invite sent to Priya. ${mine} is in your songs.`)).toBeVisible({ timeout: 10_000 });
		await shot(sam, 'sent-toast');
		const adds = samOps.filter((o) => o.op === 'line.add');
		expect(adds).toHaveLength(1);
		expect(adds[0]!.partner).toMatchObject({ kind: 'invite', to: expect.any(String) });
		// AT-07: Priya's answer from the drawer's banner: who asks, the song, when; Sing with Sam is duet.accept.
		await openInvite(priya, 'Sam');
		const invite = priya.locator(INVITE);
		await expect(invite.getByRole('heading', { name: 'Sam wants to sing with you' })).toBeVisible();
		await expect(invite).toContainText(mine);
		await expect(invite).toContainText(/Sam is \d+(st|nd|rd|th) in line, about \d+ min/);
		await shot(priya, 'invite');
		await invite.getByRole('button', { name: 'Sing with Sam' }).click();
		await expect(priya.locator(INVITE)).toHaveCount(0, { timeout: 10_000 });
		expect(priyaOps.filter((o) => o.op === 'duet.accept')).toHaveLength(1);
		await expect(
			toast(priya).getByText(new RegExp(`You're singing ${mine} with Sam\\. \\d+(st|nd|rd|th) in line\\.`))
		).toBeVisible({
			timeout: 10_000
		});
		// The asker hears it.
		await expect(toastSaying(sam, `Priya is in. You're singing ${mine} together.`)).toBeVisible({ timeout: 10_000 });
		await shot(sam, 'in-toast');
		await worker.stop();
	});

	test('G-28-AT-07: Not this time is held for its toast, so Undo sends nothing; else duet.decline goes and Sam may ask someone else', async ({
		world
	}) => {
		test.setTimeout(240_000);
		const { worker, sam, priya, priyaOps, other } = await room(world);
		await singTogether(sam, other);
		await sam.locator(`${WHO} [role="radio"]`).nth(1).click();
		await sam.getByRole('button', { name: 'Send invite to Priya' }).click();
		await expect(toastSaying(sam, `Invite sent to Priya. ${other} is in your songs.`)).toBeVisible({ timeout: 10_000 });
		await openInvite(priya, 'Sam');
		await priya.locator(INVITE).getByRole('button', { name: 'Not this time' }).click();
		await expect(priya.locator(INVITE)).toHaveCount(0);
		await expect(toastSaying(priya, 'Told Sam: not this time.')).toBeVisible();
		await priya.getByRole('button', { name: 'Undo' }).click();
		// Past the toast's 5 s nothing was sent, and the invite still waits on the banner.
		await priya.waitForTimeout(6_000);
		expect(priyaOps.filter((o) => o.op === 'duet.decline')).toHaveLength(0);
		await openInvite(priya, 'Sam');
		await priya.locator(INVITE).getByRole('button', { name: 'Not this time' }).click();
		await expect.poll(() => priyaOps.filter((o) => o.op === 'duet.decline').length, { timeout: 10_000 }).toBe(1);
		const declined = toastSaying(sam, 'Priya said not this time.');
		await expect(declined).toBeVisible({ timeout: 10_000 });
		await sam.getByRole('button', { name: 'Ask someone else' }).click();
		await expect(sam.locator(WHO)).toBeVisible({ timeout: 10_000 });
		await expect(sam.locator(`${WHO} [aria-checked="true"]`)).toHaveCount(0);
		await worker.stop();
	});

	test('a yes inside the decline hold takes the held no back: no duet.decline goes after the accept', async ({
		world
	}) => {
		test.setTimeout(240_000);
		const { worker, sam, priya, priyaOps, mine } = await room(world);
		await singTogether(sam, mine);
		await sam.locator(`${WHO} [role="radio"]`).nth(1).click();
		await sam.getByRole('button', { name: 'Send invite to Priya' }).click();
		await expect(toastSaying(sam, `Invite sent to Priya. ${mine} is in your songs.`)).toBeVisible({ timeout: 10_000 });
		await openInvite(priya, 'Sam');
		await priya.locator(INVITE).getByRole('button', { name: 'Not this time' }).click();
		await expect(priya.locator(INVITE)).toHaveCount(0);
		// Inside the 5 s, the banner still offers it: this time, yes.
		await openInvite(priya, 'Sam');
		await priya.locator(INVITE).getByRole('button', { name: 'Sing with Sam' }).click();
		await expect(toastSaying(sam, `Priya is in. You're singing ${mine} together.`)).toBeVisible({ timeout: 10_000 });
		await priya.waitForTimeout(6_000);
		expect(priyaOps.filter((o) => o.op === 'duet.accept')).toHaveLength(1);
		expect(priyaOps.filter((o) => o.op === 'duet.decline')).toHaveLength(0);
		await expect(priya.getByText("Couldn't save")).toHaveCount(0);
		await worker.stop();
	});

	test('G-28-AT-01, AT-02, AT-08, AT-09, AT-10: 320, quality, the keyboard, reduced motion, offline', async ({
		world
	}) => {
		test.setTimeout(240_000);
		const { worker, sam, mine } = await room(world);
		const who = sam.locator(WHO);
		// AT-01, AT-02: at 320 the sheet passes quality() as it opens; with Priya picked, Send is in view and the rows are
		// at least 64 tall.
		await sam.setViewportSize({ width: 320, height: 640 });
		await singTogether(sam, mine);
		await expect(who.getByRole('heading', { name: 'Sing it with…' })).toBeFocused();
		expect(await quality(sam)).toEqual([]);
		await who.getByRole('radio').nth(1).click();
		await expect(who.getByRole('button', { name: 'Send invite to Priya' })).toBeInViewport({ ratio: 1 });
		await sam.screenshot({ path: test.info().outputPath('g28-who-priya-p320.png') });
		for (const row of await who.getByRole('radio').all())
			expect((await row.boundingBox())!.height).toBeGreaterThanOrEqual(64);
		// AT-09: opened again under reduced motion, nothing runs.
		await sam.keyboard.press('Escape');
		await expect(who).toHaveCount(0);
		await sam.setViewportSize({ width: 390, height: 844 });
		await sam.emulateMedia({ reducedMotion: 'reduce' });
		await singTogether(sam, mine);
		const running = await sam.evaluate(
			() =>
				document.getAnimations().filter((a) => a.playState === 'running' && Number(a.effect?.getTiming().duration) > 1)
					.length
		);
		expect(running).toBe(0);
		// AT-08: the title, then the group's one tab stop (after ×), ↓ to the next row, Space picks, Tab to Send.
		await expect(who.getByRole('heading', { name: 'Sing it with…' })).toBeFocused();
		await sam.keyboard.press('Tab');
		await sam.keyboard.press('Tab');
		await expect(who.locator('[data-who="open"]')).toBeFocused();
		await sam.keyboard.press('ArrowDown');
		const priyaRow = who.getByRole('radio').nth(1);
		await expect(priyaRow).toBeFocused();
		await sam.keyboard.press('Space');
		await expect(priyaRow).toHaveAttribute('aria-checked', 'true');
		await sam.keyboard.press('Tab');
		await expect(who.getByRole('button', { name: 'Send invite to Priya' })).toBeFocused();
		// AT-10: offline, Send stays focusable but aria-disabled with the reason, and a tap toasts it (#5008, C8 `offline`).
		await sam.context().setOffline(true);
		const send = who.getByRole('button', { name: 'Send invite to Priya' });
		await expect(send).toHaveAttribute('aria-disabled', 'true', { timeout: 15_000 });
		await expect(who).toContainText('Reconnecting… try again in a moment');
		await send.click({ force: true });
		await expect(toastSaying(sam, 'Reconnecting… try again in a moment')).toBeVisible();
		await expect(who).toBeVisible();
		await sam.context().setOffline(false);
		// Escape closes, focus back on the song's card (the opener under the replaced song sheet).
		await sam.keyboard.press('Escape');
		await expect(who).toHaveCount(0);
		await worker.stop();
	});
});
