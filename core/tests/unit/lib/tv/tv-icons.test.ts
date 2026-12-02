// The TV draws from its own three-mark map so /tv never ships the phone's icon set (#1677).
import { test, expect } from 'bun:test';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { ICON_PATHS } from '$lib/ui/icons';
import { TV_ICON_PATHS } from '$lib/ui/tv-icons';

const TV_DIRS = ['src/lib/tv', 'src/routes/tv'];

function sources(dir: string): string[] {
	return readdirSync(dir, { recursive: true, withFileTypes: true })
		.filter((e) => e.isFile() && /\.(svelte|ts)$/.test(e.name))
		.map((e) => join(e.parentPath, e.name));
}

test('nothing under lib/tv or the /tv route imports the phone icon set', () => {
	const offenders = TV_DIRS.flatMap(sources).filter((file) =>
		/from ['"](\$lib\/ui\/Icon\.svelte|\$lib\/ui\/icons|\.\.\/ui\/icons)['"]/.test(readFileSync(file, 'utf8'))
	);
	expect(offenders).toEqual([]);
});

test('each TV mark is the same drawing as its phone twin', () => {
	for (const [name, path] of Object.entries(TV_ICON_PATHS)) {
		expect(ICON_PATHS[name as keyof typeof ICON_PATHS], name).toBe(path);
	}
});
