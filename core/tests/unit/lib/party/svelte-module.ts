// Lets a bun test load a `.svelte.ts` runes module: Bun strips the TypeScript, Svelte compiles the runes for the
// client, and `svelte` / `svelte/reactivity` point at their client builds so the module is really reactive.
// Import this file first, then `await import()` the module.
import { plugin } from 'bun';
import { readFileSync } from 'node:fs';
import { compileModule } from 'svelte/compiler';
import { at } from '$test';

const CLIENT: Record<string, string> = {
	svelte: at('node_modules/svelte/src/index-client.js'),
	'svelte/reactivity': at('node_modules/svelte/src/reactivity/index-client.js')
};
const ts = new Bun.Transpiler({ loader: 'ts' });

plugin({
	name: 'svelte-module',
	setup(build) {
		// A `?query` loads a module of its own (a test's fresh copy); the file is the path before it.
		build.onLoad({ filter: /\.svelte\.ts(\?.*)?$/ }, ({ path: at }) => {
			const path = at.replace(/\?.*$/, '');
			const js = ts.transformSync(readFileSync(path, 'utf8'));
			let { code } = compileModule(js, { filename: path, generate: 'client' }).js;
			code = code.replace(
				/(from\s*)(['"])(svelte|svelte\/reactivity)\2/g,
				(_, f, q, name) => `${f}${q}${CLIENT[name]}${q}`
			);
			return { contents: code, loader: 'js' };
		});
	}
});
