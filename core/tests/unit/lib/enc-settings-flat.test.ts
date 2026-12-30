// ENC-NGSET-002 (#6116): the flat rows' parts as drawn on first paint. Their moves (open, Esc, save, the count) are
// driven by the enc-ngset-002 probe; here the server render checks what each part starts as.
import { plugin } from 'bun';
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { compile } from 'svelte/compiler';
import { render } from 'svelte/server';
import type { Component } from 'svelte';
import { kitWordsContext } from '$lib/components/enc/kit-words';
import { KIT_WORDS } from '$lib/copy/kit';
import { t } from '$lib/copy';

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
const load = async (name: string) => ((await import(`$lib/components/enc/settings/${name}.svelte`)) as Mod).default;
const Stepper = await load('SettingsStepper');
const Confirm = await load('SettingsConfirmRow');
const Field = await load('SettingsFieldRow');
const Pending = await load('SettingsPendingRow');
const draw = (part: Component<Record<string, unknown>>, props: Record<string, unknown>) =>
	render(part, { props, context: kitWordsContext(KIT_WORDS) }).body.replace(/<!--[\s\S]*?-->/g, '');
// The in-row words, and those the rows reuse from other keys.
const w = {
	...t.confirm.inRow,
	end: {
		row: t.host.control.night.label,
		ask: t.confirm.endNight.title,
		keep: t.turn.singing.keepGoing,
		act: t.confirm.inRow.endAct
	},
	noLimit: t.room.turns.limit.none,
	songsInQueue: t.room.turns.limit.label,
	name: t.playlist.name.label,
	save: t.you.name.save,
	addScreen: t.room.addScreen.title,
	add: t.song.addLabel,
	cancel: t.state.cancel,
	undo: t.toast.undo
};
const buttons = (html: string) => html.match(/<button[^>]*>/g) ?? [];

const songs = (value: number) => ({
	control: {
		kind: 'stepper',
		value,
		min: 1,
		max: 20,
		unlimited: { value: 0, label: w.noLimit },
		onchange: async () => {}
	},
	value,
	id: 'q',
	label: w.songsInQueue,
	disabled: false,
	onstep: () => {}
});

describe('ENC-NGSET-002 stepper past its ceiling (#6116)', () => {
	test('at the ceiling, + stays live (it goes on to No limit)', () => {
		const [minus, plus] = buttons(draw(Stepper, songs(20)));
		expect(minus).not.toContain('disabled');
		expect(plus).not.toContain('disabled');
	});

	test('at No limit the value reads the word, + is the end and − stays live', () => {
		const out = draw(Stepper, songs(0));
		expect(out).toMatch(new RegExp(`<output[^>]*class="[^"]*\\bfree\\b[^"]*">${w.noLimit}</output>`));
		const [minus, plus] = buttons(out);
		expect(minus).not.toContain('disabled');
		expect(plus).toContain('disabled');
	});

	test('at the floor, − is the end; No limit is reached only from the top', () => {
		const [minus] = buttons(draw(Stepper, songs(1)));
		expect(minus).toContain('disabled');
	});
});

describe('ENC-NGSET-002 in-row parts (#6116)', () => {
	test('a confirm row starts as one button in error ink, with no dialog', () => {
		const out = draw(Confirm, { ...w.end, label: w.end.row, question: w.end.ask, onconfirm: async () => {} });
		expect(buttons(out)).toHaveLength(1);
		expect(out).toContain(`>${w.end.row}</span></button>`);
		expect(out).toContain('data-confirm-row');
		expect(out).not.toContain('role="dialog"');
		expect(out).not.toContain(w.end.ask);
		expect(out).not.toContain('role="switch"');
	});

	test('a switch confirm row (ENC-NGSET-011, Keep me on this phone) is one switch in body ink, its state read', () => {
		const props = { ...w.end, label: w.end.row, question: w.end.ask, onconfirm: async () => {} };
		const on = draw(Confirm, { ...props, toggle: { on: true, onon: async () => {} } });
		expect(buttons(on)).toHaveLength(1);
		expect(on).toMatch(/role="switch"[^>]*aria-checked="true"/);
		expect(on).toMatch(/class="row[^"]*\bplain\b/);
		expect(on).toContain('class="tgl');
		const off = draw(Confirm, { ...props, toggle: { on: false, onon: async () => {} } });
		expect(off).toMatch(/aria-checked="false"/);
	});

	test('#6267: offline, a confirm row is aria-disabled (not disabled) and described by the tap toast', () => {
		const props = { ...w.end, label: w.end.row, question: w.end.ask, onconfirm: async () => {} };
		const out = draw(Confirm, { ...props, offline: true });
		const row = buttons(out)[0] ?? '';
		expect(row).toContain('aria-disabled="true"');
		expect(row).not.toMatch(/\sdisabled(=|\s|>)/);
		const id = /aria-describedby="([^"]+)"/.exec(row)?.[1];
		expect(out).toContain(`<span id="${id}" hidden="">${KIT_WORDS.tapOffline}</span>`);
		const online = buttons(draw(Confirm, props))[0];
		expect(online).not.toContain('aria-disabled');
		expect(online).not.toContain('aria-describedby');
	});

	test('an edit row shows its value as a pill named by the label and value; a create row is the ＋ tile', () => {
		const pill = draw(Field, { label: w.name, value: "Maya's room", button: w.save, onsave: async () => {} });
		expect(pill).toContain(`>${w.name}</span>`);
		expect(pill).toMatch(/class="pill[^"]*" aria-labelledby="\S+-l \S+-v"/);
		expect(pill).not.toContain('<input');
		const add = draw(Field, { label: w.code, create: w.addScreen, button: w.add, onsave: async () => {} });
		expect(add).toContain('class="row add');
		expect(add).toContain(w.addScreen);
	});

	test('a wait with a count reads m:ss; one without reads its label and action only', () => {
		const until = Date.now() + 120_000;
		const count = draw(Pending, {
			label: w.asked('Maya'),
			sub: w.takeIn,
			until,
			action: w.cancel,
			onaction: () => {}
		});
		expect(count).toContain(w.takeIn('2:00'));
		expect(count).toContain(`>${w.cancel}</button>`);
		const undo = draw(Pending, { label: w.askedHost('Sam'), action: w.undo, onaction: () => {} });
		expect(undo).toContain(w.askedHost('Sam'));
		expect(undo).not.toContain('class="t2');
	});

	test('#6335: offline, a wait and an edit row are aria-disabled (not disabled) and described by the tap toast', () => {
		const wait = draw(Pending, { label: w.askedHost('Sam'), action: w.undo, onaction: () => {}, offline: true });
		const pill = draw(Field, { label: w.name, value: 'Den', button: w.save, onsave: async () => {}, offline: true });
		for (const out of [wait, pill]) {
			const b = buttons(out)[0] ?? '';
			expect(b).toContain('aria-disabled="true"');
			expect(b).not.toMatch(/\sdisabled(=|\s|>)/);
			const id = /aria-describedby="([^"]+)"/.exec(b)?.[1];
			expect(out).toContain(`<span id="${id}" hidden="">${KIT_WORDS.tapOffline}</span>`);
		}
		const live = buttons(draw(Pending, { label: w.askedHost('Sam'), action: w.undo, onaction: () => {} }))[0];
		expect(live).not.toContain('aria-disabled');
	});

	test('#6363: at 0:00 the row keeps Cancel before Take host now, and offline both wait', () => {
		const back = { label: w.cancel, onaction: () => {} };
		const props = { label: w.asked('Maya'), action: w.takeNow, onaction: () => {}, back };
		const labels = [...draw(Pending, props).matchAll(/>([^<]*)<\/button>/g)].map((m) => m[1]);
		expect(labels).toEqual([w.cancel, w.takeNow]);
		for (const b of buttons(draw(Pending, { ...props, offline: true }))) expect(b).toContain('aria-disabled="true"');
	});
});
