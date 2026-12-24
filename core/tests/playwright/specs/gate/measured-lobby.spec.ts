/*
 * CLAIM 6: Between (T-02), measured on the render, swept at 6/10/12/13 guests. Between has no roster (#6052): everyone
 * is the header's "n here", which must count them all on one line with the anchor uncut and uncovered. A realistic
 * long LAN address must still draw the join QR in the vis box.
 *
 * ONE TEST: the four roster sizes are one INCREMENTAL drive (guests are added to a room that keeps the ones already
 * in it). Each size is a soft arm, so a failure at 10 still reports 12 and 13.
 */
import { test, expect } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { seedRoster, type Roster } from '../../world/presence';
import { joinData } from '../../world/join';
import type { Page } from '@playwright/test';

/** The names the old gate swept with, verbatim: name LENGTH is what fills the row, so these are not interchangeable
 *  with generated padding. */
const NAMES = [
	'Bartholomew',
	'Alexandria',
	'Maximilian',
	'Christopher',
	'Evangeline',
	'Sebastian',
	'Anastasia',
	'Montgomery',
	'Josephine',
	'Wilhelmina',
	'Fitzgerald',
	'Konstantin',
	'Persephone'
];

async function readLobby(page: Page) {
	return page.evaluate(() => {
		const anchor = document.querySelector('[data-tv-header] [data-slot="anchor"]');
		const cnt = anchor?.querySelector('.cnt');
		const W = window.innerWidth;
		const H = window.innerHeight;
		const hits: string[] = [];
		// The anchor's drawn parts (count, code, QR mark): each whole on screen and on top at its centre. The visually
		// hidden label (`.vh`, a 1 px clip) is said, not drawn, so it is not hit-tested.
		for (const f of [...(anchor?.children ?? [])].filter((el) => el.checkVisibility())) {
			const r = f.getBoundingClientRect();
			if (r.width <= 1 || r.height <= 1) continue;
			const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
			const cut = r.left < -0.5 || r.top < -0.5 || r.right > W + 0.5 || r.bottom > H + 0.5;
			if (cut || !top || !(f === top || f.contains(top) || top.contains(f)))
				hits.push(`${f.className || f.nodeName} ${cut ? 'cut' : `under ${top?.nodeName}`}`);
		}
		const said = (cnt?.textContent ?? '').match(/(\d+)/);
		const qr = document.querySelector('[data-tv-between] [data-box="vis"] svg.qr path');
		return {
			count: said ? Number(said[1]) : 0,
			lines: cnt ? cnt.getClientRects().length : 0,
			hits,
			docOverflow: document.documentElement.scrollWidth - window.innerWidth,
			qr: !!qr?.getAttribute('d')
		};
	});
}

test('CLAIM 6 Between counts everyone in the header, uncut, and draws the join QR at a long LAN address', async ({
	world
}) => {
	const tv = await world.openTv();

	/*
	 * A ROUTABLE, LONG LAN ADDRESS, the worst case for the address arm. The `world` fixture owns core's env, so it is
	 * set through the `joinOrigin` SETTING, which outranks the env var by design (src/lib/server/public-origin.ts).
	 * The write needs the host key. The joined host is one more person, which is why every count below is a FLOOR.
	 */
	const port = new URL(world.baseURL).port;
	const joinResponse = await tv.request.post('/api/join', { data: joinData(world.code, 'GateOrigin') });
	expect(joinResponse.ok(), `could not join: ${joinResponse.status()}`).toBe(true);
	await world.becomeHost(tv);
	const settingsResponse = await tv.request.put('/api/admin/network', {
		data: { joinOrigin: `http://192.168.1.20:${port}` }
	});
	expect(settingsResponse.ok(), `could not set the join origin: ${settingsResponse.status()}`).toBe(true);
	// The lobby is a started party's (an unstarted one keeps T-01 up): the world starts one only for `openPhone`.
	const start = await tv.request.post('/api/room/start');
	expect([200, 409], `could not start the party: ${start.status()}`).toContain(start.status());

	const rosters: Roster[] = [];
	let joined = 0;
	let qrDrawn = false;
	try {
		for (const count of [6, 10, 12, 13]) {
			if (joined < count) {
				// Each with a HELD phone socket: presence is "has an open socket", so a joined singer with none is away.
				rosters.push(await seedRoster(world.baseURL, NAMES.slice(joined, count)));
				joined = count;
			}
			await tv.reload();
			await expect(tv.locator(SEL.tvLobby)).toBeVisible({ timeout: 15_000 });
			// A BOUNDED POLL, not an assertion: presence arrives over the socket, and a row that never fills must be
			// REPORTED by the arm below rather than abort the remaining counts.
			const deadline = Date.now() + 15_000;
			while ((await readLobby(tv)).count < count && Date.now() < deadline) await tv.waitForTimeout(200);
			// A dwell before the geometry read: the row refits as it fills.
			await tv.waitForTimeout(900);
			const r = await readLobby(tv);
			expect
				.soft(
					r.count >= count && r.lines === 1 && r.hits.length === 0 && r.docOverflow <= 0,
					`CLAIM 6 Between at >=${count} guests counts everyone, uncut: count=${r.count} (>= ${count}) ` +
						`lines=${r.lines} hits=${JSON.stringify(r.hits)} docOverflow=${r.docOverflow}`
				)
				.toBe(true);
			if (r.qr) qrDrawn = true;
		}
		expect.soft(qrDrawn, 'CLAIM 6 the join QR was drawn for the long LAN address').toBe(true);
	} finally {
		for (const roster of rosters) await roster.release();
	}
});
