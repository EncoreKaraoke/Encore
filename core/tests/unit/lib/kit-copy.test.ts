// #5852 PR 9: the kit parts (components/enc, components/ui) take their words as props, so none reads `$lib/copy`.
// The parts below still do; the list only shrinks. Galleries are fixtures and may read copy.
import { describe, expect, test } from 'bun:test';
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

const CORE = resolve(import.meta.dir, '../../..');
const KIT = ['src/lib/components/enc', 'src/lib/components/ui'];

const STILL_READ_COPY = [
	'src/lib/components/enc/DotLine.svelte',
	'src/lib/components/enc/disclosure/InfoPop.svelte',
	'src/lib/components/enc/disclosure/reason.ts',
	'src/lib/components/enc/disclosure/tap-offline.ts',
	'src/lib/components/enc/loading/SkeletonRows.svelte',
	'src/lib/components/enc/loading/SkeletonTiles.svelte',
	'src/lib/components/enc/loading/SlowLine.svelte',
	'src/lib/components/enc/settings/SettingsRow.svelte',
	'src/lib/components/enc/sheet/Confirm.svelte',
	'src/lib/components/enc/sheet/ResponsiveSheet.svelte',
	'src/lib/components/enc/singer/SingerChip.svelte',
	'src/lib/components/enc/song-card/AddButton.svelte',
	'src/lib/components/enc/toast/EncToast.svelte',
	'src/lib/components/enc/toast/EncToaster.svelte',
	'src/lib/components/ui/button/button.svelte',
	'src/lib/components/ui/dialog/dialog-content.svelte',
	'src/lib/components/ui/dialog/dialog-footer.svelte'
];

/** A static `from '$lib/copy…'` (type-only included) or a dynamic `import('$lib/copy…')`, either quote. */
const READS_COPY = /(?:from\s*|import\(\s*)(['"])\$lib\/copy(?:\/[^'"]*)?\1/;

function kitFiles(): string[] {
	return KIT.flatMap((dir) =>
		readdirSync(join(CORE, dir), { recursive: true, encoding: 'utf8' }).map((f) => `${dir}/${f}`)
	).filter((f) => /\.(svelte|ts)$/.test(f) && !f.includes('.gallery.'));
}

test('the pattern sees static, type-only and dynamic imports of copy, and nothing else', () => {
	const hits = [
		"import { t } from '$lib/copy';",
		'import type { X } from "$lib/copy/kit";',
		"const c = await import('$lib/copy');",
		"void import( '$lib/copy/en' );"
	];
	const misses = ["import { t } from '$lib/copyright';", "import x from '$lib/party/copy';", "'$lib/copy'"];
	expect(hits.filter((s) => !READS_COPY.test(s))).toEqual([]);
	expect(misses.filter((s) => READS_COPY.test(s))).toEqual([]);
});

describe('kit parts take their words as props (#5852)', () => {
	const reading = kitFiles()
		.filter((f) => READS_COPY.test(readFileSync(join(CORE, f), 'utf8')))
		.sort();

	test('no kit part newly reads $lib/copy', () => {
		expect(reading.filter((f) => !STILL_READ_COPY.includes(f))).toEqual([]);
	});

	test('the list only names parts that still read it, so it shrinks as they move', () => {
		expect(STILL_READ_COPY.filter((f) => !reading.includes(f))).toEqual([]);
	});
});
