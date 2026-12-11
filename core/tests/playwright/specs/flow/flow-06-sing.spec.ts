// ENC-QA-011 (#2027): flow 06 · Sing my song, step by step on its diagram (EncoreUI-Assets flows/06-sing.md), on an
// ENCORE_FIXTURES=1 build. Sam's phone (390 × 844) on `/turn`, the TV on `/tv`: `youre-up` puts Sam's Valerie on
// stage in its intro, `singing` plays it, `failed` and `failed-has-next` say it didn't play. Each step asserts the
// screen the diagram names (expectScreen) and its words. A tap sends its op to the real room, which has no such turn
// (D-32), so the test checks the op went out, and taps last: the phone's rollback of a refused op can land on a later
// fixture state. The fixture room reaches open sockets only, and a real-room frame can resync the phone, so each check
// is one block that loads the state again and starts over when that happens.
// Not here: "fails twice → TV notice: Skipped" and the TV's applause need a real song on a real TV:
// probe/wont-play.spec.ts and probe/cheer.spec.ts have them. "Key change is off on this TV" has no fixture state yet.
import type { Page } from '@playwright/test';
import { test, expect, expectScreen, type FlowRoom, type Surface } from '../../world/flow-room';
import type { Moment } from '$lib/server/dev/fixture-registry';
import { en } from '$lib/copy/en';

const QUICK = { timeout: 3_000 };
const SINGING = '[data-turn-screen="singing"]';
const FAILED = '[data-turn-screen="failed"]';
const AFTER = '[data-turn-screen="after"]';
type Op = { op: string; [k: string]: unknown };

/** Sam on `/turn` and the TV, every `cmd` op Sam's page sends recorded (kept across reloads). */
async function samSings(room: FlowRoom, path = '/turn'): Promise<{ page: Page; tv: Surface; guest: Surface }> {
	const { guest, tv } = await room.open('theo', { guest: path, host: '/search', tv: '/tv' });
	await guest.page.addInitScript(() => {
		const w = window as unknown as { __ops: Op[] };
		w.__ops = [];
		const send = WebSocket.prototype.send;
		WebSocket.prototype.send = function (data) {
			if (typeof data === 'string' && data.startsWith('{')) {
				const f = JSON.parse(data) as { t?: string; op?: Op };
				if (f.t === 'cmd' && f.op?.op) w.__ops.push(f.op);
			}
			return send.call(this, data);
		};
	});
	await guest.page.reload();
	return { page: guest.page, tv, guest };
}
const sent = (page: Page) => page.evaluate(() => (window as unknown as { __ops: Op[] }).__ops);
const forget = (page: Page) => page.evaluate(() => ((window as unknown as { __ops: Op[] }).__ops = []));
const op = (name: string, more: Record<string, unknown> = {}) => expect.objectContaining({ op: name, ...more });
/** The turn on stage in the fixture room the phone holds: Sam's, in these states. */
const onStage = (guest: Surface) => guest.room()?.now?.turnId;

async function at(room: FlowRoom, moment: Moment, state: string | undefined, check: () => Promise<void>) {
	const where = `flow 06 never passed at ${moment}${state ? ` (${state})` : ''} in 60 s; the last try failed on`;
	await expect(async () => {
		await room.load(moment, state);
		await check();
	}, where).toPass({ timeout: 60_000 });
}

test('Flow 06 · previous song ends → the TV stages Sam · Valerie; the phone: You’re up, Start, auto-start in 5 s', async ({
	room
}) => {
	const { page, tv } = await samSings(room);
	await at(room, 'theo', 'youre-up', async () => {
		// `youre-up` stages Sam's song on the TV (T-04, Sam · Valerie); T-03's own intro is a TV state of its own
		// (tv/T-03.spec.ts), which this phone state can't load with.
		await expectScreen(tv.page, 'T-04');
		const stage = tv.page.locator('[data-screen="T-04"]');
		await expect(stage).toContainText('Sam', QUICK);
		await expect(stage).toContainText('Valerie', QUICK);
		await expectScreen(page, 'G-24');
		const up = page.locator('[data-screen="G-24"]');
		await expect(up.getByRole('heading', { level: 1 })).toHaveText(en.turn.up.title('Sam'), QUICK);
		await expect(up.getByRole('button', { name: en.turn.up.start })).toBeVisible(QUICK);
		await expect(up.locator('.reason')).toHaveText('Starts by itself in 5', QUICK);
	});
});

test('Flow 06 · Start → the song is asked to play', async ({ room }) => {
	const { page } = await samSings(room);
	await at(room, 'theo', 'youre-up', async () => {
		await forget(page);
		await page.locator('[data-screen="G-24"]').getByRole('button', { name: en.turn.up.start }).click(QUICK);
		await expect.poll(() => sent(page), QUICK).toContainEqual(op('play.resume'));
	});
});

test('Flow 06 · song loads → Singing: Key and guide, Restart, End song', async ({ room }) => {
	const { page } = await samSings(room);
	await at(room, 'theo', 'singing', async () => {
		await expectScreen(page, 'G-24');
		const singing = page.locator(SINGING);
		await expect(singing).toContainText('Valerie', QUICK);
		await expect(singing.getByRole('button', { name: en.turn.singing.keyGuide })).toBeVisible(QUICK);
		await expect(singing.getByRole('button', { name: en.room.playback.restart })).toBeVisible(QUICK);
		await expect(singing.getByRole('button', { name: 'End song', exact: true })).toBeVisible(QUICK);
	});
});

/** G-26, the Sound sheet (no `data-screen` yet), open over Singing with Key minus / plus and Guide Off, Low, Full. */
async function soundSheet(page: Page) {
	const sheet = page.getByRole('dialog', { name: 'Key and guide' });
	if (!(await sheet.isVisible()))
		await page.locator(SINGING).getByRole('button', { name: en.turn.singing.keyGuide }).click(QUICK);
	await expect(sheet).toBeVisible(QUICK);
	for (const name of [en.turn.guide.off, en.turn.guide.low, en.turn.guide.full])
		await expect(sheet.getByRole('radio', { name })).toBeVisible(QUICK);
	await expect(sheet.getByRole('button', { name: 'Key down' })).toBeVisible(QUICK);
	return sheet;
}

// A change waits on its answer, which the real room never sends for the fixture's turn, so each control gets a room.
test('Flow 06 · Singing: Key change → Key + is sent for Sam’s song', async ({ room }) => {
	const { page, guest } = await samSings(room);
	await at(room, 'theo', 'singing', async () => {
		const turnId = onStage(guest);
		expect(turnId).toBeTruthy();
		const sheet = await soundSheet(page);
		await forget(page);
		await sheet.getByRole('button', { name: 'Key up' }).click(QUICK);
		await expect.poll(() => sent(page), QUICK).toContainEqual(op('play.key', { turnId, keyShift: 1 }));
	});
});

// The fixture's song on stage has its guide voice, as every prototype song does (G-26, #3652), so the Guide step
// offers Off, Low and Full with no reason under it. The greyed form, on a song with no guide stem, is
// p16-queue-live-controls.spec.ts's; sending play.guide is sound-sheet.spec.ts's and turn-sound.test.ts's.
test('Flow 06 · Singing: Guide → Off, Low and Full offered on the song on stage, with no reason', async ({ room }) => {
	const { page } = await samSings(room);
	await at(room, 'theo', 'singing', async () => {
		const sheet = await soundSheet(page);
		for (const name of [en.turn.guide.off, en.turn.guide.low, en.turn.guide.full])
			await expect(sheet.getByRole('radio', { name })).toBeEnabled(QUICK);
		await expect(sheet.getByText(en.turn.sound.guideOff)).toHaveCount(0);
	});
});

test('Flow 06 · Singing: Restart, confirm → the song starts again from the top', async ({ room }) => {
	const { page } = await samSings(room);
	const singing = page.locator(SINGING);
	await at(room, 'theo', 'singing', async () => {
		await forget(page);
		await singing.getByRole('button', { name: en.room.playback.restart }).click(QUICK);
		await expect(singing.getByText('Start Valerie again from the top?')).toBeVisible(QUICK);
		// The ask's own Restart, focused on open.
		await page.keyboard.press('Enter');
		await expect.poll(() => sent(page), QUICK).toContainEqual(op('play.restart'));
	});
});

test('Flow 06 · Singing: End song early, confirm → the song is ended', async ({ room }) => {
	const { page, guest } = await samSings(room);
	await at(room, 'theo', 'singing', async () => {
		const turnId = onStage(guest);
		expect(turnId).toBeTruthy();
		const dialog = page.getByRole('alertdialog');
		if (await dialog.count()) await page.keyboard.press('Escape');
		await forget(page);
		await page.locator(SINGING).getByRole('button', { name: 'End song', exact: true }).click(QUICK);
		await dialog.getByRole('button', { name: 'End my song' }).click(QUICK);
		await expect.poll(() => sent(page), QUICK).toContainEqual(op('play.end-mine', { turnId }));
	});
});

test('Flow 06 · song doesn’t load → Song didn’t play: Try this one again, Pick another song', async ({ room }) => {
	const { page, guest } = await samSings(room);
	const failed = page.locator(FAILED);
	await at(room, 'theo', 'failed', async () => {
		await expectScreen(page, 'G-25');
		await expect(failed.getByRole('heading', { level: 1 })).toHaveText('Hold on, Sam', QUICK);
		await expect(failed.getByRole('alert')).toContainText('Your song couldn’t play.', QUICK);
		await expect(failed.getByRole('button', { name: en.turn.fail.pickAnother })).toBeVisible(QUICK);
		const turnId = onStage(guest);
		expect(turnId).toBeTruthy();
		await forget(page);
		await failed.getByRole('button', { name: en.turn.fail.retry }).click(QUICK);
		await expect.poll(() => sent(page), QUICK).toContainEqual(op('turn.retry', { turnId }));
	});
});

test('Flow 06 · Song didn’t play → Sing another of mine: Sing Jolene instead swaps it in', async ({ room }) => {
	const { page } = await samSings(room);
	const failed = page.locator(FAILED);
	await at(room, 'theo', 'failed-has-next', async () => {
		await expectScreen(page, 'G-25');
		await forget(page);
		await failed.getByRole('button', { name: 'Sing Jolene instead' }).click(QUICK);
		await expect
			.poll(() => sent(page), QUICK)
			.toContainEqual({ op: 'line.swap', turnId: 'turn-sam-valerie', songId: 'jolene', dropTurnId: 'turn-sam-jolene' });
	});
});

test('Flow 06 · song ends → Nice one, Sam, with your next song; nothing left → Pick your next song goes to Discover', async ({
	room
}) => {
	const { page } = await samSings(room);
	const after = page.locator(AFTER);
	// The song leaves the stage with Sam's Valerie back 3rd in the line: `theo` as it was.
	await at(room, 'theo', 'singing', async () => {
		await expect(page.locator(SINGING)).toBeVisible(QUICK);
		await room.load('theo');
		await expectScreen(page, 'G-24');
		await expect(after.getByRole('heading', { level: 1 })).toHaveText(en.turn.after.niceOne('Sam'), QUICK);
		await expect(after.getByRole('button', { name: en.turn.after.findSong })).toBeVisible(QUICK);
	});
	// With no song left in the line: the same Find a song, flow 02 (#4656).
	await at(room, 'theo', 'singing', async () => {
		await expect(page.locator(SINGING)).toBeVisible(QUICK);
		await room.load('theo', 'after-song-none');
		await expect(after.getByRole('button', { name: en.turn.after.findSong })).toBeVisible(QUICK);
	});
	await after.getByRole('button', { name: en.turn.after.findSong }).click();
	// Discover, flow 02's start.
	await page.waitForURL((u) => u.pathname === '/');
});
