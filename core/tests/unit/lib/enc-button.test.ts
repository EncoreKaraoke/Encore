// ENC-DS-112 (02 C8): the Encore button in ui/button, and the Key stepper.
import { plugin } from 'bun';
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { compile } from 'svelte/compiler';
import { render } from 'svelte/server';
import type { Component } from 'svelte';
import { ERROR_ACTION_CLASS } from '$lib/client/moment/error-action';
import { KEY } from '$lib/components/enc/said-elsewhere';
import { kitWordsContext } from '$lib/components/enc/kit-words';
import { KIT_WORDS } from '$lib/copy/kit';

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
const KeyStepper = ((await import('$lib/client/turn/KeyStepper.svelte')) as Mod).default;

const strip = (html: string) => html.replace(/<!--[\s\S]*?-->/g, '');
const html = (props: Record<string, unknown>) =>
	strip(render(Button, { props: { children: undefined, ...props } }).body);
const classOf = (markup: string) => (markup.match(/class="([^"]*)"/)?.[1] ?? '').replaceAll('&amp;', '&');

const InfoPop = ((await import('$lib/components/enc/disclosure/InfoPop.svelte')) as Mod).default;

describe('KitWords (#5852): the kit reads its own words from the shell, never a made-up one', () => {
	const offline = { children: undefined, offline: true };

	test("with the shell's words, `offline` says the connection's reason, as before", () => {
		const out = strip(render(Button, { props: offline, context: kitWordsContext(KIT_WORDS) }).body);
		expect(out).toContain(`>${KIT_WORDS.tapOffline}</span>`);
	});

	test("with no provider, a part that needs them throws; a button that needs none (the TV's) still draws", () => {
		expect(() => render(Button, { props: offline }).body).toThrow(/KitWords/);
		expect(() => render(InfoPop, { props: { label: 'Keep', text: 'Why' } }).body).toThrow(/KitWords/);
		expect(html({})).toContain('<button');
	});
});

describe('the Encore button (02 C8)', () => {
	test('one set, with no context to pick it: secondary and icon are the Encore ones', () => {
		const secondary = classOf(html({ variant: 'secondary', size: 'icon' }));
		expect(secondary).toContain('bg-surface-raised');
		expect(secondary).toContain('size-tap');
		expect(secondary).not.toContain('bg-secondary');
	});

	test("#2182: the variants are 02 C8's six; no old shadcn one (default, destructive, outline, ghost, link) is left", () => {
		const tvs = button.encButtonVariants as { variants: { variant: Record<string, string> } };
		expect(Object.keys(tvs.variants.variant).sort()).toEqual(['add', 'danger', 'ok', 'primary', 'quiet', 'secondary']);
	});

	test('no props renders the primary at action height; each variant has its own fill', () => {
		expect(classOf(html({}))).toContain('bg-accent-primary');
		expect(classOf(html({}))).toContain('min-h-action');
		const fills = {
			secondary: 'bg-surface-raised',
			quiet: 'bg-transparent',
			add: 'bg-accent-add',
			ok: 'bg-status-ok-fg'
		};
		for (const [variant, fill] of Object.entries(fills)) expect(classOf(html({ variant }))).toContain(fill);
		expect(classOf(html({ variant: 'danger' }))).toContain('var(--enc-color-status-error-fg)');
		expect(classOf(html({ size: 'tall' }))).toContain('min-h-action-lg');
		expect(classOf(html({ block: true }))).toContain('w-full');
	});

	test('C-BTN-02: a disabled button shows its reason and points aria-describedby at it', () => {
		const out = html({ disabled: true, disabledReason: 'Why not' });
		const id = out.match(/aria-describedby="([^"]+)"/)?.[1];
		expect(id).toBeTruthy();
		expect(out).toContain(`<span id="${id}"`);
		expect(out).toMatch(/<button[^>]*\sdisabled(?=[\s>=/])[^>]*>/);
		expect(out).toContain('>Why not</span>');
		expect(html({ disabledReason: 'Why not' })).not.toContain('Why not');
	});

	test('#4897: a reason the banner already says stays the description, hidden, so it is not said beside each button', () => {
		const context = new Map([[KEY, () => 'Reconnecting…']]);
		const off = (disabledReason: string) =>
			strip(render(Button, { props: { children: undefined, disabled: true, disabledReason }, context }).body);
		const out = off('Reconnecting…');
		const id = out.match(/aria-describedby="([^"]+)"/)?.[1];
		expect(out).toMatch(new RegExp(`<span id="${id}"[^>]*\\shidden[^>]*>Reconnecting…</span>`));
		expect(off('Why not')).not.toMatch(/\shidden[^>]*>Why not/);
	});

	test('a disabled LINK looks and acts as a disabled <button> does: no href, out of the tab order, inert', () => {
		// "Pick another" in the hold is a link Button.
		const link = html({ href: '/song/m1', disabled: true }).match(/<a\b[^>]*>/)?.[0] ?? '';
		expect(link).not.toContain('href=');
		expect(link).toContain('aria-disabled="true"');
		expect(link).toContain('tabindex="-1"');
		expect(classOf(link)).toContain('[&:is(a)[aria-disabled=true]]:pointer-events-none');
		// The C8 inert look keys off aria-disabled, which the <button> sets beside `disabled`, so both read alike.
		expect(classOf(link)).toContain('aria-disabled:text-text-dim');
		expect(html({ disabled: true }).match(/<button\b[^>]*>/)?.[0]).toContain('aria-disabled="true"');
		expect(html({ href: '/song/m1' })).toContain('href="/song/m1"');
	});

	test("CLAIM 13: the error page's own action classes are exactly a primary action block Button's", () => {
		// The error page loads on every route, so it writes the classes out instead of importing the Button.
		expect(ERROR_ACTION_CLASS).toBe(classOf(html({ variant: 'primary', size: 'action', block: true })));
	});

	test('loading and done swap the label in place, keeping the label for width', () => {
		const loading = html({ loading: true, loadingLabel: 'Adding…' });
		expect(loading).toContain('aria-busy="true"');
		expect(loading).toContain('class="inline-flex items-center [gap:inherit] [grid-area:1/1] invisible"');
		expect(loading).toContain('Adding…');
		const done = html({ done: true, doneLabel: 'Added' });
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
