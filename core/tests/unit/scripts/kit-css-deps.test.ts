// patches/@sveltejs%2Fkit: a chunk the page imports statically keeps its CSS in the page's head, even when the walk
// first met it behind a dynamic import() (#5312: DotLine's sheet was missing from every admin page's first paint).
// On a kit bump, re-key the patch in package.json's `patchedDependencies`, or drop it: red here means kit still needs it.
import { expect, test } from 'bun:test';
import { join } from 'node:path';

type Deps = { imports: string[]; stylesheets: string[]; stylesheet_map: Map<string, { css: Set<string> }> };
type FindDeps = (manifest: Record<string, object>, entry: string, addDynamicCss: boolean) => Deps;
// Not in the package's `exports`: the build's own file, by path. Through a variable, so tsc doesn't type the .js.
const utils = join(import.meta.dir, '../../../node_modules/@sveltejs/kit/src/exports/vite/build/utils.js');
const { find_deps } = (await import(utils)) as { find_deps: FindDeps };

// The admin layout's shape: its first import reaches the toaster lazily, which imports DotLine; DotLine is also the
// layout's own static import, later in its list.
const manifest = {
	'nodes/2.js': { file: 'nodes/2.js', imports: ['_shell.js', '_dotline.js'] },
	'_shell.js': { file: 'shell.js', dynamicImports: ['_toaster.js'] },
	'_toaster.js': { file: 'toaster.js', imports: ['_dotline.js'] },
	'_dotline.js': { file: 'dotline.js', css: ['DotLine.css'] }
};

test('#5312: a static import first met behind a dynamic one is still the page JS, and its CSS is eager', () => {
	const deps = find_deps(manifest, 'nodes/2.js', true);
	expect(deps.imports).toContain('dotline.js');
	expect([...(deps.stylesheet_map.get('nodes/2.js')?.css ?? [])]).toContain('DotLine.css');
	// The lazy chunk itself stays lazy.
	expect(deps.imports).not.toContain('toaster.js');
});

test('#5312: the other order, the static import first, gives the same page JS and eager CSS', () => {
	const first = { ...manifest, 'nodes/2.js': { file: 'nodes/2.js', imports: ['_dotline.js', '_shell.js'] } };
	const deps = find_deps(first, 'nodes/2.js', true);
	expect(deps.imports).toContain('dotline.js');
	expect([...(deps.stylesheet_map.get('nodes/2.js')?.css ?? [])]).toContain('DotLine.css');
	expect(deps.imports).not.toContain('toaster.js');
});
