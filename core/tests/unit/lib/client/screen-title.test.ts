import { expect, test } from 'bun:test';
import { readdirSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { screenTitle } from '$lib/client/shell/screen-title';

// SC 2.4.2 (#4686): every phone screen has a title of its own, which the route announcer reads on each move.

const ROUTES = resolve(import.meta.dir, '../../../../src/routes');
/** The route id of every `+page.svelte` under a phone group, as SvelteKit writes `page.route.id`. */
function pageIds(group: string): string[] {
	const root = join(ROUTES, group);
	const walk = (dir: string): string[] =>
		readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
			e.isDirectory() ? walk(join(dir, e.name)) : e.name === '+page.svelte' ? [dir] : []
		);
	return walk(root).map((dir) => ['', group, ...relative(root, dir).split(sep).filter(Boolean)].join('/'));
}

test('every (client) and (moment) page has its own title, and none names the app', () => {
	const ids = [...pageIds('(client)'), ...pageIds('(moment)')];
	expect(ids.length).toBeGreaterThan(40);
	const untitled = ids.filter((id) => !screenTitle(id));
	expect(untitled).toEqual([]);
	for (const id of ids) expect(screenTitle(id)).not.toMatch(/\bEncore\b/);
});

test('the screens a guest moves between are told apart', () => {
	expect(screenTitle('/(client)')).toBe('Discover');
	expect(screenTitle('/(client)/search')).toBe('Search');
	expect(screenTitle('/(client)/room/sound')).toBe('Sound and output');
	expect(screenTitle('/(moment)/turn')).toBe('Your turn');
});

test('#5170 (G-23, R5-29): a screen the page names wins over its route, and clearing it gives the route back', () => {
	expect(screenTitle('/(moment)/turn', 'On deck')).toBe('On deck');
	expect(screenTitle('/(moment)/turn', null)).toBe('Your turn');
	expect(screenTitle(null, 'On deck')).toBe('On deck');
});

test('a sheet over Discover keeps its title; an unknown route keeps the fallback', () => {
	expect(screenTitle('/(client)/song/[mediaId]')).toBe('Discover');
	expect(screenTitle(null)).toBeNull();
	expect(screenTitle('/admin')).toBeNull();
});
