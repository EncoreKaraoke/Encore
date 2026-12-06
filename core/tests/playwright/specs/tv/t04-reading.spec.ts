// T-04's reading line (proposal 46) and English bar (proposal 49) on the new TV: p6-lyrics' three romanization and
// translation tests, ported. The fixture's songs are English, so each spec gives the turn's lyrics what the worker
// writes for a CJK line, on the way to the TV; the room's two switches are fixture overrides, sent live.
import type { Browser, Page } from '@playwright/test';
import { join } from 'node:path';
import { test, expect } from '../../world/fixtures';
import { openTvRoom, type TvRoom } from '../../world/tv-room';
import { tvQuality } from '../../world/tv';
import { watchQuality } from '../../../parity/quality';
import type { LyricDoc } from '$lib/contract';

test.use({ coreEnv: { ENCORE_FIXTURES: '1', ENCORE_PREVIEW_UI: '1' } });

const STAGE = '[data-ui="enc-tv"][data-screen="T-04"]';
const SHOTS = process.env.TV_SHOTS;
const LONG = 'and the longest English line a sung lyric would ever need, wrapping in the bar if it must';

/** Theo's stage, its lyrics given a reading and an English line each by `add`. */
async function stage(
	browser: Browser,
	baseURL: string,
	add: (l: LyricDoc['lines'][number], i: number) => void,
	o: { overrides?: Record<string, string>; scale?: number } = {}
): Promise<TvRoom> {
	const tv = await openTvRoom(browser, baseURL, { at: 'theo', ...o });
	await tv.ctx.route('**/api/tv/turns/*/lyrics', async (route) => {
		const doc = (await (await route.fetch()).json()) as LyricDoc;
		doc.lines.forEach(add);
		await route.fulfill({ json: doc });
	});
	await watchQuality(tv.page);
	await tv.page.reload();
	await expect(tv.page.locator(`${STAGE} .ly[data-role="cur"]`)).toBeVisible();
	return tv;
}

/** What each shown row carries under its words, by role, and the bar. */
const seen = (page: Page) =>
	page.evaluate((sel) => {
		const rows = [...document.querySelectorAll<HTMLElement>(`${sel} .ly:not(.instrumental)`)].filter(
			(r) => getComputedStyle(r).display !== 'none'
		);
		return {
			subs: rows.map((r) => ({ role: r.dataset.role, sub: r.querySelector('.sub')?.textContent ?? null })),
			bar: document.querySelector(`${sel} .english`)?.textContent ?? null
		};
	}, STAGE);

test('the reading sits under each line on the stage but the far one, and the switch takes it off live (proposal 46)', async ({
	browser,
	world
}) => {
	const tv = await stage(browser, world.baseURL, (l, i) => (l.romanization = `reading ${i}`));
	try {
		const read = async () => {
			const s = await seen(tv.page);
			return s.subs.map((r) => (r.role === 'far' ? r.sub === null : !!r.sub?.startsWith('reading ')));
		};
		// The song plays on from the load (a line every 4.5 s). Each row on the stage reads, the far one never; the reading
		// takes room, so T-04's fit (§3) gives the far line and then the sung one way, and current and next always stay.
		await expect
			.poll(
				async () => {
					const s = await seen(tv.page);
					const roles = s.subs.map((r) => r.role);
					return roles.includes('cur') && roles.includes('next') && (await read()).every(Boolean);
				},
				{ timeout: 15_000, message: 'the current or next line lacks its reading, or the far one has one' }
			)
			.toBe(true);
		await tv.load('theo', undefined, { reading: 'off' });
		await expect
			.poll(async () => (await seen(tv.page)).subs.filter((r) => r.sub !== null).length, {
				message: 'Romanization off left a reading on the stage'
			})
			.toBe(0);
		await tv.load('theo');
		await expect
			.poll(async () => (await read()).every(Boolean), { message: 'Romanization on did not bring it back' })
			.toBe(true);
	} finally {
		await tv.close();
	}
});

test('Translation puts the English in a bar with the reading on and in its place with it off (proposal 49)', async ({
	browser,
	world
}) => {
	const tv = await stage(browser, world.baseURL, (l, i) => {
		l.romanization = l.text.toUpperCase();
		l.translation = `english ${i}`;
	});
	try {
		// Translation is off by default: the reading, and no English anywhere.
		await expect
			.poll(async () => {
				const s = await seen(tv.page);
				const reading = s.subs.find((r) => r.role === 'cur')?.sub ?? '';
				return {
					bar: s.bar,
					english: s.subs.some((r) => r.sub?.startsWith('english')),
					cur: /^[^a-z]+$/.test(reading)
				};
			})
			.toEqual({ bar: null, english: false, cur: true });
		await tv.load('theo', undefined, { english: 'on' });
		await expect
			.poll(async () => (await seen(tv.page)).bar?.startsWith('english ') ?? false, {
				message: 'with the reading on, the sung English is not in the bar'
			})
			.toBe(true);
		await tv.load('theo', undefined, { english: 'on', reading: 'off' });
		await expect
			.poll(
				async () => {
					const s = await seen(tv.page);
					return { bar: s.bar, cur: !!s.subs.find((r) => r.role === 'cur')?.sub?.startsWith('english ') };
				},
				{ message: 'with the reading off, the English is not in its place, or the bar stayed' }
			)
			.toEqual({ bar: null, cur: true });
		if (SHOTS) await tv.page.screenshot({ path: join(SHOTS, 't04-english-in-place.png') });
	} finally {
		await tv.close();
	}
});

test('the English bar clears the cheer lane and both bands, and a reading keeps its opening bracket (#1613)', async ({
	browser,
	world
}) => {
	for (const scale of [1, 1.3]) {
		const tv = await stage(
			browser,
			world.baseURL,
			(l) => {
				l.romanization = '「 ' + l.text.toUpperCase();
				l.translation = LONG;
			},
			{ overrides: { english: 'on' }, scale }
		);
		try {
			await expect(tv.page.locator(`${STAGE} .ly[data-role="cur"] .sub`)).toHaveText(/^「 /);
			const clash = () =>
				tv.page.evaluate((sel) => {
					const box = (s: string) => document.querySelector(`${sel} ${s}`)?.getBoundingClientRect() ?? null;
					const bar = box('.english');
					const meet = (o: DOMRect | null) =>
						!!bar && !!o && bar.left < o.right && o.left < bar.right && bar.top < o.bottom && o.top < bar.bottom;
					return {
						bar: !!bar,
						lane: meet(box('.lane')),
						top: meet(box('header')),
						bottom: meet(box('footer')),
						inside: !!bar && bar.right <= window.innerWidth && bar.bottom <= window.innerHeight
					};
				}, STAGE);
			await expect
				.poll(clash, { message: `the English bar meets the TV chrome at ×${scale}` })
				.toEqual({ bar: true, lane: false, top: false, bottom: false, inside: true });
			// The TV's own quality pass with the reading and the bar up: no clipped text, no overlap, the type floor. (The
			// wipe's and the progress's own motion entries are T-04's, under this context's reduced motion.)
			const failures = (await tvQuality(tv.page)).filter((f) => !/reduced-motion|motion-budget/.test(f));
			expect(failures, `quality at ×${scale}`).toEqual([]);
			if (SHOTS) await tv.page.screenshot({ path: join(SHOTS, `t04-reading-bar-x${scale}.png`) });
		} finally {
			await tv.close();
		}
	}
});
