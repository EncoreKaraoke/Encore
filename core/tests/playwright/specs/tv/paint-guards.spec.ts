// ENC-TVP-001 (TV-75, TV-76, DL-BLD-45): on every T- screen and state, no element with both a text stroke and a
// text shadow, and none transitioning `all` or anything but transform and opacity. The guard is proved on fixture
// pages first, so a red screen run is the screen's, not the helper's.
import { expect } from '@playwright/test';
import { test } from '../../world/flow-room';
import { openTvFixture } from '../../world/tv-fixture-page';
import { expectPaintGuards, paintGuards, setTvScale } from '../../world/tv';
import { TV_SCREENS, tvRuns } from '../../world/tv-screens';

test('paintGuards: a clean screen passes; stroke with shadow, and transitions of all or layout, fail by name', async ({
	page
}) => {
	await openTvFixture(
		page,
		'<p class="ok">Up next</p>',
		'.ok{transition:opacity .2s,transform .2s;text-shadow:0 0 2px #f0f}'
	);
	expect(await paintGuards(page)).toEqual([]);

	await openTvFixture(
		page,
		'<p id="sign">Encore</p><p id="all">all</p><p id="width">width</p>',
		`#sign{-webkit-text-stroke:2px #f0f;text-shadow:0 0 4px #f0f}
		 #all{transition:all .3s}
		 #width{transition:width .3s,opacity .3s}`
	);
	const f = (await paintGuards(page)).join('\n');
	expect(f).toMatch(/TV-75: <p#sign> has a text stroke \(2px\) and a text shadow/);
	expect(f).toMatch(/TV-76: <p#all> transitions all/);
	expect(f).toMatch(/TV-76: <p#width> transitions width/);
	expect(f).not.toMatch(/opacity/);
});

for (const screen of TV_SCREENS)
	for (const { state, at, c } of tvRuns(screen))
		test(`${screen.id} ${state.name} at ${at}, host=${c.host} ×${c.scale}: paint guards`, async ({ room }) => {
			const sep = screen.path.includes('?') ? '&' : '?';
			const { tv } = await room.open(at, { guest: '/', host: '/', tv: `${screen.path}${sep}at=${at}` });
			await room.load(at, state.state, { host: c.host, ...state.overrides });
			await setTvScale(tv.page, c.scale);
			await expectPaintGuards(tv.page);
		});
