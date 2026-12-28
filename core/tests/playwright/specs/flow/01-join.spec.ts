// ENC-QA-010, flow 01 (flows/01-join.md, 05 §4.3 QA-10): join the party on a real build, one test per branch of the
// flow's diagram, each step on the screen it names (G-01, G-02, G-03, G-05) with that screen's copy, on a 390 phone.
// The diagram's words predate the screen specs; the copy asserted is the screens' (en.ts), and each test names its step.
import type { Browser, Page } from '@playwright/test';
import { test, expect, expectScreen } from '../../world/flow-room';
import type { World } from '../../world/fixtures';
import { toastSaying } from '../../world/toast';
import { leaveFromProfile } from '../../world/exits';
import { en } from '$lib/copy/en';
import { t } from '$lib/copy/en-tv';

const PHONE = { width: 390, height: 844 };
const j = en.join;

/** A phone that has never joined: its own context, no cookies. */
async function newPhone(world: World, browser: Browser): Promise<Page> {
	const page = await (await browser.newContext({ baseURL: world.baseURL, viewport: PHONE })).newPage();
	return page;
}

/** G-01's name view, filled and joined; lands on G-05. */
async function joinAs(page: Page, name: string): Promise<void> {
	await expectScreen(page, 'G-01');
	const cta = page.getByRole('button', { name: j.name.cta });
	// R5-02 (P3): dimmed until a name is typed; its reason is a toast on a tap, not text beside it.
	await expect(cta, 'Join stays off until a name is typed').toHaveAttribute('aria-disabled', 'true');
	await page.getByLabel(j.name.label).fill(name);
	await expect(cta).toBeEnabled();
	await cta.click();
	await expect(page).toHaveURL(/\/$/, { timeout: 15_000 });
	await expectScreen(page, 'G-05');
}

/** On auto, the phase clock's tick moves the room to the wall clock's phase, and T-02 then reads by the hour. */
async function holdWarmup(phone: Page): Promise<void> {
	const res = await phone.request.put('/api/room/phase', { data: { mode: 'manual' } });
	expect(res.ok(), `PUT /api/room/phase manual: ${res.status()}`).toBe(true);
}

const shotDir = process.env.PLAYLIST_SHOTS;
/** The PR's frames at 390 and 360, when asked for. */
async function shoot(page: Page, name: string): Promise<void> {
	if (!shotDir) return;
	for (const width of [390, 360]) {
		await page.setViewportSize({ width, height: PHONE.height });
		await page.screenshot({ path: `${shotDir}/${name}-${width}.png` });
	}
	await page.setViewportSize(PHONE);
}

test('AT-J-01 (ENC-NGSH-005): from the TV QR a new guest types a name, picks a colour and lands on the Room tab', async ({
	world,
	browser
}) => {
	const sam = await newPhone(world, browser);
	await sam.goto(`/join/${world.code}`);
	await expectScreen(sam, 'G-01');
	await sam.getByLabel(j.name.label).fill('Sam');
	await sam.getByRole('button', { name: j.name.changeColour }).click();
	await sam.getByRole('button', { name: 'Lime', exact: true }).click();
	await expect(sam.getByRole('button', { name: 'Lime', exact: true })).toHaveAttribute('aria-pressed', 'true');
	await shoot(sam, 'join-colour');
	await sam.getByRole('button', { name: en.nav.back }).click();
	await shoot(sam, 'join-name');
	await sam.getByRole('button', { name: j.name.cta }).click();
	await expect(sam).toHaveURL(/\/$/, { timeout: 15_000 });
	await expect(sam.getByRole('link', { name: en.nav.room, exact: true })).toHaveAttribute('aria-current', 'page');
	// Lime is the fifth colour: the join kept the pick.
	const me = await (await sam.request.get('/api/me')).text();
	expect(me).toContain('"slot":5');
	await sam.context().close();
});

test('AT-J-02 (ENC-NGSH-005): a wrong room code shows the wrong-code plate and the field keeps the code', async ({
	world,
	browser
}) => {
	const sam = await newPhone(world, browser);
	await sam.goto('/join');
	await expect(sam.getByRole('textbox')).toBeFocused();
	const wrong = world.code === 'ZZZZ99' ? 'ZZZZ98' : 'ZZZZ99';
	await sam.keyboard.type(wrong);
	await sam.getByRole('button', { name: j.code.cta }).click();
	await expect(sam.getByRole('alert')).toContainText(j.code.wrongTitle);
	await expect(sam.getByRole('textbox')).toHaveValue(wrong);
	await shoot(sam, 'join-code-wrong');
	await sam.context().close();
});

test('flow 01, typed address: G-02 with no code; a wrong code says so; the TV’s code opens G-01', async ({
	world,
	browser
}) => {
	const sam = await newPhone(world, browser);
	await sam.goto('/join');
	await expectScreen(sam, 'G-02');
	await expect(sam.getByRole('heading', { name: j.code.label })).toBeVisible();
	// The boxes take focus once the page hydrates; keys typed before that are lost (#5562).
	await expect(sam.getByRole('textbox')).toBeFocused();
	await sam.keyboard.type(world.code === 'ZZZZ99' ? 'ZZZZ98' : 'ZZZZ99');
	await sam.getByRole('button', { name: j.code.cta }).click();
	const plate = sam.getByRole('alert');
	await expect(plate).toContainText(j.code.wrongTitle);
	await expect(plate).toContainText(j.code.wrongBody);
	await expectScreen(sam, 'G-02');
	// Back to the code screen: the boxes, cleared, take the TV's code.
	for (let i = 0; i < 6; i++) await sam.keyboard.press('Backspace');
	await expect(plate).toHaveCount(0);
	await sam.keyboard.type(world.code);
	await sam.getByRole('button', { name: j.code.cta }).click();
	await expect(sam).toHaveURL(new RegExp(`/join/${world.code}$`));
	await expectScreen(sam, 'G-01');
	// #4726: a real room has no name yet, so the screen's one h1 is the lead, never an empty sign.
	await expect(sam.getByRole('heading', { level: 1 })).toHaveText(j.name.joining);
	await expect(sam.locator('[data-screen="G-01"] .sign')).toHaveCount(0);
	await sam.context().close();
});

test('flow 01, scanned QR on a new phone: G-01, Join off until a name, then G-05; the TV names who is in, and the lobby says hello once the party starts', async ({
	world,
	browser
}) => {
	const tv = await world.openTv();
	await expectScreen(tv, 'T-01');
	await expect(tv.locator('[data-screen="T-01"]')).toContainText(t.tv.t01.live.none);
	const sam = await newPhone(world, browser);
	await sam.goto(`/join/${world.code}`);
	await joinAs(sam, 'Sam');
	// In, but the party not started (D-39): the TV stays on attract, naming who is in, and its QR still works.
	await expectScreen(tv, 'T-01');
	await expect(tv.locator('[data-screen="T-01"]')).toContainText(t.tv.t01.live.one('Sam'));
	// The host's join starts the night (world.openPhone posts /api/room/start): attract gives way to the lobby.
	const alex = await world.openPhone('Alex');
	await holdWarmup(alex);
	await expectScreen(tv, 'T-02');
	await expect(tv.locator('[data-screen="T-02"] .here-row')).toContainText('Sam');
	await sam.context().close();
});

test('flow 01, a name already here: Is that you?; I’m someone else is back on the name view with the name told apart', async ({
	world,
	browser
}) => {
	await world.openPhone('Priya');
	const sam = await newPhone(world, browser);
	await sam.goto(`/join/${world.code}`);
	await expectScreen(sam, 'G-01');
	await sam.getByLabel(j.name.label).fill('priya');
	await expect(sam.getByText(j.name.clashTitle('Priya'))).toBeVisible();
	await expect(sam.getByText(j.name.clashBody('Priya'))).toBeVisible();
	await expect(sam.getByRole('button', { name: j.name.cta })).toBeDisabled();
	await sam.getByRole('button', { name: j.name.clashOther }).click();
	await expectScreen(sam, 'G-01');
	await expect(sam.getByLabel(j.name.label)).toHaveValue('priya B');
	await expect(toastSaying(sam, j.name.clashAdded)).toBeVisible();
	await sam.getByRole('button', { name: j.name.cta }).click();
	await expect(sam).toHaveURL(/\/$/, { timeout: 15_000 });
	await expectScreen(sam, 'G-05');
	await sam.context().close();
});

test('flow 01, a phone seen before: G-03 Welcome back; Not me is the name view; Start singing is G-05', async ({
	world
}) => {
	// Priya, kept (G-31's Keep), leaves; the phone she comes back on is recognised.
	const priya = await world.openPhone('Priya');
	await priya.setViewportSize(PHONE);
	await priya.goto('/you/account');
	const keep = priya.locator('[data-screen="G-31"]').getByRole('switch', { name: en.you.account.keep });
	await expect(keep).toBeEnabled({ timeout: 15_000 });
	const kept = priya.waitForResponse((r) => r.url().endsWith('/api/me/keep') && r.request().method() === 'POST');
	await keep.click();
	expect((await kept).status()).toBe(200);
	await leaveFromProfile(priya);

	await priya.goto(`/join/${world.code}`);
	await expectScreen(priya, 'G-03');
	await expect(priya.getByRole('heading', { name: j.back.title('Priya') })).toBeVisible();
	// Not me: the name view, empty, on the same URL.
	await priya.getByRole('button', { name: j.name.clashOther }).click();
	await expectScreen(priya, 'G-01');
	await expect(priya.getByLabel(j.name.label)).toHaveValue('');
	// Scanned again, I'm in: one tap home.
	await priya.goto(`/join/${world.code}`);
	await expectScreen(priya, 'G-03');
	await priya.getByRole('button', { name: j.back.cta }).click();
	await expect(priya).toHaveURL(/\/$/, { timeout: 15_000 });
	await expectScreen(priya, 'G-05');
});

test('flow 01, can’t reach the party: offline, G-02 says Reconnecting and Find waits; back online it finds the party', async ({
	world,
	browser
}) => {
	const sam = await newPhone(world, browser);
	await sam.goto('/join');
	await expectScreen(sam, 'G-02');
	await expect(sam.getByRole('textbox')).toBeFocused();
	await sam.keyboard.type(world.code);
	await sam.context().setOffline(true);
	await expect(sam.locator('[data-region="conn-banner"]')).toContainText('Reconnecting…', { timeout: 6_000 });
	const find = sam.getByRole('button', { name: j.code.cta });
	await expect(find).toBeDisabled();
	await sam.context().setOffline(false);
	await expect(find).toBeEnabled({ timeout: 15_000 });
	await find.click();
	await expectScreen(sam, 'G-01');
	await sam.context().close();
});

// shortcut: a phone scanning after the end can't be shown it yet: the join preview's `410 room_ended` waits for the
// night to have an end (join-request.ts, ENC-API-139). Until then this branch is a phone in the room when it ends.
test('flow 01, the party has ended: S-07 Party’s over, with the recap to see, never a dead end', async ({ world }) => {
	const alex = await world.openPhone('Alex');
	await world.becomeHost(alex);
	const sam = await world.openPhone('Sam');
	await sam.setViewportSize(PHONE);
	expect((await alex.request.post('/api/room/night/end', { data: {} })).status()).toBe(200);
	await expect(sam).toHaveURL(/\/ended$/);
	await expectScreen(sam, 'S-07');
	await expect(sam.locator('[data-screen="S-07"] h1')).toHaveText(en.state.ended.title);
	await expect(sam.locator('[data-screen="S-07"]')).toContainText(en.state.ended.byNoSongs('Alex'));
	await expect(sam.locator('[data-screen="S-07"] a[href="/you/nights/tonight"]')).toBeVisible();
});
