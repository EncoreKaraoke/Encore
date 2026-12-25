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
	expect(canvas.sort()).toEqual([...kept, '/surprise', '/you'].sort());
	// ENC-NGW-008 (r6 `spot-song`, `spot-artist`): the Song page and the artist's are centre pages too.
	const pages = ['/(client)/search/song/[mediaId]', '/(client)/search/artist/[name]', '/(client)/you/name'];
	// ENC-NGW-006: See all and a crate (r6 `spot-shelf`, `spot-list-crate`, `spot-crate`) are centre pages.
	const lists = [
		'/(client)/room/turns',
		'/(client)/playlists',
		'/(client)/browse/[shelf]',
		'/(client)/crates/[crateId]'
	];
	for (const id of [...pages, ...lists]) expect(isCentrePage(id), id).toBe(true);
	expect(isCentrePage(null)).toBe(false);
});
