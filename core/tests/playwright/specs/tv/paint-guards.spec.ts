// ENC-TVP-001 (TV-75, TV-76, DL-BLD-45): no element with both a text stroke and a text shadow, and none transitioning
// `all` or anything but transform and opacity. The guard is proved on fixture pages here, so a red screen run is the
// screen's, not the helper's; every T- screen and state runs it in contain.spec.ts, in the same pass as TV-55 (#4094).
import { expect } from '@playwright/test';
import { test } from '../../world/flow-room';
import { openTvFixture } from '../../world/tv-fixture-page';
import { paintGuards } from '../../world/tv';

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
