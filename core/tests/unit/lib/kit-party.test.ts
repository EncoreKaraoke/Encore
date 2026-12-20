// #5852: a shared part (the parts layer, src/lib/components) never imports $lib/party at runtime; what it needs of the
// room comes as props or from the room-status context. Type imports are fine. The files below still do; the list
// only shrinks.
import { describe, expect, test } from 'bun:test';
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

const CORE = resolve(import.meta.dir, '../../..');
const PARTS = 'src/lib/components';

// The song card is being redesigned; these two move with it.
const STILL_IMPORT_PARTY = [
	'src/lib/components/enc/song-card/AddButton.svelte',
	'src/lib/components/enc/song-card/SongCard.gallery.svelte'
];

/** A static `import … from '$lib/party…'` that isn't `import type`, or a dynamic `import('$lib/party…')`. */
const IMPORTS_PARTY = /(?:\bimport\s+(?!type\b)[^;]*?\bfrom\s*|\bimport\(\s*)(['"])\$lib\/party(?:\/[^'"]*)?\1/;

function partFiles(): string[] {
	return readdirSync(join(CORE, PARTS), { recursive: true, encoding: 'utf8' })
		.map((f) => `${PARTS}/${f}`)
		.filter((f) => /\.(svelte|ts)$/.test(f));
}

test('the pattern sees runtime imports of the party, static or dynamic, and not type-only ones', () => {
	const hits = [
		"import { party } from '$lib/party/store.svelte';",
		'import {\n\tparty,\n\tsend\n} from "$lib/party/store.svelte";',
		"import { type X, party } from '$lib/party';",
		"const p = await import('$lib/party/store.svelte');"
	];
	const misses = [
		"import type { LockView } from '$lib/party/types';",
		"import type {\n\tConnection\n} from '$lib/party/store.svelte';",
		"import { t } from '$lib/partyline';",
		"'$lib/party'"
	];
	expect(hits.filter((s) => !IMPORTS_PARTY.test(s))).toEqual([]);
	expect(misses.filter((s) => IMPORTS_PARTY.test(s))).toEqual([]);
});

describe('shared parts read the room from props or context (#5852)', () => {
	const importing = partFiles()
		.filter((f) => IMPORTS_PARTY.test(readFileSync(join(CORE, f), 'utf8')))
		.sort();

	test('no shared part newly imports $lib/party at runtime', () => {
		expect(importing.filter((f) => !STILL_IMPORT_PARTY.includes(f))).toEqual([]);
	});

	test('the list only names parts that still import it, so it shrinks as they move', () => {
		expect(STILL_IMPORT_PARTY.filter((f) => !importing.includes(f))).toEqual([]);
	});
});
