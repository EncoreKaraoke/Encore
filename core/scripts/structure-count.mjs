#!/usr/bin/env bun
// `bun run structure:count` (#5852): how far the code is from one part per pattern and one direction per import, as
// JSON. Information only: no count fails it. CI prints it in core-lint, so each parts PR shows its count going down.
//
//   copies   the components drawing a pattern the proposal folds into one part, found by file name
//   layers   per layer, the files the warn-mode layer lint (config/eslint-surfaces.mjs) flags, and the imports; these
//            are counted here rather than printed one per import by `bun run lint`
import { readFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { ESLint } from 'eslint';
import svelteParser from 'svelte-eslint-parser';
import tseslint from 'typescript-eslint';
import { layerRules } from '../config/eslint-surfaces.mjs';

const CORE = resolve(import.meta.dir, '..');

// shortcut: a copy is found by its file name; a part named otherwise is missed until it is renamed or listed here.
export const COPIES = {
	rows: /Row\.svelte$/,
	chips: /Chip\.svelte$/,
	songCards: /(NowCard|SongCard)\.svelte$/,
	sheetFooters: /Sheet\.svelte$/,
	// Every component, narrowed by `ownAvatar`: an avatar is drawn inline, so no file name finds it.
	avatars: /\.svelte$/
};

/** A sheet that writes its own footer buttons rather than using SheetActions (#5861). */
export const handFooter = (text) => text.includes('{#snippet footer') && !text.includes('<SheetActions');

/** A chip that draws its own plate rather than the Chip part (#5852 PR 6) or the kit's Tag. */
export const ownChip = (file, text) =>
	!file.endsWith('/chip/Chip.svelte') && !/\/(chip\/Chip|tag\/Tag)\.svelte['"]/.test(text);

/** A component that draws a person's initial disc itself rather than with the Avatar part. */
export const ownAvatar = (file, text) => !file.endsWith('/avatar/Avatar.svelte') && text.includes('personInitial(');

/** `files`: repo-relative .svelte paths under src/lib, gallery excluded; `read` gives a file's text. */
export function countCopies(files, read) {
	const own = {
		sheetFooters: (f) => handFooter(read(f)),
		chips: (f) => ownChip(f, read(f)),
		avatars: (f) => ownAvatar(f, read(f))
	};
	const out = {};
	for (const [key, re] of Object.entries(COPIES)) {
		const hits = files.filter((f) => re.test(f));
		out[key] = own[key] ? hits.filter(own[key]).length : hits.length;
	}
	return out;
}

/** The layer a flagged file belongs to. Server code (realtime's facade, the repositories) is its own row, so its
 *  `still` files never read as screens. */
export const layerOf = (file) =>
	file.startsWith('src/lib/components/')
		? 'parts'
		: file.startsWith('src/lib/contract/')
			? 'contract'
			: file.startsWith('src/lib/server/') || (file.startsWith('src/routes/') && file.endsWith('.ts'))
				? 'server'
				: 'screens';

/** ESLint results, reduced to files and imports flagged per layer. */
export function countLayers(results) {
	const out = {
		parts: { files: 0, imports: 0 },
		screens: { files: 0, imports: 0 },
		contract: { files: 0, imports: 0 },
		server: { files: 0, imports: 0 }
	};
	for (const r of results) {
		const n = r.messages.filter((m) => m.ruleId === 'encore-layers/imports').length;
		if (n === 0) continue;
		const layer = out[layerOf(relative(CORE, r.filePath))];
		layer.files += 1;
		layer.imports += n;
	}
	return out;
}

async function main() {
	const svelte = [...new Bun.Glob('src/lib/**/*.svelte').scanSync({ cwd: CORE })].filter(
		(f) => !f.includes('/gallery/')
	);
	const copies = countCopies(svelte, (f) => readFileSync(resolve(CORE, f), 'utf8'));
	const eslint = new ESLint({
		cwd: CORE,
		// A layer glob that matches no file yet counts 0; it must not fail core-lint.
		errorOnUnmatchedPattern: false,
		overrideConfigFile: true,
		overrideConfig: [
			{ files: ['**/*.ts'], languageOptions: { parser: tseslint.parser } },
			{ files: ['**/*.svelte'], languageOptions: { parser: svelteParser, parserOptions: { parser: tseslint.parser } } },
			...layerRules
		]
	});
	const results = await eslint.lintFiles(layerRules.flatMap((b) => b.files));
	const layers = countLayers(results);
	const layerWarnings = Object.values(layers).reduce((n, l) => n + l.imports, 0);
	console.log(JSON.stringify({ copies, layerWarnings, layers }, null, 2));
}

if (import.meta.main) await main();
