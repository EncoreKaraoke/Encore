// FieldSlider (src/lib/ui): the value a caller passes reaches the slider's thumb. Rendered on the server (the
// component-mount harness is gone, tests/unit/bunfig.toml), so a refused write springing the thumb back is untested.
import { plugin } from 'bun';
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { compile, compileModule } from 'svelte/compiler';
import { render } from 'svelte/server';
import type { Component } from 'svelte';

plugin({
	name: 'svelte-server',
	setup(build) {
		build.onLoad({ filter: /\.svelte$/ }, ({ path }) => ({
			contents: compile(readFileSync(path, 'utf8'), { filename: path, generate: 'server' }).js.code,
			loader: 'js'
		}));
		// bits-ui ships its runes modules as `.svelte.js`.
		build.onLoad({ filter: /\.svelte\.js$/ }, ({ path }) => ({
			contents: compileModule(readFileSync(path, 'utf8'), { filename: path, generate: 'server' }).js.code,
			loader: 'js'
		}));
	}
});

const FieldSlider = ((await import('$lib/ui/FieldSlider.svelte')) as { default: Component<Record<string, unknown>> })
	.default;
const thumb = (props: Record<string, unknown>) =>
	render(FieldSlider, { props: { label: 'Quality', type: 'single', min: 0, max: 4, ...props } }).body.match(
		/<[^>]*role="slider"[^>]*>/
	)?.[0] ?? '';

test("the caller's value reaches the slider: the thumb's aria-valuenow is it", () => {
	expect(thumb({ value: 1 })).toContain('aria-valuenow="1"');
	expect(thumb({ value: 3 })).toContain('aria-valuenow="3"');
});
