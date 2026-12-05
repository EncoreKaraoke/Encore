// P20 — THE LEAVE CONFIRM, the one guest action with no undo.
//
// TWO CLAIMS, both of which needed a browser because both are about a dialog's STATE over time rather than
// about what a function returns:
//
//   1. A FAILED leave says so and stays retryable. `leaveRoom` was the only unguarded fetch on the pane: a
//      rejection escaped as an unhandled error and left `leaving` true forever, so the action sat at
//      "Leaving…", disabled, claiming to be in progress — and because `leaving` belongs to a component that
//      stays mounted while the guest stays on /settings/you, closing and reopening the dialog showed the same
//      dead label. The 500 half is a SEPARATE failure the same test covers, because a catch-only guard does not
//      fire for it: fetch resolves, the navigation ran anyway, and a guest who was still a member landed on the
//      Sing tab with nothing saying the leave had failed. A source guard can see the `res.ok` test; only a
//      browser can see that the button comes back and that the second attempt actually leaves.
//   2. The confirm never names a cost it has not been told. `?? 0` once rendered an unknown cost as a confident
//      "You have no songs queued" over a real queue. D-35 deleted GET /api/leave: the old page now counts the cost
//      from the line it holds (`legacyLeaveCost`), unknown until the socket's first line lands. The sentence
//      itself is covered branch-by-branch in tests/unit/lib/leave-cost-sentence.test.ts; what is asserted here is
//      that every open says the neutral line or the real count, and the real count lands.
//
// The POST legs abort and 500 the same way the reported repro did, on D-35's POST /api/room/leave.
//
// NO FAKE WORKER. The cost only needs an ENTRY, so the sparkle on an unprocessed song is enough: /api/process
// enqueues it with nobody to run the job and the queue entry is `queued`, which `removableOnLeave` counts.
import { test, expect } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { openBrowseFromHome } from '../../world/actors';
import type { Page } from '@playwright/test';

/** The refusal paragraph inside the open dialog — a live region, because it arrives after the open announcement. */
const REFUSAL = '[role="alertdialog"] [role="alert"]';

async function openConfirm(phone: Page): Promise<void> {
	await phone.getByRole('button', { name: 'Leave the room' }).click();
	await expect(phone.locator('[role="alertdialog"]')).toBeVisible();
}

async function stay(phone: Page): Promise<void> {
	await phone.getByRole('button', { name: 'Stay' }).click();
	await expect(phone.locator('[role="alertdialog"]')).toBeHidden();
}

test('a failed leave states the failure and stays retryable', async ({ world }) => {
	const phone = await world.openPhone('P20Fail');
	const errors: string[] = [];
	phone.on('pageerror', (e) => errors.push(e.message));

	// `block` is flipped in place rather than re-routing, so the LAST leg proves the retry re-asks: an
	// unroute-then-retry would also pass against a handler that fired no request at all.
	let posts = 0;
	let mode: 'abort' | 'refuse' | 'allow' = 'abort';
	// The old page's Leave goes through legacyLeave to D-35's POST /api/room/leave.
	await phone.route('**/api/room/leave', async (route) => {
		if (route.request().method() !== 'POST') return route.continue();
		posts++;
		if (mode === 'abort') return route.abort('internetdisconnected');
		if (mode === 'refuse')
			return route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"nope"}' });
		return route.continue();
	});

	await phone.goto('/settings/you');
	await openConfirm(phone);
	await phone.getByRole('button', { name: 'Yes, leave' }).click();

	// DEAD WIFI. The reason is stated, and the control the guest has to press again is pressable again.
	await expect(phone.locator(REFUSAL)).toHaveText('Could not leave the room — try again.');
	await expect(phone.getByRole('button', { name: 'Yes, leave' })).toBeEnabled();
	await expect(phone.getByRole('button', { name: 'Leaving…' })).toHaveCount(0);
	// Still on the pane, still a member: a leave that did not happen must not navigate.
	expect(new URL(phone.url()).pathname).toBe('/settings/you');
	expect(posts).toBe(1);

	// The reason does not outlive the attempt that produced it.
	await stay(phone);
	await openConfirm(phone);
	await expect(phone.locator(REFUSAL)).toHaveCount(0);

	// A 500 RESOLVES, so this leg is what a catch alone cannot see.
	mode = 'refuse';
	await phone.getByRole('button', { name: 'Yes, leave' }).click();
	await expect(phone.locator(REFUSAL)).toHaveText('Could not leave the room — try again.');
	expect(new URL(phone.url()).pathname).toBe('/settings/you');
	// Membership probe: GET /api/me is 200 for a joined singer, 401 once they left (D-35 deleted GET /api/leave).
	const stillAMember = await phone.request.get('/api/me');
	expect(stillAMember.ok()).toBe(true);

	// And the retry really re-asks, and really leaves.
	mode = 'allow';
	await phone.getByRole('button', { name: 'Yes, leave' }).click();
	// The old home sends a phone not in the room on to G-02's `/join` (ENC-JOIN-090).
	await expect.poll(() => new URL(phone.url()).pathname).toBe('/join');
	expect(posts).toBe(3);
	expect((await phone.request.get('/api/me')).status()).toBe(401);

	// The unhandled `TypeError: Failed to fetch` the unguarded await used to throw.
	expect(errors).toEqual([]);
});

test('the confirm names no cost until the cost has answered', async ({ world }) => {
	const phone = await world.openPhone('P20Cost');
	await world.awaitDemoTrack();

	// One real queue entry, through the sparkle: the row need not be ready for `removableOnLeave` to count it.
	await openBrowseFromHome(phone);
	await phone.locator(SEL.search).fill('caroline');
	await phone.locator(SEL.sing).first().click();
	await phone.goto('/settings/you');
	const description = phone.locator('[data-slot="alert-dialog-description"]');

	// D-35 deleted GET /api/leave: `legacyLeaveCost` counts the cost from the line this phone holds, read when the
	// confirm opens. Until the socket's first line lands it is unknown (null), so an open then is number-free, never
	// the confident zero; once the line is in, the real count shows. Reopen until it has.
	const NEUTRAL = "Your queued songs are removed, and you'll need to rejoin to sing.";
	const COUNTED = "1 song removed. You'll need to rejoin to sing.";
	const seen: string[] = [];
	await expect
		.poll(async () => {
			await openConfirm(phone);
			const text = ((await description.textContent()) ?? '').replace(/\s+/g, ' ').trim();
			seen.push(text);
			// Enabled whichever it says: the only way out of the room never waits on the count.
			await expect(phone.getByRole('button', { name: 'Yes, leave' })).toBeEnabled();
			await stay(phone);
			return text;
		})
		.toBe(COUNTED);
	// Every open said one of the two, so no open stated a price it had not been told.
	expect(seen.filter((t) => t !== NEUTRAL && t !== COUNTED)).toEqual([]);
});

// THE OPENING IS CENTRED ON EVERY FRAME, not only at rest. `encore-alert-in` once carried the centring
// `translate(-50%, -50%)` in its keyframes while the class list ALSO centred with Tailwind v4's `translate`
// property, so the two stacked and the dialog drew half its size up-left for the whole 120 ms, then snapped.
// The resting frame is always right, which is why this pauses the animation and seeks it: t=0, 50% and 90%.
test('the confirm opens centred on every frame of its animation', async ({ world }) => {
	const phone = await world.openPhone('P20Centre');
	await phone.goto('/settings/you');
	// Paused AS IT STARTS: --motion-fast is over before a round trip from here could catch it.
	await phone.evaluate(() =>
		document.addEventListener(
			'animationstart',
			(e) => (e.target as Element).getAnimations().forEach((a) => a.pause()),
			{
				capture: true
			}
		)
	);
	await phone.getByRole('button', { name: 'Leave the room' }).click();
	const dialog = phone.locator('[role="alertdialog"]');
	await dialog.waitFor({ state: 'attached' });

	for (const at of [0, 0.5, 0.9]) {
		const off = await dialog.evaluate((el, at) => {
			const anims = el.getAnimations();
			for (const a of anims) {
				a.pause();
				a.currentTime = Number(a.effect?.getTiming().duration ?? 0) * at;
			}
			const r = el.getBoundingClientRect();
			return {
				animated: anims.length,
				dx: r.left + r.width / 2 - innerWidth / 2,
				dy: r.top + r.height / 2 - innerHeight / 2
			};
		}, at);
		// Non-vacuity: a run that caught no animation would pass on the broken keyframes.
		expect(off.animated, `t=${at}`).toBeGreaterThan(0);
		expect(Math.abs(off.dx), `t=${at} dx`).toBeLessThan(1);
		expect(Math.abs(off.dy), `t=${at} dy`).toBeLessThan(1);
	}
});
