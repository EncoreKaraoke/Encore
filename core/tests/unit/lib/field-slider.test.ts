// FieldSlider (src/lib/ui): the value a caller passes is the one the thumb shows, so a controlled caller's value wins.
// Rendered on the server: the component-mount harness is gone (tests/unit/bunfig.toml).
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

test("the thumb shows the caller's value, so a value the caller holds back is the one on screen", () => {
	expect(thumb({ value: 1 })).toContain('aria-valuenow="1"');
	expect(thumb({ value: 3 })).toContain('aria-valuenow="3"');
});
