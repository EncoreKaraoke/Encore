// TV-55 (04 §11): each band and independent region sets `contain: layout paint`, so a change inside one never
// relayouts or repaints the stage. The check is proved on fixture pages first (a band without it fails by name), then
// run on every T- screen and state, with the paint guards (TV-75, TV-76) in the same pass.
import { expect, type Page } from '@playwright/test';
import { test } from '../../world/flow-room';
import { openTvFixture } from '../../world/tv-fixture-page';
import { paintGuards } from '../../world/tv';
import { TV_SCREENS, tvRuns } from '../../world/tv-screens';

/** The bands and regions TV-55 names, as the TV's markup marks them. */
const REGIONS: [name: string, selector: string][] = [
	// The one next-gen header (ENC-NGTV-001); T-04's bottom band went with #6054.
	['top band', 'header.band'],
	// The band itself, not the scene root, which carries `data-band` too while one shows.
	['notice band', '[data-region="band"]'],
	['cheer layer', '[data-damage-exempt="cheer-lane"]'],
	["Who's here row", '[data-whos-here] .row[role="group"]'],
	// The up-next column is the line card: T-13's column lets the card overflow it, so only the card is contained.
	['line card', '[data-line-card]'],
	['idea card', '[data-idea]'],
	['recap card', '[data-recap-card]'],
	['finale card', 'article[data-card]'],
	['board card', 'section[data-card]'],
	['making steps', '[data-region="steps"]'],
	['lyric region', '.middle > .lyrics'],
	['QR plate', '.plate[data-size]']
];

/** Each region on the page, and a TV-55 line for each one whose computed `contain` lacks layout or paint. */
async function containment(page: Page): Promise<{ found: string[]; failures: string[] }> {
	return page.evaluate((regions) => {
		const found = new Set<string>();
		const failures: string[] = [];
		for (const [name, selector] of regions)
			for (const el of document.querySelectorAll(selector)) {
				found.add(name);
				const c = getComputedStyle(el).contain;
				const words = c.split(/\s+/);
				// `strict` and `content` both include layout and paint.
				const ok = c === 'strict' || c === 'content' || (words.includes('layout') && words.includes('paint'));
				if (!ok) failures.push(`TV-55: the ${name} <${el.tagName.toLowerCase()}> has contain: ${c}`);
			}
		return { found: [...found], failures };
	}, REGIONS);
}

test('containment: layout paint, strict and content pass; a band without them fails by name', async ({ page }) => {
	await openTvFixture(
		page,
		'<header class="band"></header><aside data-damage-exempt="cheer-lane"></aside><div data-idea></div>',
		'.band{contain:layout paint}aside{contain:strict}[data-idea]{contain:content}'
	);
	expect(await containment(page)).toEqual({ found: ['top band', 'cheer layer', 'idea card'], failures: [] });

	await openTvFixture(
		page,
		'<header class="band"></header><div data-line-card></div><div data-band="paused" data-region="band"></div>',
		'[data-line-card]{contain:paint}[data-region]{contain:layout}'
	);
	expect((await containment(page)).failures).toEqual([
		'TV-55: the top band <header> has contain: none',
		'TV-55: the notice band <div> has contain: layout',
		'TV-55: the line card <div> has contain: paint'
	]);
});

// T-02, the lobby, is not in TV_SCREENS yet, and it is the one screen with the Who's here row.
for (const at of ['crowd3', 'crowd20'] as const)
	test(`T-02 at ${at}: contain, Who's here row included`, async ({ room }) => {
		const { tv } = await room.open(at, { guest: '/', host: '/', tv: `/tv?ui=next&at=${at}` });
		await room.load(at, 'T-02');
		const { found, failures } = await containment(tv.page);
		expect(found).toEqual(expect.arrayContaining(["Who's here row", 'line card', 'QR plate']));
		expect(failures).toEqual([]);
	});

// Each region shows on at least one of these, so a selector the markup no longer matches fails here, by name, rather
// than leaving its region unchecked everywhere.
const SHOWS: [id: string, state: string][] = [
	['T-04', 'crowd'],
	['T-13', 'default'],
	['T-12', 'finale'],
	['T-10', 'belters'],
	['T-05', 'getting ready'],
	['T-03', 'last song'],
	['T-04', 'paused'],
	['T-11', 'so far']
];
// The notice band shows no state in TV_SCREENS any more: T-04's Paused, Skipped and Couldn't play are header states
// (#6054), leaving it Connected again, after T-16 (T-06.spec.ts reads its box and its contain).
const UNSHOWN = new Set(['notice band']);
test('every region in the list is found on some screen', async ({ room }) => {
	test.setTimeout(120_000);
	const { tv } = await room.open('crowd3', { guest: '/', host: '/', tv: '/tv?ui=next' });
	const seen = new Set<string>();
	const look = async () => (await containment(tv.page)).found.forEach((n) => seen.add(n));
	await room.load('crowd3', 'T-02');
	await look();
	for (const [id, name] of SHOWS) {
		const s = TV_SCREENS.find((x) => x.id === id)!.states.find((x) => x.name === name)!;
		await room.load(s.at ?? 'crowd3', s.state, s.overrides);
		await look();
	}
	expect([...seen].sort()).toEqual(
		REGIONS.map(([n]) => n)
			.filter((n) => !UNSHOWN.has(n))
			.sort()
	);
});

// One pass per case for TV-55 and paint-guards.spec.ts's TV-75/TV-76: the room and screen are nearly all of a case's
// time, so the two checks share them (#4094). Each is soft, so a red case names every check it failed.
for (const screen of TV_SCREENS)
	for (const { state, at, c } of tvRuns(screen))
		test(`${screen.id} ${state.name} at ${at}, host=${c.host}: contain and paint guards`, async ({ room }) => {
			const sep = screen.path.includes('?') ? '&' : '?';
			const { tv } = await room.open(at, { guest: '/', host: '/', tv: `${screen.path}${sep}at=${at}` });
			await room.load(at, state.state, { host: c.host, ...state.overrides });
			const { found, failures } = await containment(tv.page);
			test.info().annotations.push({ type: 'regions', description: found.join(', ') || 'none' });
			expect.soft(failures, 'TV-55 contain').toEqual([]);
			expect.soft(await paintGuards(tv.page), 'TV-75/TV-76 paint guards').toEqual([]);
		});
