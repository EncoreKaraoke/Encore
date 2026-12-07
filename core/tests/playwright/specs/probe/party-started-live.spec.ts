// ENC-GATE-6 (#2162), 03 D-39: the party starting reaches every phone live. Ana's Now bar says the party hasn't
// started; Theo starts it from his phone; Ana's bar moves on with no reload of hers.
import { test, expect } from '../../world/fixtures';
import { en } from '$lib/copy/en';

// The hold before Start the party is on only with the new screens (`holdUntilStarted`).
test.use({ startParty: false, coreEnv: { ENCORE_PREVIEW_UI: '1' } });

test('a second phone sees started flip without a reload (D-39)', async ({ world }) => {
	const ana = await world.openPhone('Ana');
	const theo = await world.openPhone('Theo');
	const bar = ana.locator('[data-region="nowbar"]');
	await expect(bar).toContainText(en.nowbar.preParty, { timeout: 15_000 });
	let loads = 0;
	ana.on('load', () => loads++);

	const res = await theo.request.post('/api/room/start');
	expect(res.status()).toBe(200);

	await expect(bar).not.toContainText(en.nowbar.preParty, { timeout: 10_000 });
	await expect(bar).toContainText(en.nowbar.nobody);
	expect(loads, 'no reload on the second phone').toBe(0);
});
