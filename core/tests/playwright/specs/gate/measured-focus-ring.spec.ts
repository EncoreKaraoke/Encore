/*
 * CLAIM 4: the focus indicator's FORM, on a genuinely `:focus-visible` element, measured on the PAINT rather
 * than read out of a stylesheet.
 *
 * ONE TEST: the two surfaces feed one verdict, and the non-vacuity floor counts the elements both of them
 * actually drove into focus. An element that could not be put into `:focus-visible` is UNMEASURED, never
 * satisfied — that is the whole difference between this and a source scan.
 */
import { test, expect } from '../../world/fixtures';
import { SEL } from '../../world/selectors';
import { CONTROL_SELECTOR, FLOORS, FOCUS_VISIBLE, INERT_SELECTOR } from './measured-design-register';
import type { Page } from '@playwright/test';

interface FocusReading {
	what: string;
	tag: string;
	focusVisible: boolean;
	style: string;
	width: number;
	color: string;
	ring: { style: string; width: number; color: string; on: string } | null;
	shadowChanged: boolean;
	wanted: string;
}

test('CLAIM 4 every focusable control draws a >=2px outline in the resolved focus cyan, measured on the render', async ({
	world
}) => {
	const page = await world.openPhone(`Focus${Date.now() % 1_000_000}`);
	await page.setViewportSize({ width: 390, height: 844 });
	// An admin, so A-09's selects and slider are reachable.
	await world.becomeHost(page);

	const badFocus: string[] = [];
	const focusReadings: FocusReading[] = [];

	// Two surfaces: the phone route carries the search FIELD, the one control whose ring is on its wrapper, while
	// A-09 carries selects, toggles and a range input, whose rings come from different rules (the old /settings/server
	// that held them went with #2177).
	for (const where of ['/', '/admin/profile']) {
		await page.goto(where);
		// A DWELL before a PAINT is read: the route's own transition has to finish, or the outline read back is
		// the one on an element still moving.
		await page.waitForTimeout(600);
		focusReadings.push(
			...(await page.evaluate(
				({ controlSelector, inertSelector, focusVisibleSelector }) => {
					// Every control's ring is DS-13's cyan (the second test checks its form), resolved the way the
					// cascade does rather than re-parsing the token file.
					const encProbe = document.createElement('span');
					encProbe.style.color = 'var(--enc-color-accent-focus)';
					document.body.appendChild(encProbe);
					const enc = getComputedStyle(encProbe).color;
					encProbe.remove();

					const out = [];
					for (const el of [...document.querySelectorAll<HTMLElement>(controlSelector)]) {
						const cs0 = getComputedStyle(el);
						if (
							cs0.visibility === 'hidden' ||
							cs0.display === 'none' ||
							el.hasAttribute('disabled') ||
							el.closest(inertSelector)
						)
							continue;
						if (el.getBoundingClientRect().height === 0) continue;
						const shadowUnfocused = cs0.boxShadow;
						el.focus({ preventScroll: true });
						const visible = el.matches(focusVisibleSelector);
						const cs = getComputedStyle(el);
						/*
						 * THE INDICATOR MAY BE ON THE FIELD RATHER THAN ON THE CONTROL: a composite field is one box to
						 * anyone looking at it, so the ring belongs around the whole of it. The walk goes UP three levels
						 * (a field wrapper is one) and reports the first ancestor satisfying the floor. A widening of
						 * WHERE, never of WHAT — the same >=2px in the resolved focus cyan is still required.
						 */
						let ring: { style: string; width: number; color: string; on: string } | null = null;
						for (let node = el.parentElement, hops = 0; node && hops < 3; node = node.parentElement, hops++) {
							const acs = getComputedStyle(node);
							const w = parseFloat(acs.outlineWidth) || 0;
							if (acs.outlineStyle !== 'none' && w >= 2) {
								ring = {
									style: acs.outlineStyle,
									width: w,
									color: acs.outlineColor,
									on: node.className || node.tagName
								};
								break;
							}
						}
						out.push({
							what: (el.getAttribute('aria-label') || el.textContent || el.tagName)
								.trim()
								.replace(/\s+/g, ' ')
								.slice(0, 34),
							tag: el.tagName.toLowerCase(),
							focusVisible: visible,
							style: cs.outlineStyle,
							width: parseFloat(cs.outlineWidth) || 0,
							color: cs.outlineColor,
							ring,
							shadowChanged: cs.boxShadow !== shadowUnfocused,
							wanted: enc
						});
						el.blur();
					}
					return out;
				},
				{ controlSelector: CONTROL_SELECTOR, inertSelector: INERT_SELECTOR, focusVisibleSelector: FOCUS_VISIBLE }
			))
		);
	}

	const focusedMeasured = focusReadings.length;
	for (const f of focusReadings) {
		const who = `${f.tag} "${f.what}"`;
		// an element we could not put into :focus-visible is UNMEASURED, never satisfied.
		if (!f.focusVisible) {
			badFocus.push(`${who}: could not be driven into :focus-visible, so its indicator is UNMEASURED — not passed`);
			continue;
		}
		// The control's own ring, or the field wrapper's — see the probe for why a composite field carries it.
		const drawn =
			f.style === 'none' || f.width < 2 ? f.ring : { style: f.style, width: f.width, color: f.color, on: 'itself' };
		if (!drawn) {
			badFocus.push(
				`${who}: outline is ${f.style} ${f.width}px and no ancestor within three levels draws one${f.shadowChanged ? ' — the ring is drawn by box-shadow alone' : ''}`
			);
			continue;
		}
		if (drawn.color !== f.wanted) {
			badFocus.push(
				`${who}: ring on ${drawn.on} drawn in ${drawn.color}, but its focus colour resolves to ${f.wanted}`
			);
		}
	}

	expect
		.soft(
			badFocus,
			'CLAIM 4 every focusable control draws a >=2px outline in the resolved focus cyan, measured on the render'
		)
		.toEqual([]);
	// NON-VACUITY: a drive that focused nothing would report CLAIM 4 satisfied over an empty set.
	expect
		.soft(focusedMeasured, `the focus arm examined real controls — >=${FLOORS.focusedMeasured}`)
		.toBeGreaterThanOrEqual(FLOORS.focusedMeasured);
});

/*
 * DS-13, DL-BLD-02, DL-00-01 (was OPEN-G1): on every screen the ring is 3px at a 3px offset, cyan on the phone and
 * admin and rice on the TV (04 TV-39). Since ENC-CLN-004 no attribute scopes it, so the arm mounts plain controls on
 * each served screen, the error page included. A box that forces a 2px ring is measured the same way and must FAIL,
 * so the claim can tell 2px from 3px.
 */
type Ring = { what: string; visible: boolean; style: string; width: string; offset: string; color: string };
type Want = { color: string; width: string; offset: string };

/** What is wrong with each ring against `want`; empty when every one is the solid ring wanted. */
function ringFailures(rings: Ring[], want: Want): string[] {
	return rings.flatMap((r) => {
		const got = { visible: r.visible, style: r.style, width: r.width, offset: r.offset, color: r.color };
		const ok = { visible: true, style: 'solid', width: want.width, offset: want.offset, color: want.color };
		const same = (Object.keys(ok) as (keyof typeof ok)[]).every((k) => got[k] === ok[k]);
		return same ? [] : [`${r.what}: ${JSON.stringify(got)}, wanted ${JSON.stringify(ok)}`];
	});
}

/** The ring tokens of one surface: the phone's, or the TV's, whose rem is scaled for the room. */
type RingVars = { color: string; width: string; offset: string };
const PHONE_RING: RingVars = {
	color: '--enc-color-accent-focus',
	width: '--enc-border-tube-pressed',
	offset: '--enc-border-focus-offset'
};
const TV_RING: RingVars = {
	color: '--enc-color-accent-focus-tv',
	width: '--enc-border-tv-tube-pressed',
	offset: '--enc-border-tv-focus-offset'
};

/** Mounts three controls (and three forcing a 2px ring) in `host`, focuses each, and reads the paint. */
async function measureEncRings(page: Page, vars: RingVars, host = 'body') {
	return page.evaluate(
		({ focusVisible, vars, host }) => {
			const into = document.querySelector(host);
			if (!into) throw new Error(`no ${host} to mount the ring probes in`);
			const mount = (twoPx: boolean) => {
				const root = document.createElement('div');
				if (twoPx) root.dataset.probe = '2px';
				root.innerHTML =
					'<button type="button">Probe</button><a href="#probe">Probe link</a><input aria-label="Probe">';
				into.appendChild(root);
				return root;
			};
			const style = document.createElement('style');
			// Important, so it beats a ring scoped by a more specific rule (the TV's `.scene :focus-visible`).
			style.textContent =
				"[data-probe='2px'] :focus-visible { outline-width: 2px !important; outline-offset: 2px !important; }";
			document.head.appendChild(style);
			// Resolved as an OUTLINE, so a width is snapped to the device pixel the way the ring's own is.
			const resolve = (on: Element, color: string, width = '2px', offset = '2px') => {
				const probe = document.createElement('span');
				probe.style.outline = `${width} solid ${color}`;
				probe.style.outlineOffset = offset;
				on.appendChild(probe);
				const cs = getComputedStyle(probe);
				const out = { color: cs.outlineColor, width: cs.outlineWidth, offset: cs.outlineOffset };
				probe.remove();
				return out;
			};
			const read = (el: HTMLElement) => {
				el.focus({ preventScroll: true });
				const cs = getComputedStyle(el);
				const r = {
					what: el.textContent || el.getAttribute('aria-label') || el.tagName,
					visible: el.matches(focusVisible),
					style: cs.outlineStyle,
					width: cs.outlineWidth,
					offset: cs.outlineOffset,
					color: cs.outlineColor
				};
				el.blur();
				return r;
			};
			const root = mount(false);
			const twoPx = mount(true);
			const controls = (r: Element) => [...r.querySelectorAll<HTMLElement>('button, a, input')];
			return {
				enc: controls(root).map(read),
				twoPx: controls(twoPx).map(read),
				want: { enc: resolve(root, `var(${vars.color})`, `var(${vars.width})`, `var(${vars.offset})`) },
				// The phone's ring at the rem it is designed at: 3px / 3px is what DL-00-01 decided.
				phonePx: resolve(root, 'red', 'var(--enc-border-tube-pressed)', 'var(--enc-border-focus-offset)'),
				cyan: resolve(root, 'var(--enc-color-accent-focus)').color
			};
		},
		{ focusVisible: FOCUS_VISIBLE, vars, host }
	);
}

/** One served screen per surface that loads app.css: the phone's tabs, a moment, the admin, and the error page. */
const RING_SCREENS = ['/', '/line', '/you', '/room', '/turn', '/admin', '/admin/profile', '/no-such-page'];

test('CLAIM 4 a control on every screen draws the 3px / 3px cyan ring', async ({ world }) => {
	const page = await world.openPhone(`Ring${Date.now() % 1_000_000}`);
	await page.setViewportSize({ width: 390, height: 844 });
	// An admin, so the admin screens are served rather than its sign-in.
	await world.becomeHost(page);
	for (const where of RING_SCREENS) {
		await page.goto(where, { waitUntil: 'networkidle' });
		// A screen that is an open sheet traps focus inside it, so the probes go in the sheet. On a phone /line is Now,
		// a page (ENC-NGBE-090).
		const modal = '[aria-modal="true"]';
		if (where === '/line') await expect(page.locator('[data-region="now-page"]')).toBeVisible();
		const m = await measureEncRings(page, PHONE_RING, (await page.locator(modal).count()) ? modal : 'body');

		expect([m.phonePx.width, m.phonePx.offset], `${where}: the ring tokens resolve to 3px / 3px`).toEqual([
			'3px',
			'3px'
		]);
		expect(m.enc).toHaveLength(3);
		expect(ringFailures(m.enc, m.want.enc), `CLAIM 4 the ring on ${where}`).toEqual([]);
		expect(ringFailures(m.twoPx, m.want.enc), `CLAIM 4 rejects a 2px ring on ${where}`).toHaveLength(3);
	}
});

test('CLAIM 4 on the TV a control draws the 3px / 3px rice ring (TV-39)', async ({ world }) => {
	const tv = await world.openTv();
	await tv.locator(SEL.tvScene).first().waitFor({ timeout: 30_000 });
	// In the scene, because TvApp scopes TV-39's ring to `.scene :focus-visible` since the TV switch (ENC-TVC-090).
	const m = await measureEncRings(tv, TV_RING, SEL.tvScene);

	// 0.1875rem, the phone's 3px, at the TV's room-scaled rem: what TV-39 names "3 px" on a 1080p screen.
	expect(m.enc).toHaveLength(3);
	expect(m.want.enc.color, 'the TV ring is rice, not the phone cyan').not.toBe(m.cyan);
	expect(ringFailures(m.enc, m.want.enc), 'CLAIM 4 the TV ring').toEqual([]);
	expect(ringFailures(m.twoPx, m.want.enc), 'CLAIM 4 rejects a 2px ring on the TV').toHaveLength(3);
});
