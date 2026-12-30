// ENC-DS-005 (DS-20, DL-BLD-40): the icons under src/lib/components/enc/icons against the style guide's sprite.
import { plugin } from 'bun';
import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ESLint, Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import svelteParser from 'svelte-eslint-parser';
import { compile } from 'svelte/compiler';
import { render } from 'svelte/server';
import type { Component } from 'svelte';
import { at } from '$test';
import { iconRules } from '../../../config/eslint-icons.mjs';

const DIR = at('src/lib/components/enc/icons');
// DL-BLD-46: the set is the union of every signed-off sprite by id, the first definition winning in this order.
const SPRITES = ['style-guide', 'app/client', 'app/admin', 'app/tv'].map((p) =>
	readFileSync(at(`tests/parity/design/prototypes/${p}/index.html`), 'utf8')
);

const svelteLoader = (generate: 'server' | 'client') => ({
	name: `svelte-${generate}`,
	setup(build: Bun.PluginBuilder) {
		// A `?query` loads a copy of its own; the file is the path before it.
		build.onLoad({ filter: /\.svelte(\?.*)?$/ }, ({ path: at }) => {
			const path = at.replace(/\?.*$/, '');
			return { contents: compile(readFileSync(path, 'utf8'), { filename: path, generate }).js.code, loader: 'js' };
		});
	}
});
plugin(svelteLoader('server'));

type El = [tag: string, attrs: Record<string, string>];
/** Opening tags in order, with their attributes; closing tags and Svelte's hydration comments drop out. */
function elements(markup: string): El[] {
	return [...markup.replace(/<!--[\s\S]*?-->/g, '').matchAll(/<([a-z]+)\b([^>]*?)\/?>/g)].map(([, tag, attrs]) => [
		tag!,
		Object.fromEntries([...attrs!.matchAll(/([\w:-]+)="([^"]*)"/g)].map(([, k, v]) => [k!, v!]))
	]);
}

const symbols = SPRITES.flatMap((s) => [...s.matchAll(/<symbol id="i-([a-z]+)"([^>]*)>([\s\S]*?)<\/symbol>/g)]);
const first = symbols.filter((m, i) => symbols.findIndex((n) => n[1] === m[1]) === i);
const sprite = first.map(([, id, attrs, body]) => ({
	id: id!,
	attrs: elements(`<symbol${attrs}>`)[0]![1],
	body: elements(body!)
}));
const NAMES: Record<string, string> = { keyup: 'KeyUp', keydown: 'KeyDown' };
const fileOf = (id: string) => `${NAMES[id] ?? id[0]!.toUpperCase() + id.slice(1)}.svelte`;
// A copy of its own (`?icon`): an earlier test file in the run may have loaded the plain path before any Svelte
// loader was registered (swap-not-ready.test.ts reaches Restart.svelte), and Bun caches that as a path string.
const load = async (file: string) => (await import(`${resolve(DIR, file)}?icon`)).default as Component;

describe('DS-20 icon set', () => {
	test('one component per sprite symbol, no more and no fewer (DL-BLD-46: 46)', () => {
		// The next-gen tab bar's house (ENC-NGSH-001, the next-gen prototype's Room tab) and Now's ⏮ Restart (the
		// next-gen spot-now) are not in the pinned sprite.
		const NEXTGEN = ['Home.svelte', 'Previous.svelte'];
		const files = readdirSync(DIR).filter((f) => f !== 'Tube.svelte' && !NEXTGEN.includes(f));
		expect(sprite.length).toBe(46);
		expect(files.sort()).toEqual(sprite.map((s) => fileOf(s.id)).sort());
	});

	test.each(sprite.map((s) => [s.id, s] as const))(
		'%s renders at 24 px in currentColor with the sprite path data',
		async (_, s) => {
			const [[tag, svg], ...body] = elements(render(await load(fileOf(s.id))).body);
			expect(tag).toBe('svg');
			expect(svg).toMatchObject({ width: '24', height: '24', viewBox: '0 0 24 24', 'aria-hidden': 'true' });
			const { id: _id, ...paint } = s.attrs;
			expect(svg).toMatchObject(paint);
			for (const [, a] of [[tag, svg] as El, ...body])
				for (const k of ['fill', 'stroke']) if (a[k]) expect(['none', 'currentColor']).toContain(a[k]);
			expect(body).toEqual(s.body);
		}
	);

	test('an aria-label makes the icon an image instead of hiding it; other attributes pass through', async () => {
		const Mic = await load('Mic.svelte');
		const [[, svg]] = elements(render(Mic, { props: { 'aria-label': 'Sing', class: 'x' } }).body);
		expect(svg).toMatchObject({ role: 'img', 'aria-label': 'Sing', class: 'x' });
		expect(svg).not.toHaveProperty('aria-hidden');
	});
});

describe('DS-20 tree-shaking (ATV §3.8)', () => {
	test('a bundle importing one icon carries only that icon', async () => {
		const out = await Bun.build({
			entrypoints: [resolve(DIR, 'Mic.svelte')],
			plugins: [svelteLoader('client')],
			external: ['svelte', 'svelte/*']
		});
		expect(out.success).toBe(true);
		const js = await out.outputs[0]!.text();
		const paths = (keep: (id: string) => boolean) =>
			sprite.filter((s) => keep(s.id)).flatMap((s) => s.body.flatMap(([, a]) => (a.d ? [a.d] : [])));
		for (const d of paths((id) => id === 'mic')) expect(js).toContain(d);
		for (const d of paths((id) => id !== 'mic')) expect(js).not.toContain(d);
		expect(readdirSync(DIR).some((f) => /^index\./.test(f))).toBe(false);
	});
});

describe('DS-20 no @lucide/svelte barrel', () => {
	const linter = new Linter({ cwd: at() });
	const config: Linter.Config[] = [
		{ files: ['**/*.ts'], languageOptions: { parser: tseslint.parser } },
		{ files: ['**/*.svelte'], languageOptions: { parser: svelteParser, parserOptions: { parser: tseslint.parser } } },
		...iconRules
	];
	const ids = (file: string, code: string) =>
		linter.verify(code, config, { filename: at(file) }).map((m) => `${m.ruleId}:${m.severity}`);

	test.each([
		"import { Mic } from '@lucide/svelte';",
		"import * as L from '@lucide/svelte';",
		"export { Mic } from '@lucide/svelte';",
		"export * from '@lucide/svelte';",
		"const L = import('@lucide/svelte');"
	])('%s fails lint anywhere in the app', (code) => {
		expect(ids('src/lib/components/enc/x.ts', code)).toEqual(['no-restricted-syntax:2']);
		expect(ids('src/routes/x.svelte', `<script lang="ts">${code}</script>`)).toEqual(['no-restricted-syntax:2']);
	});

	test('a deep import of one icon passes', () => {
		expect(ids('src/lib/x.ts', "import Mic from '@lucide/svelte/icons/mic';\nexport { Mic };")).toEqual([]);
	});

	test('the repo config keeps the barrel ban and the /tv surface list side by side', async () => {
		const cfg = await new ESLint({ cwd: at() }).calculateConfigForFile(at('src/lib/tv/x.ts'));
		expect(cfg.rules['no-restricted-syntax'][0]).toBe(2);
		expect(cfg.rules['no-restricted-imports'][0]).toBe(2);
		expect(JSON.stringify(cfg.rules['no-restricted-imports'])).toContain('AR-06');
	});
});
