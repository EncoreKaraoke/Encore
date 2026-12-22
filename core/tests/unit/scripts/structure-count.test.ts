// #5852: `bun run structure:count`, the copies and layer counts CI prints in core-lint.
import { describe, expect, test } from 'bun:test';
import { resolve } from 'node:path';
// @ts-expect-error -- a plain .mjs script with no declarations
import { countCopies, countLayers, handFooter, layerOf } from '../../../scripts/structure-count.mjs';

const core = resolve(import.meta.dir, '../../..');

describe('structure:count', () => {
	test('copies are counted by file name, and only hand-written sheet footers count', () => {
		const text: Record<string, string> = {
			'src/lib/client/a/ASheet.svelte': '{#snippet footer()}<Button />{/snippet}',
			'src/lib/client/b/BSheet.svelte': '{#snippet footer()}<SheetActions primary={p} />{/snippet}',
			'src/lib/client/c/CSheet.svelte': '<p></p>'
		};
		const files = [
			...Object.keys(text),
			'src/lib/client/LineRow.svelte',
			'src/lib/components/SettingsRow.svelte',
			'src/lib/tv/TvChip.svelte',
			'src/lib/client/drawer/NowCard.svelte',
			'src/lib/client/drawer/PartyNowCard.svelte',
			'src/lib/components/SongCard.svelte',
			'src/lib/client/RowSheet.svelte'
		];
		text['src/lib/client/RowSheet.svelte'] = '';
		expect(countCopies(files, (f: string) => text[f] ?? '')).toEqual({
			rows: 2,
			chips: 1,
			songCards: 3,
			sheetFooters: 1,
			avatars: 0
		});
		expect(handFooter('{#snippet footer()}<Button />{/snippet}')).toBe(true);
	});

	test('a chip on the Chip part or the Tag is a use, not a copy; the part itself is not counted', () => {
		const text: Record<string, string> = {
			'src/lib/tv/TvChip.svelte': "import Chip from '$lib/components/enc/chip/Chip.svelte';",
			'src/lib/admin/StatusChip.svelte': "import Tag from '$lib/components/enc/tag/Tag.svelte';",
			'src/lib/components/enc/chip/Chip.svelte': '<span class="chip"></span>',
			'src/lib/tv/OwnChip.svelte': '<span class="chip"></span>'
		};
		expect(countCopies(Object.keys(text), (f: string) => text[f]).chips).toBe(1);
	});

	test('an initial drawn outside the Avatar part is a copy, in any component', () => {
		const text: Record<string, string> = {
			'src/lib/components/enc/avatar/Avatar.svelte': '{personInitial(person)}',
			'src/lib/tv/Own.svelte': '<span>{personInitial(p)}</span>',
			'src/lib/tv/Uses.svelte': '<Avatar person={p} />'
		};
		expect(countCopies(Object.keys(text), (f: string) => text[f]).avatars).toBe(1);
	});

	test('layers count flagged files and imports, and ignore other rules', () => {
		const at = (f: string) => resolve(core, f);
		const layer = { ruleId: 'encore-layers/imports' };
		const results = [
			{ filePath: at('src/lib/components/X.svelte'), messages: [layer, layer] },
			{ filePath: at('src/lib/client/Y.svelte'), messages: [layer] },
			{ filePath: at('src/lib/tv/Z.svelte'), messages: [{ ruleId: 'no-restricted-imports' }] },
			{ filePath: at('src/lib/server/compose.ts'), messages: [layer, layer, layer] }
		];
		expect(countLayers(results)).toEqual({
			parts: { files: 1, imports: 2 },
			screens: { files: 1, imports: 1 },
			contract: { files: 0, imports: 0 },
			server: { files: 1, imports: 3 }
		});
		expect(layerOf('src/lib/contract/x.ts')).toBe('contract');
		expect(layerOf('src/routes/tv/+page.svelte')).toBe('screens');
		expect(layerOf('src/routes/api/songs/+server.ts')).toBe('server');
	});
});
