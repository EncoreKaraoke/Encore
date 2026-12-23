// ENC-QA-012: flow 08, duet or group song (flows/08-duet.md), step by step on phone viewports. Priya taps Sing
// together on a song sheet, asks Sam from Who with? (G-28), and Sam answers from the drawer's invite banner; at the
// turn both phones show On deck (G-23), then You're up (G-24). A real room for the asks and the turn, so every op runs
// on the server; the open call on the TV (T-02), nobody claiming it, a partner missing and the TV's labelled lines are
// fixture moments, which name party.js's people (Sam is the phone, Priya the partner).
// Where the flow and the screen specs differ, the screen spec wins (G-28): the declined toast offers Ask someone else,
// and the song stays in the asker's songs as a solo pick (the flow's Sing solo); Post as open is Who with?'s first row.
import type { Page } from '@playwright/test';
import { test, expect, expectScreen, firstSnapshot, type FlowRoom } from '../../world/flow-room';
import type { World } from '../../world/fixtures';
import type { Moment } from '$lib/server/dev/fixture-registry';
import { readySong, queueReady } from '../../world/actors';
import { startFakeWorker } from '../../world/workers';
import { holdStage, sendPlayerCommand, serverPlayback } from '../../world/playback';
import { toast, toastSaying } from '../../world/toast';
import { ops, recordCmds, type Cmd } from './line-edit-room';

const PHONE = { width: 390, height: 844 };
const SHELF = '[data-shelf="ready-tonight"]';
const SONG = '[data-region="song-sheet"]';
const WHO = '[data-region="duet-sheet"]';
const INVITE = '[data-region="duet-invite"]';
const QUICK = { timeout: 3_000 };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Jo's song on first, long enough to outlast the asks; Priya's ready to sing together; Priya and Sam at 390 on
 *  Discover, the TV not open yet. */
async function room(world: World) {
	const worker = await startFakeWorker(world, { seconds: 120 });
	const jo = await world.openPhone('Jo');
	const mine = await readySong(world, jo, 'caroline');
	// Ready tonight needs three songs (SHELF_MIN).
	await readySong(world, jo, 'prayer');
	await readySong(world, jo, 'bohemian');
	await queueReady(jo, 'bohemian');
	const priya = await world.openPhone('Priya');
	const sam = await world.openPhone('Sam');
	// Each phone's `cmd` ops, as they leave its socket.
	const sent = { priya: recordCmds(priya), sam: recordCmds(sam) };
	for (const p of [priya, sam]) {
		await p.setViewportSize(PHONE);
		await p.goto('/');
		await expect(p.locator(SHELF)).toBeVisible({ timeout: 15_000 });
	}
	return { worker, jo, priya, sam, mine, sent };
}

/** The `op` ops in `cmds`, whole. */
const sentOps = (cmds: Cmd[], op: string) => ops(cmds, op).map((c) => c.op);

/** Priya: the song's card, its sheet, then Sing together → Who with?. */
async function singTogether(priya: Page, title: string) {
	await priya.locator(`${SHELF} [data-song-card="tile"]`).filter({ hasText: title }).locator('.open').click();
	await expect(priya.locator(SONG)).toBeVisible({ timeout: 10_000 });
	await priya.locator(SONG).getByRole('button', { name: 'Sing together' }).click();
	await expectScreen(priya, 'G-28');
}

/** Priya asks Sam; Sam opens the ask from the drawer's banner. The ask is one `line.add` with its partner (D-04,
 *  D-07), asserted whole against Priya's queued turn and Sam's singer id in Sam's next snapshot; that turn. */
async function askSam(priya: Page, sam: Page, title: string, priyaCmds: Cmd[]) {
	await singTogether(priya, title);
	await priya.locator(`${WHO} [role="radio"]`).filter({ hasText: 'Sam' }).click();
	await priya.getByRole('button', { name: 'Send invite to Sam' }).click();
	await expect(toastSaying(priya, `Invite sent to Sam. ${title} is in your songs.`)).toBeVisible({ timeout: 10_000 });
	const snap = firstSnapshot(sam);
	await sam.goto('/line');
	const { me, people, turns } = await snap;
	const priyaId = people.find((p) => p.name === 'Priya')!.singerId;
	const hers = turns.filter((t) => t.singer.singerId === priyaId);
	expect(hers).toHaveLength(1);
	const { id: turnId, songId } = hers[0];
	expect(sentOps(priyaCmds, 'line.add')).toEqual([
		{ op: 'line.add', turnId, songId, partner: { kind: 'invite', to: me.singerId } }
	]);
	const banner = sam.locator('[data-region="duet-invite-banner"]');
	await expect(banner).toContainText('Priya asked you to sing', { timeout: 10_000 });
	await banner.click();
	await expectScreen(sam, 'G-28');
	await expect(sam.locator(INVITE).getByRole('heading', { name: 'Priya wants to sing with you' })).toBeVisible();
	return { turnId, songId };
}

test('flow 08: Sing together → Who with? → invite Sam → Yes → queued as Priya and Sam → both phones On deck, then You’re up', async ({
	world
}) => {
	test.setTimeout(240_000);
	const { worker, jo, priya, sam, mine, sent } = await room(world);
	let turnId = '';

	await test.step("Sing together on a song sheet → Who with?: Who's here, and Open: anyone", async () => {
		await singTogether(priya, mine);
		const who = priya.locator(WHO);
		await expect(who.getByRole('heading', { name: 'Sing it with…' })).toBeFocused();
		await expect(who).toContainText(mine);
		await expect(who.locator('[data-who="open"]')).toContainText('Open: anyone can join');
		await expect(who.getByRole('radio').filter({ hasText: 'Sam' })).toHaveCount(1);
		await priya.keyboard.press('Escape');
		await expect(who).toHaveCount(0);
		await priya.goto('/');
	});

	await test.step('pick Sam → Invite sent to Sam; Sam is asked', async () => {
		({ turnId } = await askSam(priya, sam, mine, sent.priya));
		await expect(sam.locator(INVITE)).toContainText(mine);
	});

	await test.step('Sam answers Yes → queued as Priya and Sam', async () => {
		await sam.locator(INVITE).getByRole('button', { name: 'Sing with Priya' }).click();
		await expect.poll(() => sentOps(sent.sam, 'duet.accept')).toEqual([{ op: 'duet.accept', turnId }]);
		await expect(sam.locator(INVITE)).toHaveCount(0, { timeout: 10_000 });
		await expect(
			toast(sam).getByText(new RegExp(`You're singing ${mine} with Priya\\. \\d+(st|nd|rd|th) in line\\.`))
		).toBeVisible({ timeout: 10_000 });
		await expect(toastSaying(priya, `Sam is in. You're singing ${mine} together.`)).toBeVisible({ timeout: 10_000 });
	});

	await test.step('Turn comes up → both phones: On deck', async () => {
		// Jo's song is on and the duet is next.
		await world.openTv();
		for (const p of [priya, sam]) {
			await p.goto('/turn');
			await expect(p.locator('[data-turn-screen="deck"]')).toBeVisible({ timeout: 20_000 });
			await expectScreen(p, 'G-23');
			await expect(p.locator('[data-region="turn-song"]')).toContainText(mine);
		}
	});

	await test.step("Both singers here → both phones: You're up, with both names", async () => {
		// Jo ends early, so the duet's turn comes now.
		await jo.goto('/turn');
		await jo
			.locator('[data-region="turn-controls"]')
			.getByRole('button', { name: 'End song', exact: true })
			.click({ timeout: 15_000 });
		await jo.getByRole('button', { name: 'End my song' }).click();
		await expect(priya.locator('[data-screen="G-24"]').getByRole('heading', { level: 1 })).toHaveText(
			"You're up, Priya and Sam!",
			{ timeout: 40_000 }
		);
		await expectScreen(priya, 'G-24');
		await expect(sam.locator('[data-screen="G-24"]').getByRole('heading', { level: 1 })).toHaveText(
			"You're up, Sam and Priya!",
			{ timeout: 10_000 }
		);
		await expectScreen(sam, 'G-24');
	});
	await worker.stop();
});

test('flow 08: Sam says No thanks → "Sam said not this time" → Ask someone else → Who with? → Post as open', async ({
	world
}) => {
	test.setTimeout(240_000);
	const { worker, jo, priya, sam, mine, sent } = await room(world);
	// Jo's song held on stage: no TV here, so the demo track would end on the room's clock and Priya's turn come up
	// (her phone to the after-song screen) before Ask someone else.
	await holdStage(jo);
	const { turnId, songId } = await askSam(priya, sam, mine, sent.priya);

	await test.step('No thanks → Sam said not this time, with Ask someone else', async () => {
		await sam.locator(INVITE).getByRole('button', { name: 'Not this time' }).click();
		await expect(toastSaying(sam, 'Told Priya: not this time.')).toBeVisible();
		// The no is held for its toast's Undo, then sent.
		await expect(toastSaying(priya, 'Sam said not this time.')).toBeVisible({ timeout: 15_000 });
		expect(sentOps(sent.sam, 'duet.decline')).toEqual([{ op: 'duet.decline', turnId }]);
		expect(sentOps(sent.sam, 'duet.accept')).toEqual([]);
	});

	await test.step('Ask someone else → the solo pick comes out; Who with?, nothing picked', async () => {
		await priya.getByRole('button', { name: 'Ask someone else' }).click();
		await expect.poll(() => sentOps(sent.priya, 'line.remove')).toEqual([{ op: 'line.remove', turnId }]);
		await expectScreen(priya, 'G-28');
		await expect(priya.locator(`${WHO} [aria-checked="true"]`)).toHaveCount(0);
	});

	await test.step('Open: anyone → Posted on the TV', async () => {
		await priya.locator(`${WHO} [data-who="open"]`).click();
		await priya.locator(WHO).getByRole('button', { name: 'Post it as open' }).click();
		await expect(toastSaying(priya, `Posted on the TV: Priya needs a partner for ${mine}.`)).toBeVisible({
			timeout: 10_000
		});
		// A new turn for the song, posted as open.
		const adds = sentOps(sent.priya, 'line.add');
		expect(adds).toHaveLength(2);
		const open = adds[1];
		expect(open).toEqual({ op: 'line.add', turnId: expect.stringMatching(UUID), songId, partner: { kind: 'open' } });
		expect(open.turnId).not.toBe(turnId);
	});
	await worker.stop();
});

test('flow 08 (#4515): the song is already Sam’s → Sam has it → Sing with Sam → Sam says yes on Sam’s own turn', async ({
	world
}, testInfo) => {
	test.setTimeout(240_000);
	const { worker, jo, priya, sam, mine, sent } = await room(world);
	await holdStage(jo);
	await queueReady(sam, 'caroline');
	let turnId = '';

	await test.step('Priya opens the song: "Sam has it", Sing with Sam first, Add mine beside Save', async () => {
		await priya.locator(`${SHELF} [data-song-card="tile"]`).filter({ hasText: mine }).locator('.open').click();
		const sheet = priya.locator(SONG);
		await expect(sheet.locator('[data-held]')).toHaveText(/Sam has it\s·\s\d+(st|nd|rd|th)/, { timeout: 10_000 });
		await expect(sheet.getByRole('button', { name: 'Add mine' })).toBeVisible();
		await expect(sheet.getByRole('button', { name: 'Sing together' })).toHaveCount(0);
		await priya.screenshot({ path: testInfo.outputPath('g10-sam-has-it-390.png') });
		await sheet.getByRole('button', { name: 'Sing with Sam' }).click();
		await expect(toastSaying(priya, 'Asked Sam.')).toBeVisible({ timeout: 10_000 });
		const asks = sentOps(sent.priya, 'duet.ask');
		expect(asks).toEqual([{ op: 'duet.ask', turnId: expect.stringMatching(UUID) }]);
		turnId = asks[0]?.turnId ?? '';
		// Priya's own phone never offers her ask back to her as an invite.
		await priya.goto('/line');
		await expect(priya.locator('[data-region="duet-invite-banner"]')).toHaveCount(0);
	});

	await test.step('Sam: the banner names Priya; the ask has no "when" line, it is Sam’s own turn', async () => {
		await sam.goto('/line');
		const banner = sam.locator('[data-region="duet-invite-banner"]');
		await expect(banner).toContainText('Priya asked you to sing', { timeout: 10_000 });
		await banner.click();
		const invite = sam.locator(INVITE);
		await expect(invite.getByRole('heading', { name: 'Priya wants to sing with you' })).toBeVisible();
		await expect(invite.locator('.when')).toHaveCount(0);
		await sam.screenshot({ path: testInfo.outputPath('g28-priya-asks-390.png') });
	});

	await test.step('Sam says yes → both phones: singing it together on Sam’s turn', async () => {
		await sam.locator(INVITE).getByRole('button', { name: 'Sing with Priya' }).click();
		await expect.poll(() => sentOps(sent.sam, 'duet.accept')).toEqual([{ op: 'duet.accept', turnId }]);
		await expect(
			toast(priya).getByText(new RegExp(`You're singing ${mine} with Sam\\. \\d+(st|nd|rd|th) in line\\.`))
		).toBeVisible({ timeout: 10_000 });
		// B1: the turn stays Sam's, so Priya spends no pick.
		expect(sentOps(sent.priya, 'line.add')).toEqual([]);
	});
	await worker.stop();
});

test('flow 08 (#5584): Priya asks to join Sam’s song, Sam’s turn comes up, Sam says yes in the intro → Priya hears it', async ({
	world
}) => {
	test.setTimeout(240_000);
	const { worker, jo, priya, sam, mine, sent } = await room(world);
	await holdStage(jo);
	await queueReady(sam, 'caroline');
	let turnId = '';

	await test.step('Priya asks from the song sheet', async () => {
		await priya.locator(`${SHELF} [data-song-card="tile"]`).filter({ hasText: mine }).locator('.open').click();
		await priya.locator(SONG).getByRole('button', { name: 'Sing with Sam' }).click({ timeout: 10_000 });
		await expect(toastSaying(priya, 'Asked Sam.')).toBeVisible({ timeout: 10_000 });
		turnId = sentOps(sent.priya, 'duet.ask')[0]?.turnId ?? '';
		expect(turnId).toMatch(UUID);
	});

	await test.step('Jo’s song ends → Sam’s turn on stage, held in its intro (no TV)', async () => {
		await sendPlayerCommand(jo, { cmd: 'play' });
		await sendPlayerCommand(jo, { cmd: 'skip' });
		const origin = new URL(jo.url()).origin;
		await expect
			.poll(async () => (await serverPlayback(origin)).state, { timeout: 15_000 })
			.toMatchObject({ currentEntryId: turnId, stage: 'intro' });
	});

	await test.step('Sam says yes from the banner → Priya: Sam is in, with no line spot', async () => {
		await sam.goto('/line');
		const banner = sam.locator('[data-region="duet-invite-banner"]');
		await expect(banner).toContainText('Priya asked you to sing', { timeout: 10_000 });
		await banner.click();
		await sam.locator(INVITE).getByRole('button', { name: 'Sing with Priya' }).click();
		await expect.poll(() => sentOps(sent.sam, 'duet.accept')).toEqual([{ op: 'duet.accept', turnId }]);
		await expect(toastSaying(priya, `Sam is in. You're singing ${mine} together.`)).toBeVisible({ timeout: 10_000 });
		await expect(toast(priya).getByText(/in line\./)).toHaveCount(0);
	});
	await worker.stop();
});

/** Loads `at` with `state` until `ready` holds, then runs `check`; a real-room frame that resyncs a surface starts
 *  it over (the fixture reaches open sockets only, D-32). */
async function whileShowing(
	room: FlowRoom,
	at: Moment,
	state: string | undefined,
	ready: () => Promise<void>,
	check: () => Promise<void>
) {
	const where = `flow 08 never passed at ${at}${state ? ` (${state})` : ''} in 60 s; the last try failed on`;
	await expect(async () => {
		await room.load(at, state);
		await ready();
		await check();
	}, where).toPass({ timeout: 60_000 });
}

test('flow 08: Open: anyone → posted on the TV: Open: anyone can join, who needs a partner, for which song', async ({
	room
}) => {
	const { tv } = await room.open('theo', { guest: '/', host: '/search', tv: '/tv?ui=next' });
	const card = tv.page.locator('[data-screen="T-02"] [data-open-duet]');
	await whileShowing(
		room,
		'theo',
		'T-02/open',
		() => expect(card).toBeVisible(QUICK),
		async () => {
			await expectScreen(tv.page, 'T-02');
			// The owner's words (#5006 ruling 3), the song and the instruction on lines of their own (#5040).
			await expect(card).toContainText('Open: anyone?', QUICK);
			// party.js `theo` T-02/open: Priya's Shallow is the open call, with nobody yet (#3856).
			await expect(card.locator('p').first()).toHaveText('Priya needs a partner for', QUICK);
			await expect(card.locator('[data-duet-song]')).toHaveText('Shallow.', QUICK);
			await expect(card.locator('[data-duet-say]')).toHaveText('Say yes on your phone.', QUICK);
		}
	);
});

// shortcut: not built: Discover shows no open call, and only a direct invite sends `duet.accept`; write it then.
test.fixme('flow 08: Open: anyone → posted on Discover, and someone claims it → queued as both (#4539)', async () => {});

test('flow 08: nobody claims it before the turn → On deck: No partner yet, Sing solo or Wait a turn', async ({
	room
}) => {
	const { guest } = await room.open('theo', { guest: '/turn', host: '/search', tv: '/tv?ui=next' });
	const page = guest.page;
	await page.setViewportSize(PHONE);
	const deck = page.locator('[data-turn-screen="deck"]');
	await whileShowing(
		room,
		'duet',
		'deck-open',
		() => expect(deck).toBeVisible(QUICK),
		async () => {
			await expectScreen(page, 'G-23');
			await expect(deck.getByText('No partner yet.')).toBeVisible(QUICK);
			await expect(deck.getByRole('button', { name: 'Sing it solo' })).toBeVisible(QUICK);
			await expect(deck.getByRole('button', { name: 'Wait a turn' })).toBeVisible(QUICK);
		}
	);
});

test("flow 08: one singer missing at the turn → Priya isn't ready: Sing it solo or Move us later", async ({ room }) => {
	const { guest } = await room.open('theo', { guest: '/turn', host: '/search', tv: '/tv?ui=next' });
	const page = guest.page;
	await page.setViewportSize(PHONE);
	const screen = page.locator('[data-turn-screen="partner"]');
	await whileShowing(
		room,
		'theo',
		'partner-missing',
		() => expect(screen).toBeVisible(QUICK),
		async () => {
			await expectScreen(page, 'G-24');
			await expect(screen.getByText("Priya isn't ready.")).toBeVisible(QUICK);
			await expect(screen.getByRole('button', { name: 'Sing it solo' })).toBeVisible(QUICK);
			await expect(screen.getByRole('button', { name: 'Move us later' })).toBeVisible(QUICK);
		}
	);
});

test('flow 08: singing together → the TV labels the lyric lines by name: Priya, Mina, Both', async ({ room }) => {
	const { tv } = await room.open('duet', { guest: '/', host: '/search', tv: '/tv?ui=next' });
	const stage = tv.page.locator('[data-screen="T-04"]');
	await whileShowing(
		room,
		'duet',
		undefined,
		() => expect(stage.locator('.ly[data-part]').first()).toBeAttached(QUICK),
		async () => {
			await expectScreen(tv.page, 'T-04');
			// party.js `duet`: Priya and Mina sing Shallow; the fixture's lines take a, b, both in turn. #6054: each
			// voice's row is marked by its shape (a disc, a diamond), named for a reader; the header's chip names both.
			const mark = (part: 'a' | 'b') =>
				stage.locator(`.ly[data-part="${part}"] .label .mark[data-voice="${part}"]`).first();
			await expect(mark('a')).toHaveAttribute('aria-label', 'Priya', QUICK);
			await expect(mark('b')).toHaveAttribute('aria-label', 'Mina', QUICK);
			await expect(stage.locator('.ly[data-part="both"] .label').first()).toHaveText('Both', QUICK);
			await expect(stage.locator('[data-tv-header] [data-band-chip]')).toContainText('Priya', QUICK);
			await expect(stage.locator('[data-tv-header] [data-band-chip]')).toContainText('Mina', QUICK);
		}
	);
});
