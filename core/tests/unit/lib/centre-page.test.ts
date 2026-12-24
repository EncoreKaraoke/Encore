// ENC-NGW-002 (AT-W-04): which client routes are centre pages on the canvas (wide.md §1's layouts).
import { test, expect } from 'bun:test';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { isCentrePage } from '$lib/client/wide/centre-page';

const ROOT = join(import.meta.dir, '../../../src/routes/(client)');
/** Every page route under (client), as SvelteKit's route id. */
function routes(dir = ROOT, id = '/(client)'): string[] {
	const out: string[] = [];
	for (const e of readdirSync(dir, { withFileTypes: true })) {
		if (e.isFile() && e.name === '+page.svelte') out.push(id);
		if (e.isDirectory()) out.push(...routes(join(dir, e.name), `${id}/${e.name}`));
	}
	return out;
}

test('the canvas pages keep the top band; every other pushed page is a centre page', () => {
	const ids = routes();
	const canvas = ids.filter((id) => !isCentrePage(id)).map((id) => id.replace('/(client)', '') || '/');
	const kept = ['/', '/line', '/now', '/now/deck', '/room', '/search', '/song/[mediaId]'];
	// ENC-NGSR-003's Song page is the phone's; its URL on the canvas is Search with the sheet.
	kept.push('/search/song/[mediaId]');
	expect(canvas.sort()).toEqual([...kept, '/surprise', '/you'].sort());
	// ENC-NGW-006: See all and a crate (r6 `spot-shelf`, `spot-list-crate`, `spot-crate`) are centre pages.
	const pushed = ['/(client)/you/name', '/(client)/room/turns', '/(client)/playlists', '/(client)/browse/[shelf]'];
	for (const id of [...pushed, '/(client)/crates/[crateId]']) expect(isCentrePage(id), id).toBe(true);
	expect(isCentrePage(null)).toBe(false);
});
