// On a short TV panel Between's (T-02) join QR must never be intersected, let alone painted over, by the header, at
// any roster size the real path can produce. Between has no roster (#6052): the room is the header's "n here".
//
// 1280x720 and 1366x768 are the old bug's own sizes; 1920x1080 is a non-regression floor, there so a "fix" that
// simply hid the QR would fail too.
//
// Three properties are asserted together on purpose: the QR clear of the header, the QR painted at its own centre,
// and the count whole on screen. Showing the whole room must not be bought by covering the way in.
import { test, expect } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { longNames, seedRoster } from '../../world/presence';
import { joinData } from '../../world/join';

const VIEWPORTS = [
	{ width: 1280, height: 720 },
	{ width: 1366, height: 768 },
	{ width: 1920, height: 1080 }
];

/** Between's join QR plate, in the vis box. */
const QR = '[data-tv-between] [data-box="vis"] .plate';

/** Reads the geometry the property is ABOUT, in one round trip so nothing can shift between measurements. */
async function readOverlap(page: import('@playwright/test').Page) {
	return page.evaluate(
		({ qr, here }) => {
			const plate = document.querySelector(qr);
			if (!plate) throw new Error('no Between QR plate');
			const header = document.querySelector('[data-tv-header]')!;
			const cnt = document.querySelector(here);
			const pb = plate.getBoundingClientRect();
			const hb = header.getBoundingClientRect();
			const cb = cnt?.getBoundingClientRect() ?? null;
			const hit = document.elementFromPoint(pb.left + pb.width / 2, pb.top + pb.height / 2);
			const crosses = (a: DOMRect, b: DOMRect) =>
				a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
			const W = window.innerWidth;
			const H = window.innerHeight;
			return {
				overlap: crosses(pb, hb),
				paintedOwn: !!hit && (hit === plate || plate.contains(hit)),
				painted: hit ? `${hit.tagName}.${String(hit.getAttribute('class') ?? '').split(' ')[0]}` : null,
				cut: !cb || cb.left < -0.5 || cb.top < -0.5 || cb.right > W + 0.5 || cb.bottom > H + 0.5
			};
		},
		{ qr: QR, here: SEL.tvWhosHere }
	);
}

const CASES = [
	{ label: 'n=3', names: longNames('A', 3) },
	{ label: 'n=8', names: longNames('B', 8) },
	{ label: 'n=9', names: longNames('C', 9) }
];

for (const { label, names } of CASES) {
	test(`Between's join QR stays clear of the header at ${label}`, async ({ world }) => {
		const roster = await seedRoster(world.baseURL, names);
		const tv = await world.openTv();
		try {
			// Between is a started party's (an unstarted one keeps T-01 up), and the world starts one only for
			// `openPhone`. The starter holds no socket, so is away and not counted.
			expect((await tv.request.post('/api/join', { data: joinData(world.code, 'Starter') })).ok()).toBe(true);
			const start = await tv.request.post('/api/room/start');
			expect([200, 409], `could not start the party: ${start.status()}`).toContain(start.status());
			for (const viewport of VIEWPORTS) {
				await tv.setViewportSize(viewport);
				// Wait for the room to have SYNCED rather than sleeping.
				await expect(tv.locator(SEL.tvLobby)).toBeVisible({ timeout: 15_000 });
				await expect(tv.locator(SEL.tvWhosHere)).toContainText(`${names.length} here`, { timeout: 15_000 });
				await expect(tv.locator(QR)).toBeVisible();
				// The screen refits after a resize, a frame or two later.
				await tv.waitForTimeout(300);

				const m = await readOverlap(tv);
				const where = `${label} @ ${viewport.width}x${viewport.height}`;
				expect(m.overlap, `${where}: the QR is intersected by the header`).toBe(false);
				expect(m.paintedOwn, `${where}: ${m.painted} is painted over the QR centre`).toBe(true);
				expect(m.cut, `${where}: the header's count falls off the screen`).toBe(false);
			}
		} finally {
			await roster.release();
		}
	});
}
