// ENC-DS-112 (02 C8, DL-BLD-03): the Encore button set beside the old one in ui/button, and the Key stepper.
import { plugin } from 'bun';
import { describe, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { compile } from 'svelte/compiler';
import { render } from 'svelte/server';
import type { Component } from 'svelte';
import { ENC_UI } from '$lib/design/ui';

plugin({
	name: 'svelte-server',
	setup(build) {
		build.onLoad({ filter: /\.svelte$/ }, ({ path }) => ({
			contents: compile(readFileSync(path, 'utf8'), { filename: path, generate: 'server' }).js.code,
			loader: 'js'
		}));
	}
});

type Mod = { default: Component<Record<string, unknown>> } & Record<string, unknown>;
const button = (await import('$lib/components/ui/button/button.svelte')) as Mod;
const Button = button.default;
const buttonVariants = button.buttonVariants as ((p?: object) => string) & { variants: Record<string, object> };
const KeyStepper = ((await import('$lib/client/turn/KeyStepper.svelte')) as Mod).default;

const sha = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex');
const strip = (html: string) => html.replace(/<!--[\s\S]*?-->/g, '');
const enc = new Map([[ENC_UI, true]]);
const html = (props: Record<string, unknown>, context?: Map<unknown, unknown>) =>
	strip(render(Button, { props: { children: undefined, ...props }, context }).body);
const classOf = (markup: string) => markup.match(/class="([^"]*)"/)?.[1] ?? '';

describe('the old set stays byte-identical (DL-BLD-03)', () => {
	test('buttonVariants: the same variants and sizes, and the same classes for every pair, as on main', () => {
		const { variant, size } = buttonVariants.variants as Record<string, object>;
		expect(Object.keys(variant!).join(',')).toBe(
			'iconPrimary,identity,keycap,eyebrow,default,outline,secondary,ghost,destructive,link'
		);
		expect(Object.keys(size!).join(',')).toBe('block,tap,blockLg,default,xs,sm,lg,icon,icon-xs,icon-sm,icon-lg');
		const out: Record<string, string> = { base: buttonVariants() };
		for (const v of Object.keys(variant!))
			for (const s of Object.keys(size!)) out[`${v}/${s}`] = buttonVariants({ variant: v, size: s });
		// Captured on main (b60f2d34) before this change.
		expect(sha(out)).toBe('6c44e8ce6b20a33d2075e36186c7423c8ebcbbdc4130ff4de4126c5552544c28');
	});

	test('an old screen (no Encore context) renders the same markup as on main', () => {
		const cases = [
			{},
			{ variant: 'outline', size: 'tap' },
			{ href: '/x', disabled: true },
			{ disabled: true, variant: 'secondary', size: 'icon' }
		];
		const bodies = cases.map((props) => strip(render(Button, { props: props as never }).body));
		expect(sha(bodies)).toBe('ea964d91e2ba7090c42bd2b47fde1db1044a3ecea3daadf335b8a07b939f3dfb');
	});
});

describe('the Encore set under a new screen root (02 C8)', () => {
	test('the context picks the set: secondary and icon look new there and old elsewhere', () => {
		const oldSecondary = classOf(html({ variant: 'secondary', size: 'icon' }));
		const newSecondary = classOf(html({ variant: 'secondary', size: 'icon' }, enc));
		expect(oldSecondary).toContain('bg-secondary');
		expect(oldSecondary).toContain('size-tap grid place-items-center');
		expect(newSecondary).toContain('bg-surface-raised');
		expect(newSecondary).toContain('size-enc-tap');
		expect(newSecondary).not.toContain('bg-secondary');
	});

	test('no props renders the primary at action height; each variant has its own fill', () => {
		expect(classOf(html({}, enc))).toContain('bg-accent-primary');
		expect(classOf(html({}, enc))).toContain('min-h-action');
		const fills = {
			secondary: 'bg-surface-raised',
			quiet: 'bg-transparent',
			add: 'bg-accent-add',
			ok: 'bg-status-ok-fg'
		};
		for (const [variant, fill] of Object.entries(fills)) expect(classOf(html({ variant }, enc))).toContain(fill);
		expect(classOf(html({ variant: 'danger' }, enc))).toContain('var(--enc-color-status-error-fg)');
		expect(classOf(html({ size: 'tall' }, enc))).toContain('min-h-action-lg');
		expect(classOf(html({ block: true }, enc))).toContain('w-full');
	});

	test('C-BTN-02: a disabled button shows its reason and points aria-describedby at it', () => {
		const out = html({ disabled: true, disabledReason: 'Why not' }, enc);
		const id = out.match(/aria-describedby="([^"]+)"/)?.[1];
		expect(id).toBeTruthy();
		expect(out).toContain(`<span id="${id}"`);
		expect(out).toMatch(/<button[^>]*\sdisabled(?=[\s>=/])[^>]*>/);
		expect(out).toContain('>Why not</span>');
		expect(html({ disabledReason: 'Why not' }, enc)).not.toContain('Why not');
	});

	test('loading and done swap the label in place, keeping the label for width', () => {
		const loading = html({ loading: true, loadingLabel: 'Adding…' }, enc);
		expect(loading).toContain('aria-busy="true"');
		expect(loading).toContain('class="inline-flex items-center [gap:inherit] [grid-area:1/1] invisible"');
		expect(loading).toContain('Adding…');
		const done = html({ done: true, doneLabel: 'Added' }, enc);
		expect(done).toContain('Added');
		expect(done).toContain('<svg');
	});
});

describe('KeyStepper (02 C8)', () => {
	const stepper = (value: number, extra: Record<string, unknown> = {}) =>
		strip(render(KeyStepper, { props: { value, min: -4, max: 4, onchange: () => {}, ...extra } }).body);
	const buttons = (out: string) => [...out.matchAll(/<button\b[^>]*>/g)].map((m) => m[0]);
	// The attribute, not the `disabled:` utility prefix inside class.
	const isOff = (b: string) => /\sdisabled(?=[\s>=/])/.test(b);

	test('a Key group with − and +, the value in a polite live region, and its name', () => {
		const out = stepper(2);
		expect(out).toContain('role="group" aria-label="Key"');
		expect(out).toContain('aria-live="polite"');
		expect(out).toContain('+2');
		expect(out).toContain('higher');
		expect(buttons(out).map((b) => b.match(/aria-label="([^"]+)"/)?.[1])).toEqual(['Key down', 'Key up']);
		expect(buttons(out).some(isOff)).toBe(false);
	});

	test('− disables at the lower limit and + at the upper, rather than ignoring the tap', () => {
		expect(buttons(stepper(-4)).map(isOff)).toEqual([true, false]);
		expect(buttons(stepper(4)).map(isOff)).toEqual([false, true]);
		expect(stepper(0)).toContain('original');
		expect(stepper(-3)).toContain('−3');
	});

	test('the key name does not assume a ±4 range: 0 is "original", and a wider range clamps to the ends', () => {
		const wide = (value: number) =>
			strip(render(KeyStepper, { props: { value, min: -6, max: 6, onchange: () => {} } }).body);
		const nameOf = (out: string) => out.match(/<\/b>\s*([^<]+)<\/p>/)?.[1]?.trim();
		expect([-6, -4, -1, 0, 1, 4, 6].map((v) => nameOf(wide(v)))).toEqual([
			'much lower',
			'much lower',
			'a bit lower',
			'original',
			'a bit higher',
			'much higher',
			'much higher'
		]);
	});

	test('C-BTN-02: disabled carries its reason, linked from the group', () => {
		const out = stepper(0, { disabled: true, disabledReason: 'Why not' });
		const id = out.match(/role="group"[^>]*aria-describedby="([^"]+)"/)?.[1];
		expect(id).toBeTruthy();
		expect(out).toContain(`<span id="${id}"`);
		expect(buttons(out).every(isOff)).toBe(true);
	});
});
