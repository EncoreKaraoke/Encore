// G-24 slice 1 (You're up) on an ENCORE_FIXTURES=1 build: `?at=theo&state=youre-up` puts Sam's song on stage in its
// intro, and the guest phone (Sam) on `/turn` shows You're up. Start in view at 320 × 130 %, focus and Tab, the count's
// one Start, the duet title, the partner-not-ready form, reduced motion, and the ignition once per turn.
// The fixture room reaches open sockets only (D-32), so each state is loaded once the page's socket is up.
import type { Page } from '@playwright/test';
import { test, expect, type FlowRoom } from '../../world/flow-room';

const UP = '[data-screen="G-24"]';

/** Every `cmd` frame this page's sockets send, by its op. */
function sentOps(page: Page): string[] {
	const ops: string[] = [];
	page.on('websocket', (ws) =>
		ws.on('framesent', ({ payload }) => {
			if (typeof payload !== 'string' || !payload.startsWith('{')) return;
			const f = JSON.parse(payload) as { t?: string; op?: { op?: string } };
			if (f.t === 'cmd' && f.op?.op) ops.push(f.op.op);
		})
	);
	return ops;
}

/** Sam's phone on `/turn` holding the `theo` moment with `state`. */
async function turn(room: FlowRoom, state: string, before?: (page: Page) => Promise<void>): Promise<Page> {
	const { guest } = await room.open('theo', { guest: '/turn', host: '/search', tv: '/tv' });
	if (before) await before(guest.page);
	await show(room, guest.page, state);
	return guest.page;
}

/** Loads `theo` with `state` until the turn screen holds. A real-room frame that lands after a load can resync the
 *  phone to the real room (the fixture is a stand-in on open sockets, D-32), so the load goes again. */
async function show(room: FlowRoom, page: Page, state: string): Promise<void> {
	await expect(async () => {
		await room.load('theo', state);
		await expect(page.locator('[data-region="turn"]')).toBeVisible({ timeout: 2_000 });
	}).toPass({ timeout: 30_000 });
}

test('G-24-AT-01, AT-10: at 320 × 130 % Start is in view; focus starts on the sign; Tab reaches Start', async ({
	room
}) => {
	const page = await turn(room, 'youre-up', async (p) => {
		await p.setViewportSize({ width: 320, height: 640 });
		await p.evaluate(() => (document.documentElement.dataset.text = '130'));
	});
	const screen = page.locator(UP);
	await expect(screen.getByRole('heading', { level: 1, name: "You're up, Sam!" })).toBeFocused();
	await expect(screen.getByText('Key 0 (original) · guide low')).toBeVisible();
	const start = screen.getByRole('button', { name: 'Start' });
	await expect(start).toBeInViewport({ ratio: 1 });
	await page.keyboard.press('Tab');
	await expect(start).toBeFocused();
});

test('G-24-AT-09: the count shows 5, goes down, and sends one play.resume at 0', async ({ room }) => {
	let ops: string[] = [];
	const page = await turn(room, 'youre-up', async (p) => {
		// The listener and the fake clock both need the page's next socket and timers, so it opens again under them.
		ops = sentOps(p);
		await p.clock.install();
		const opened = p.waitForEvent('websocket');
		await p.reload();
		const ws = await opened;
		await ws.waitForEvent('framereceived', {
			predicate: (f) => typeof f.payload === 'string' && f.payload.includes('"t":"snapshot"')
		});
	});
	const screen = page.locator(UP);
	await expect(screen.locator('.reason')).toHaveText('Starts by itself in 5 seconds');
	await page.clock.runFor(1_000);
	await expect(screen.locator('.reason b')).toHaveText('4');
	await page.clock.runFor(4_000);
	await expect.poll(() => ops.filter((o) => o === 'play.resume').length).toBe(1);
	await page.clock.runFor(3_000);
	expect(ops.filter((o) => o === 'play.resume')).toHaveLength(1);
});

test('G-24-AT-14: a duet names both singers', async ({ room }) => {
	const page = await turn(room, 'youre-up-duet');
	await expect(page.locator(UP).getByRole('heading', { level: 1 })).toHaveText("You're up, Sam and Priya!");
});

test('G-24-AT-08: partner not ready asks Sing it solo or Move us later, with no count and no bloom', async ({
	room
}) => {
	const page = await turn(room, 'partner-missing');
	const screen = page.locator('[data-turn-screen="partner"]');
	await expect(screen.getByText("Priya isn't ready.")).toBeVisible();
	await expect(screen.getByRole('button', { name: 'Sing it solo' })).toBeVisible();
	await expect(screen.getByRole('button', { name: 'Move us later' })).toBeVisible();
	await expect(screen.getByText(/Starts by itself/)).toHaveCount(0);
	await expect(screen.locator('[data-region="turn-bloom"]')).toHaveCount(0);
});

test('G-24 §6: Move us later is not optimistic: refused (the real room has no such turn), the plate stays and Sam stays on /turn', async ({
	room
}) => {
	const page = await turn(room, 'partner-missing');
	await page.locator('[data-turn-screen="partner"]').getByRole('button', { name: 'Move us later' }).click();
	await expect(page.getByText('Moved your duet back one turn. You keep it together.')).toHaveCount(0);
	await page.waitForTimeout(1_000);
	expect(new URL(page.url()).pathname).toBe('/turn');
	await expect(page.getByText('Moved your duet back one turn. You keep it together.')).toHaveCount(0);
});

test('G-24-AT-11: with reduced motion nothing on You’re up is running', async ({ room }) => {
	const page = await turn(room, 'youre-up', (p) => p.emulateMedia({ reducedMotion: 'reduce' }));
	await expect(page.locator(UP)).toBeVisible();
	await expect(page.locator(`${UP} .ignite`)).toHaveCount(0);
	const running = await page.evaluate(() => {
		const finite = (a: Animation) => a.effect?.getTiming().iterations !== Infinity;
		return document.getAnimations().filter((a) => a.playState === 'running' && finite(a)).length;
	});
	expect(running).toBe(0);
});

test('G-24 §9: the ignition runs under the youre-up exception, once per turn: not again when the screen comes back', async ({
	room
}) => {
	const page = await turn(room, 'youre-up');
	await expect(page.locator(`${UP} [data-motion-exception="youre-up"]`)).toHaveCount(1);
	// The first showing marks the turn as ignited on this phone (the load may have shown it more than once already).
	expect(await page.evaluate(() => sessionStorage.getItem('enc-ignited:turn-sam-valerie'))).toBe('1');
	// Away and back to the same turn (the stand-in, then You're up again): no second ignition.
	await room.load('theo');
	await expect(page.locator(UP)).toHaveCount(0);
	await show(room, page, 'youre-up');
	await expect(page.locator(`${UP} .ignite`)).toHaveCount(0);
});
