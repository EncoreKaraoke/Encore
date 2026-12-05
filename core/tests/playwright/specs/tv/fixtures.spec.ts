// #2587 (D-32 on the new TV): a fixture reaches /tv?ui=next as the TV's own TvSnapshot, both as the page's first paint
// and over an open socket, so every T- screen can be shown and tested at a fixture moment and state.
import { test, expect } from '../../world/flow-room';
import { soundOn } from '../../world/tv-room';

const scene = (html: string) => /data-scene="([^"]+)"/.exec(html)?.[1];
const code = (html: string) => /data-tv-code="([^"]+)"/.exec(html)?.[1];

test('#2587: /tv?ui=next&at= paints the fixture TvSnapshot first, its state included', async ({ world }) => {
	const page = async (q: string) => (await fetch(`${world.baseURL}/tv?ui=next&at=doors${q}`)).text();
	const doors = await page('');
	expect(scene(doors)).toBe('attract');
	expect(code(doors)).toBe('PINE42');
	expect(scene(await page('&state=T-01/waiting'))).toBe('waiting');
	expect(code(await page('&state=T-01/expired'))).toBe('REED17');
});

test('#2587: a fixture load reaches an open new TV as its TvSnapshot', async ({ room }) => {
	const { tv } = await room.open('doors', { guest: '/', host: '/', tv: '/tv?ui=next' });
	// The TV's sound has had its press, so T-07 (#2117) stays down over the scenes this reads.
	await tv.page.addInitScript(soundOn);
	await tv.page.reload();
	const root = tv.page.locator('[data-ui="enc-tv"]');
	await expect(root).toHaveAttribute('data-screen', 'T-01');
	await room.load('doors', 'T-01/waiting');
	await expect(root).toHaveAttribute('data-scene', 'waiting');
	// The real room's next deltas (a few seconds in) resync the TV, and it is sent the fixture again.
	await tv.page.waitForTimeout(7_000);
	await expect(root).toHaveAttribute('data-scene', 'waiting');
	await room.load('doors', 'T-01/expired');
	await expect(root).toHaveAttribute('data-scene', 'attract');
	await expect(tv.page.locator('[data-tv-code]')).toHaveAttribute('data-tv-code', 'REED17');
	await room.load('theo');
	await expect(root).toHaveAttribute('data-scene', /^(lobby|intro|singing|making)$/);
});
