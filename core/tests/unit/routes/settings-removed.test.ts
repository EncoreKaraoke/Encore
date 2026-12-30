// ENC-NGSET-090 (AT-SET-35, settings.md §9): what settings replaced is gone from the build. No removed page or
// component is on disk or imported, and an old link lands on its new home. The TV look sub-pages, the Sound page and
// the night phases page are still here: their controls have no home on the new pages yet (#6130).
import { expect, test } from 'bun:test';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { isRedirect } from '@sveltejs/kit';
import { repoRoot } from '$test';
import { GET } from '$routes/(client)/room/screens/[old]/+server';

const GONE_FILES = [
	'src/routes/(client)/room/screens/[screenId]/+page.svelte',
	'src/routes/(client)/room/screens/add/+page.svelte'
];
const GONE_COMPONENTS = [
	'AddScreenSheet',
	'PartyAddScreen',
	'ScreenSheet',
	'ReadyTonight',
	'NextStep',
	'FeatureCrateSheet',
	'LockedSheet',
	'PartyLocked'
];

const walk = (dir: string): string[] =>
	readdirSync(join(repoRoot, dir), { withFileTypes: true }).flatMap((e) =>
		e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]
	);

test('AT-SET-35: the removed pages are not on disk', () => {
	expect(GONE_FILES.filter((f) => existsSync(join(repoRoot, f)))).toEqual([]);
});

test('AT-SET-35: no removed component is on disk or imported anywhere in src', () => {
	const files = walk('src');
	const named = (n: string) => new RegExp(`(^|/)${n}(\\.gallery)?\\.svelte$`);
	expect(GONE_COMPONENTS.flatMap((n) => files.filter((f) => named(n).test(f)))).toEqual([]);
	const imports = (n: string) => new RegExp(`from\\s+['"][^'"]*/${n}(\\.svelte)?['"]`);
	const hits = files
		.filter((f) => /\.(ts|svelte|js)$/.test(f))
		.flatMap((f) => {
			const text = readFileSync(join(repoRoot, f), 'utf8');
			return GONE_COMPONENTS.filter((n) => imports(n).test(text)).map((n) => `${f}: ${n}`);
		});
	expect(hits).toEqual([]);
});

/** The handler throws SvelteKit's redirect; this reads it back. */
function land(path: string): { status: number; location: string } {
	const url = new URL(path, 'http://localhost');
	try {
		void GET({ url } as Parameters<typeof GET>[0]);
	} catch (e) {
		if (isRedirect(e)) return { status: e.status, location: e.location };
		throw e;
	}
	throw new Error('no redirect');
}

test("AT-SET-35: a screen's old page and Add a screen's land on Screens, the query kept", () => {
	expect(land('/room/screens/add')).toEqual({ status: 308, location: '/room/screens' });
	expect(land('/room/screens/tv-1?at=late')).toEqual({ status: 308, location: '/room/screens?at=late' });
});
