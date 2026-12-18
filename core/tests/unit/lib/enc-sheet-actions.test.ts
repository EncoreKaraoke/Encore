// #5852 PR 3: SheetActions, a sheet footer's buttons from props.
import { plugin } from 'bun';
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { compile } from 'svelte/compiler';
import { render } from 'svelte/server';
import type { Component } from 'svelte';

plugin({
	name: 'svelte-server',
	setup(build) {
		build.onLoad({ filter: /\.svelte$/ }, ({ path }) => ({
			contents: compile(readFileSync(path, 'utf8'), { filename: path, generate: 'server' }).js.code,
			loader: 'js'
		}));
	}
});

type Mod = { default: Component<Record<string, unknown>> };
const SheetActions = ((await import('$lib/components/enc/sheet/SheetActions.svelte')) as Mod).default;
const Check = ((await import('$lib/components/enc/icons/Check.svelte')) as Mod).default;

const html = (props: Record<string, unknown>) => render(SheetActions, { props }).body.replace(/<!--[\s\S]*?-->/g, '');
const buttons = (markup: string) => [...markup.matchAll(/<button[^>]*>/g)].map((m) => m[0]);

describe('SheetActions', () => {
	test('the main action, then the second choice: primary and quiet, both action-size and block wide', () => {
		const [main, second, ...rest] = buttons(html({ primary: { label: 'Add' }, secondary: { label: 'Cancel' } }));
		expect(rest).toEqual([]);
		expect(main).toContain('data-enc-variant="primary"');
		expect(second).toContain('data-enc-variant="quiet"');
		for (const b of [main, second]) expect(b).toMatch(/min-h-action.*w-full/);
	});

	test('a variant, size, icon and rest props pass through; an icon is hidden from readers', () => {
		const markup = html({
			primary: { variant: 'secondary', size: 'tap', label: 'Back', icon: Check, type: 'submit', 'data-ok': '' }
		});
		const [b] = buttons(markup);
		expect(b).toContain('data-enc-variant="secondary"');
		expect(b).toContain('min-h-tap');
		expect(b).toContain('type="submit"');
		expect(b).toContain('data-ok=""');
		expect(markup).toMatch(/<svg[^>]*aria-hidden="true"/);
		expect(markup).toContain('Back');
	});

	// The type side (disabled needs a disabledReason key) is svelte-check's: tests' tsc can't read .svelte exports.
	test('C-BTN-02: an action that is off shows its reason', () => {
		const markup = html({ primary: { label: 'Send', disabled: true, disabledReason: 'Pick one first' } });
		expect(buttons(markup)[0]).toContain('disabled');
		expect(markup).toContain('Pick one first');
	});
});
