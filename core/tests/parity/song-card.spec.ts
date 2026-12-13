// QA-04, DL-BLD-10 (ENC-DS-106): the C2 song card, card by card, at 0.1 %. The app side is the gallery's parity
// fixtures (`[data-parity]` groups of `[data-song-card]`); the prototype side is the same song's card cropped from the
// route each group names, found by its open button's `data-go="sheet/{id}"` (app.js:146, :155).
import { test, expect, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { BASE_LAUNCH_ARGS, resolveChromium } from '../playwright/world/chromium';
import { startGallery, type Gallery } from '../playwright/world/gallery';
import { SONG_CARD_MAX_DIFF, VIEWPORTS, hideDevChrome, injectAppFonts } from './harness';

// Grayscale text on both sides: Chrome picks LCD or grayscale anti-aliasing by compositing, which a crop can't see.
test.use({ launchOptions: { executablePath: resolveChromium(), args: [...BASE_LAUNCH_ARGS, '--disable-lcd-text'] } });

const PROTO = `http://127.0.0.1:${process.env.ENCORE_PARITY_PORT}`;
const ROUTES = ['discover', 'search/valer', 'browse/room'] as const;
// Rows fill the page column, which is only the gallery's at 390; a tile is 128px on every surface.
const CASES = [
	{ vp: 'p390', frame: 'phone', layouts: ['tile', 'row'] },
	{ vp: 'w1280', frame: 'wide', layouts: ['tile'] }
] as const;
// A tile is see-through, so both sides get the same page colour behind it, and each tile is compared at its own
// height rather than stretched to its rail's tallest. The gallery frame sits on a whole pixel (its 0.8rem gutter
// would put every card on a fraction). The cards' own styles are untouched.
const SAME_GROUND = '.tile, [data-song-card="tile"] { background: var(--enc-color-bg); align-self: flex-start; }';
const WHOLE_PIXEL = '.frame { padding-inline: var(--enc-space-base) !important; }';
const PREP_CLOCK =
	"#5160: a song still to be made wears the clock tag with the box's own time, or To make; the prototype prints 2 min to get ready";
// Cases that differ today, by `#${route} @${vp}`: expected to fail, so a fix shows as a pass to unmark.
const KNOWN: Record<string, string> = {
	// #5160: Livin' on a Prayer, still to be made, wears the clock tag with "To make"; the prototype prints "2 min to get
	// ready" (on the tile it wraps to two lines).
	'#discover @p390': PREP_CLOCK,
	'#browse/room @p390': PREP_CLOCK,
	'#discover @w1280': PREP_CLOCK
};

test.describe.configure({ mode: 'serial' });

let gallery: Gallery;
test.beforeAll(async () => {
	test.setTimeout(90_000);
	gallery = await startGallery('/components/enc');
});
test.afterAll(async () => gallery?.stop());

async function cardsIn(page: Page, route: string, layouts: readonly string[]) {
	const all = await page
		.locator(`[data-parity="${route}"] [data-song-card]`)
		.evaluateAll((els) =>
			els.map((e) => ({ layout: e.getAttribute('data-song-card')!, id: e.getAttribute('data-song-id')! }))
		);
	return all.filter((c) => layouts.includes(c.layout));
}

for (const { vp, frame, layouts } of CASES)
	for (const route of ROUTES)
		test(`C2 song cards from #${route} @${vp}`, async ({ page }, info) => {
			test.setTimeout(120_000);
			const known = KNOWN[`#${route} @${vp}`];
			test.fail(!!known, `known difference: ${known}`);
			await page.setViewportSize(VIEWPORTS[vp]);
			await gallery.open(page, `/components/enc/frame?frame=${frame}&section=C2`, '[data-section="C2"]');
			await injectAppFonts(page);
			await page.addStyleTag({ content: SAME_GROUND + WHOLE_PIXEL });
			const cards = await cardsIn(page, route, layouts);
			test.skip(cards.length === 0, `no ${layouts.join('/')} parity fixtures for #${route}`);

			const proto = await page.context().newPage();
			await proto.setViewportSize(VIEWPORTS[vp]);
			await proto.goto(`${PROTO}/prototypes/app/client/index.html#${route}`);
			await injectAppFonts(proto);
			await hideDevChrome(proto);
			// No Now bar, as on the gallery: its top line can sit under a last-row tile's crop.
			await proto.addStyleTag({ content: `${SAME_GROUND} .nb { visibility: hidden; }` });
			await proto.waitForTimeout(600);

			for (const { layout, id } of cards) {
				const cls = layout === 'tile' ? '.tile:not(.dup)' : '.srow';
				const want = proto.locator(`${cls}:has(> .open[data-go="sheet/${id}"])`).first();
				await expect(want, `#${route} has no ${layout} for ${id}`).toBeVisible();
				const got = page.locator(`[data-parity="${route}"] [data-song-card="${layout}"][data-song-id="${id}"]`);
				// Put the app card on the prototype card's sub-pixel offset, so both crops round the same way.
				await want.scrollIntoViewIfNeeded();
				await got.scrollIntoViewIfNeeded();
				const [pb, gb] = [(await want.boundingBox())!, (await got.boundingBox())!];
				const frac = (v: number) => v - Math.floor(v); // A layout offset, not a transform: borders snap to the pixel grid from their layout position.
				await got.evaluate(
					(el, [dx, dy]) => {
						const s = (el as HTMLElement).style;
						s.position = 'relative';
						s.left = `${dx}px`;
						s.top = `${dy}px`;
					},
					[frac(pb.x) - frac(gb.x), frac(pb.y) - frac(gb.y)]
				);
				const name = `C2-${route.replace(/\W+/g, '-')}-${layout}-${id}-${vp}.png`;
				const path = info.snapshotPath(name);
				mkdirSync(dirname(path), { recursive: true });
				writeFileSync(path, await want.screenshot({ animations: 'disabled' }));
				expect(await got.screenshot({ animations: 'disabled' }), name).toMatchSnapshot(name, {
					maxDiffPixelRatio: SONG_CARD_MAX_DIFF,
					threshold: 0.1
				});
			}
		});
