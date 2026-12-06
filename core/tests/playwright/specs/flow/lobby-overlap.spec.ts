// On a short TV panel the lobby's (T-02) typed join address must never be intersected, let alone painted over, by
// Who's here, at any roster size the real path can produce.
//
// 1280x720 and 1366x768 are the old bug's own sizes; 1920x1080 is a non-regression floor, there so a "fix" that
// simply hid the row would fail too. The new TV shows 5-8 people as as many chips as fit before "+ n more", and
// bubbles and a count past that (T-02 section 7), so 9 is past the step.
//
// Four properties are asserted together on purpose: the address clear of Who's here, the address painted at its
// own centre, no one in the row cut off the screen, and no one covered. Showing the whole room must not be bought by
// silently dropping the people it names.
import { test, expect } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { longNames, seedRoster } from '../../world/presence';
import { joinData } from '../../world/join';

test.use({ coreEnv: { ENCORE_PREVIEW_UI: '1' } });

const VIEWPORTS = [
	{ width: 1280, height: 720 },
	{ width: 1366, height: 768 },
	{ width: 1920, height: 1080 }
];

/** The warmup join card's address line: a fresh room's look. */
const ADDRESS = '[data-join-card] .name';

/** Reads the geometry the property is ABOUT, in one round trip so nothing can shift between measurements. */
async function readOverlap(page: import('@playwright/test').Page) {
	return page.evaluate(
		({ address, whosHere }) => {
			const url = document.querySelector(address);
			if (!url) throw new Error('no lobby address element');
			const here = document.querySelector(whosHere);
			const ub = url.getBoundingClientRect();
			const hb = here?.getBoundingClientRect() ?? null;
			const hit = document.elementFromPoint(ub.left + ub.width / 2, ub.top + ub.height / 2);
			// The faces the row shows: 5-8 people get as many chips as fit before "+ n more" (T-02 section 7).
			const faces = [...(here?.querySelectorAll('[data-here-chip], .bubbles > *') ?? [])].filter((el) =>
				el.checkVisibility()
			);
			const more = here?.querySelector<HTMLElement>('[data-here-chip] ~ .count');
			const moreN = more?.checkVisibility() ? Number(more.textContent?.match(/\d+/)?.[0] ?? 0) : 0;
			const W = window.innerWidth;
			const H = window.innerHeight;
			const crosses = (a: DOMRect, b: DOMRect) =>
				a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
			return {
				overlap: hb ? crosses(ub, hb) : false,
				paintedOwn: !!hit && (hit === url || url.contains(hit)),
				painted: hit ? `${hit.tagName}.${String(hit.getAttribute('class') ?? '').split(' ')[0]}` : null,
				inRow: !!hit && !!here?.contains(hit),
				faces: faces.length,
				chips: faces.filter((f) => f.matches('[data-here-chip]')).length,
				moreN,
				cut: faces.filter((f) => {
					const r = f.getBoundingClientRect();
					return r.left < -0.5 || r.top < -0.5 || r.right > W + 0.5 || r.bottom > H + 0.5;
				}).length,
				covered: faces.filter((f) => {
					const r = f.getBoundingClientRect();
					const h = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
					return !h || !(h === f || f.contains(h) || h.contains(f));
				}).length
			};
		},
		{ address: ADDRESS, whosHere: SEL.tvWhosHere }
	);
}

const CASES = [
	{ label: 'n=3', names: longNames('A', 3) },
	{ label: 'n=8, the most chips', names: longNames('B', 8) },
	{ label: 'n=9, past the chips into bubbles', names: longNames('C', 9) }
];

for (const { label, names } of CASES) {
	test(`the lobby address stays clear of Who's here at ${label}`, async ({ world }) => {
		const roster = await seedRoster(world.baseURL, names);
		const tv = await world.openTv();
		try {
			// The lobby is a started party's (an unstarted one keeps T-01 up), and the world starts one only for
			// `openPhone`. The starter holds no socket, so is away and not counted in Who's here.
			expect((await tv.request.post('/api/join', { data: joinData(world.code, 'Starter') })).ok()).toBe(true);
			const start = await tv.request.post('/api/room/start');
			expect([200, 409], `could not start the party: ${start.status()}`).toContain(start.status());
			for (const viewport of VIEWPORTS) {
				await tv.setViewportSize(viewport);
				// Wait for the room to have SYNCED rather than sleeping: the row is what the address must clear.
				await expect(tv.locator(SEL.tvLobby)).toBeVisible({ timeout: 15_000 });
				await expect(tv.locator(SEL.tvWhosHere)).toContainText(
					names.length <= 8 ? `Who's here - ${names.length}` : `${names.length} here`,
					{ timeout: 15_000 }
				);
				await expect(tv.locator(ADDRESS)).toBeVisible();
				// The row refits after a resize, a frame or two later.
				await tv.waitForTimeout(300);

				const m = await readOverlap(tv);
				const where = `${label} @ ${viewport.width}x${viewport.height}`;
				expect(m.overlap, `${where}: the address is intersected by Who's here`).toBe(false);
				expect(m.paintedOwn, `${where}: ${m.painted} is painted over the address centre`).toBe(true);
				expect(m.inRow, `${where}: the address centre hit-tests INTO Who's here`).toBe(false);
				expect(m.faces, `${where}: Who's here shows no one`).toBeGreaterThan(0);
				// Chips that don't fit are counted, never dropped: the chips shown and "+ n more" are everyone.
				if (m.chips) expect(m.chips + m.moreN, `${where}: chips plus "+ n more" miss someone`).toBe(names.length);
				expect(m.cut, `${where}: people in Who's here fall off the screen`).toBe(0);
				expect(m.covered, `${where}: people in Who's here sit under something else`).toBe(0);
			}
		} finally {
			await roster.release();
		}
	});
}
