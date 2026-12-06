/*
 * CLAIM 6: the lobby (T-02), measured on the render. Only a render settles that the join address is ONE unbreakable
 * token at a realistic long LAN address, and that no one in Who's here is cut or covered, swept at 6/10/12/13 guests,
 * because name length is load-bearing here.
 *
 * ONE TEST: the four roster sizes are one INCREMENTAL drive (guests are added to a room that keeps the ones already
 * in it), and the address arm is taken once, on the first sweep. Each size is a soft arm, so a failure at 10 still
 * reports 12 and 13.
 *
 * On the new TV: Who's here is as many chips as fit before "+ n more" to 8 people, then bubbles and a count (T-02
 * section 7). It has no fullscreen control, so "covered" is any other element over a chip's centre. The address is
 * the warmup join card's (a fresh room's look).
 */
import { test, expect } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { seedRoster, type Roster } from '../../world/presence';
import { joinData } from '../../world/join';
import type { Page } from '@playwright/test';

test.use({ coreEnv: { ENCORE_PREVIEW_UI: '1' } });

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
	return page.evaluate((whosHere) => {
		const here = document.querySelector(whosHere);
		// The faces the row shows: 5-8 people get as many chips as fit before "+ n more" (T-02 section 7).
		const faces = [...(here?.querySelectorAll('[data-here-chip], .bubbles > *') ?? [])].filter((el) =>
			el.checkVisibility()
		);
		const more = here?.querySelector<HTMLElement>('[data-here-chip] ~ .count');
		const moreN = more?.checkVisibility() ? Number(more.textContent?.match(/\d+/)?.[0] ?? 0) : 0;
		const W = window.innerWidth;
		const H = window.innerHeight;
		const hits: string[] = [];
		for (const f of faces) {
			const r = f.getBoundingClientRect();
			const x = r.left + r.width / 2;
			const y = r.top + r.height / 2;
			const top = document.elementFromPoint(x, y);
			const cut = r.left < -0.5 || r.top < -0.5 || r.right > W + 0.5 || r.bottom > H + 0.5;
			if (cut || !top || !(f === top || f.contains(top) || top.contains(f)))
				hits.push(`${(f.textContent ?? '').trim() || f.nodeName} ${cut ? 'cut' : `under ${top?.nodeName}`}`);
		}
		const said = (here?.textContent ?? '').match(/Who's here - (\d+)|(\d+) here/);
		const addr = document.querySelector('[data-join-card] .name');
		return {
			count: said ? Number(said[1] ?? said[2]) : 0,
			faces: faces.length,
			chips: faces.filter((f) => f.matches('[data-here-chip]')).length,
			moreN,
			hits,
			docOverflow: document.documentElement.scrollWidth - window.innerWidth,
			addr: addr
				? {
						text: addr.textContent,
						scrollW: addr.scrollWidth,
						clientW: addr.clientWidth,
						lines: addr.getClientRects().length
					}
				: null
		};
	}, SEL.tvWhosHere);
}

test("CLAIM 6 the lobby shows everyone in Who's here uncovered, and its join address never breaks mid-token", async ({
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
	let addrChecked = false;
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
					r.count >= count && r.faces > 0 && r.hits.length === 0 && r.docOverflow <= 0,
					`CLAIM 6 lobby at >=${count} guests shows everyone uncovered: count=${r.count} (>= ${count}) ` +
						`faces=${r.faces} hits=${JSON.stringify(r.hits)} docOverflow=${r.docOverflow}`
				)
				.toBe(true);
			// Chips that don't fit are counted, never dropped: the chips shown and "+ n more" are everyone. Against the
			// row's own count, since the guest counts are floors.
			if (r.chips)
				expect
					.soft(r.chips + r.moreN, `CLAIM 6 at >=${count} guests: chips plus "+ n more" miss someone`)
					.toBe(r.count);
			if (!addrChecked && r.addr) {
				addrChecked = true;
				expect
					.soft(
						r.addr.text?.includes('192.168.1.20') && r.addr.scrollW <= r.addr.clientW + 1 && r.addr.lines <= 1,
						`CLAIM 6 the join address fits one line, no mid-token break: "${r.addr.text}" ` +
							`scrollW=${r.addr.scrollW} clientW=${r.addr.clientW} lines=${r.addr.lines}`
					)
					.toBe(true);
			}
		}
		expect.soft(addrChecked, 'CLAIM 6 the join address was measured: the warmup join card never showed').toBe(true);
	} finally {
		for (const roster of rosters) await roster.release();
	}
});
