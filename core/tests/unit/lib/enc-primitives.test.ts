import { describe, expect, test } from 'bun:test';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

// ENC-DS-008 (02 §7): the three primitives the old UI does not use carry the five global deviations in place, and
// nothing the old UI renders reaches them. The TV half of the rule is tv-bundle.test.ts and surface-lint.test.ts.
const core = resolve(import.meta.dir, '../../..');
const ui = join(core, 'src/lib/components/ui');
// toggle/ is toggle-group's registry dependency: its variants are the group's look, so it is patched with it.
const PATCHED = ['dialog', 'toggle-group', 'input-otp', 'toggle'];

const walk = (dir: string): string[] =>
	readdirSync(dir).flatMap((n) => {
		const p = join(dir, n);
		return statSync(p).isDirectory() ? walk(p) : [p];
	});
const patchedFiles = PATCHED.flatMap((d) => walk(join(ui, d)));
// Comments name the rules they follow ("an opacity transition"), so the scans read code only.
const code = (text: string) => text.replace(/<!--[\s\S]*?-->|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '');

const BANNED: [string, RegExp][] = [
	['tw-animate classes', /\b(animate-(in|out)|fade-(in|out)|zoom-(in|out)|slide-(in|out)|animate-caret)/],
	['backdrop blur', /backdrop-blur/],
	['shadows', /\bshadow-/],
	['ring offsets', /ring-offset/],
	["shadcn's focus ring", /focus-visible:ring|\bring-\d|\bring-\[|:ring-/],
	// Deviation 1 allows opacity/translate transitions; their duration comes from motion.ms(), never a literal.
	['transition utilities beyond opacity and translate', /\btransition-(?!opacity\b|\[opacity,translate\]|duration:)/],
	['a bare transition class', /(?<![\w-])transition(?![\w-])/],
	['a transition duration not from motion.ms()', /transition-duration:(?!\s*\$\{motion\.ms\()/],
	['Tailwind durations', /\bduration-(\d|\[)/],
	['forced-mounted overlays', /forceMount/],
	['raw Tailwind font sizes', /\btext-(xs|sm|base|lg|xl)\b/],
	['dark-scheme variants', /\bdark:/]
];
const banned = (name: string) => BANNED.find(([n]) => n === name)![1];

describe('the patched primitives carry the 02 §7 deviations', () => {
	test.each(BANNED)('no %s', (_, re) => {
		const hits = patchedFiles.filter((f) => re.test(code(readFileSync(f, 'utf8')))).map((f) => relative(core, f));
		expect(hits).toEqual([]);
	});

	test('the motion bans catch a hard-coded duration, a bare transition and an arbitrary duration', () => {
		const duration = banned('a transition duration not from motion.ms()');
		expect(duration.test('style="transition-duration: 320ms"')).toBe(true);
		expect(duration.test("style={`transition-duration: ${motion.ms('ui')}ms`}")).toBe(false);
		expect(banned('a bare transition class').test("class={cn('fixed transition inset-0')}")).toBe(true);
		expect(banned('a bare transition class').test("'transition-opacity ease-enc-out'")).toBe(false);
		expect(banned('Tailwind durations').test("'duration-[320ms]'")).toBe(true);
		expect(banned('Tailwind durations').test("'duration-300'")).toBe(true);
	});

	test('every edited .svelte file records its edits in a top comment', () => {
		const bare = patchedFiles
			.filter((f) => f.endsWith('.svelte') && /class=/.test(readFileSync(f, 'utf8')))
			.filter((f) => !readFileSync(f, 'utf8').startsWith('<!-- shadcn-svelte@1.6.1, '))
			.map((f) => relative(core, f));
		expect(bare).toEqual([]);
	});
});

describe('the old UI is unchanged', () => {
	test('vaul-svelte and drawer/ stay out', () => {
		const pkg = JSON.parse(readFileSync(join(core, 'package.json'), 'utf8'));
		expect({ ...pkg.dependencies, ...pkg.devDependencies }).not.toHaveProperty('vaul-svelte');
		expect(existsSync(join(ui, 'drawer'))).toBe(false);
	});

	test('no file outside the new design system imports a patched primitive', () => {
		// The new design system: the primitives themselves, Encore components (enc/ and the new client tree, 01 §3),
		// and the dev stories that show them.
		const NEW = new RegExp(
			`^src/(lib/components/(ui/(${PATCHED.join('|')})/|enc/)|lib/client/|lib/gallery/PrimitivesStory\\.svelte$|routes/components/enc/)`
		);
		const IMPORT = new RegExp(`components/ui/(${PATCHED.join('|')})['/]`);
		const hits = walk(join(core, 'src'))
			.map((f) => relative(core, f))
			.filter((f) => /\.(svelte|ts)$/.test(f) && !NEW.test(f))
			.filter((f) => IMPORT.test(readFileSync(join(core, f), 'utf8')));
		expect(hits).toEqual([]);
	});
});
