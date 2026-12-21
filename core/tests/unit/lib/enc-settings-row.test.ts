// C13 SettingsRow (#5852): its words come from the shell's KitWords, and its split parts draw as the row did. The
// row itself is drawn by the C13 probes (it opens ResponsiveSheet, whose toast doesn't load under bun's SSR here).
import { plugin } from 'bun';
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { compile } from 'svelte/compiler';
import { render } from 'svelte/server';
import type { Component } from 'svelte';
import { kitWordsContext } from '$lib/components/enc/kit-words';
import { KIT_WORDS } from '$lib/copy/kit';
import { t } from '$lib/copy';
import { SEP } from '$lib/copy/sep';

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
const Stepper = ((await import('$lib/components/enc/settings/SettingsStepper.svelte')) as Mod).default;
const Switch = ((await import('$lib/components/enc/settings/SettingsSwitch.svelte')) as Mod).default;
const draw = (part: Component<Record<string, unknown>>, props: Record<string, unknown>) =>
	render(part, { props, context: kitWordsContext(KIT_WORDS) }).body.replace(/<!--[\s\S]*?-->/g, '');
const words = KIT_WORDS.settingsRow;
const stepper = (value: number, more: object = {}) => ({
	control: { kind: 'stepper', value, min: 0, max: 40, gap: [0, 4], onchange: async () => {}, ...more },
	value,
	id: 'r',
	label: 'Phones',
	disabled: false,
	onstep: () => {}
});

describe("SettingsRow's words are the shell's (#5852)", () => {
	test('the lock line and the stepper names read as the copy did', () => {
		expect(words.locked('Ana')).toBe(`${t.host.locked.plateLead('Ana')}${SEP}${t.host.ask('Ana')}`);
		expect(words.lockAway('Ana', 3)).toBe(t.settings.lockAway('Ana', 3));
		expect([words.saving, words.saved, words.tryAgain]).toEqual([t.state.saving, t.state.saved, t.state.tryAgain]);
	});

	test('a stepper names − and + from the row label, and steps over its gap', () => {
		let to = -1;
		const out = draw(Stepper, { ...stepper(0), onstep: (n: number) => (to = n) });
		expect(out).toContain(`aria-label="${words.less('Phones')}"`);
		expect(out).toContain(`aria-label="${words.more('Phones')}"`);
		expect(out).toContain('>0</output>');
		expect(to).toBe(-1);
	});

	test("a stepper's end with a reason stays focusable and reads it; without one it is disabled", () => {
		const why = draw(Stepper, stepper(0, { minReason: 'Lowest' }));
		expect(why).toContain('aria-disabled="true" aria-describedby="r-min"');
		expect(why).toContain('<span id="r-min" class="vh');
		const minus = draw(Stepper, stepper(0)).match(/<button[^>]*>/)![0];
		expect(minus).toContain(`aria-label="${words.less('Phones')}"`);
		expect(minus).toContain('disabled');
		expect(minus).not.toContain('aria-disabled');
	});

	test('the switch draws on, off and disabled', () => {
		expect(draw(Switch, { on: true, off: false })).toMatch(/class="tgl[^"]*\bon\b/);
		const off = draw(Switch, { on: false, off: true });
		expect(off).toMatch(/class="tgl[^"]*\boff\b/);
		expect(off).not.toMatch(/class="tgl[^"]*\bon\b/);
	});
});
