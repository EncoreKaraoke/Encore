// Lean §3.6b (#3548 PR 1): the disclosure kit. P1 popover, P2 details row, P3 tap toast, the countdown and offline chips.
import { plugin } from 'bun';
import { describe, expect, mock, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { compile } from 'svelte/compiler';
import { render } from 'svelte/server';
import type { Component } from 'svelte';
import { en } from '$lib/copy/en';
import { KIT_WORDS } from '$lib/copy/kit';
import { kitWordsContext } from '$lib/components/enc/kit-words';
import { setOfflineLine } from '$lib/components/enc/disclosure/tap-offline';

plugin({
	name: 'svelte-server',
	setup(build) {
		build.onLoad({ filter: /\.svelte$/ }, ({ path }) => ({
			contents: compile(readFileSync(path, 'utf8'), { filename: path, generate: 'server' }).js.code,
			loader: 'js'
		}));
	}
});

const seen: { message: string; icon: unknown }[] = [];
void mock.module('$lib/components/enc/toast/toast', () => ({
	toast: { info: (message: string, o: { icon?: unknown } = {}) => void seen.push({ message, icon: o.icon }) }
}));

type Mod = { default: Component<Record<string, unknown>> } & Record<string, unknown>;
const load = async (p: string) => (await import(p)) as Mod;
const { tapReason, tapOffline, REASON_GAP_MS } = await import('$lib/components/enc/disclosure/reason');
const Wifi = (await load('$lib/components/enc/icons/Wifi.svelte')).default;
const Button = (await load('$lib/components/ui/button/button.svelte')).default;
const InfoPop = (await load('$lib/components/enc/disclosure/InfoPop.svelte')).default;
const DetailsRow = (await load('$lib/components/enc/disclosure/DetailsRow.svelte')).default;
const countdown = await load('$lib/components/enc/disclosure/CountdownChip.svelte');
const Tag = (await load('$lib/components/enc/tag/Tag.svelte')).default;
const leftLabel = countdown.leftLabel as (at: number, now: number) => string;

// As a shell does (setKitWords): the parts' words in context, the tap toast's line in its module.
setOfflineLine(KIT_WORDS.tapOffline);
const context = kitWordsContext(KIT_WORDS);
const strip = (html: string) => html.replace(/<!--[\s\S]*?-->/g, '');
const html = (C: Component<Record<string, unknown>>, props: Record<string, unknown>) =>
	strip(render(C, { props, context }).body);
const attr = (markup: string, name: string) => markup.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1];

describe('P3 tap-for-reason toast', () => {
	test('one toast at most every 1.5 s, whichever control asks', () => {
		seen.length = 0;
		const t0 = 1_000_000;
		expect(tapReason('Type a name first', undefined, t0)).toBe(true);
		expect(tapReason('Type a name first', undefined, t0 + REASON_GAP_MS - 1)).toBe(false);
		expect(tapOffline(t0 + 10)).toBe(false);
		expect(tapReason('Pick a song first', undefined, t0 + REASON_GAP_MS)).toBe(true);
		expect(seen.map((s) => s.message)).toEqual(['Type a name first', 'Pick a song first']);
	});

	test('S-01: offline, the toast says "Reconnecting… try again in a moment" with the wifi icon', () => {
		seen.length = 0;
		expect(tapOffline(5_000_000)).toBe(true);
		expect(seen).toEqual([{ message: 'Reconnecting… try again in a moment', icon: Wifi }]);
		expect(en.state.conn.tapToast).toBe('Reconnecting… try again in a moment');
	});

	const button = (props: Record<string, unknown>) => {
		const out = html(Button, { children: undefined, ...props });
		return { out, tag: out.match(/<button\b[^>]*>/)?.[0] ?? '' };
	};
	const isOff = (tag: string) => /\sdisabled(?=[\s>=/])/.test(tag);

	test('reasonToast: aria-disabled, not disabled, so it stays focusable; the reason is hidden and described', () => {
		const { out, tag } = button({ disabled: true, disabledReason: 'Type a name first', reasonToast: true });
		expect(isOff(tag)).toBe(false);
		expect(attr(tag, 'aria-disabled')).toBe('true');
		const id = attr(tag, 'aria-describedby');
		expect(out).toMatch(new RegExp(`<span id="${id}"[^>]*\\shidden[^>]*>Type a name first</span>`));
	});

	test('offline: dimmed by the connection, with the reconnecting reason; its own reason wins', () => {
		const { out, tag } = button({ offline: true });
		expect(isOff(tag)).toBe(false);
		expect(attr(tag, 'aria-disabled')).toBe('true');
		expect(out).toContain('>Reconnecting… try again in a moment</span>');
		const own = button({ offline: true, disabled: true, disabledReason: 'Pick a song first' }).out;
		expect(own).toContain('>Pick a song first</span>');
		expect(own).not.toContain('Reconnecting');
	});

	test('no change without the new props: a disabled button is disabled with its reason shown', () => {
		const { out, tag } = button({ disabled: true, disabledReason: 'Why not' });
		expect(isOff(tag)).toBe(true);
		expect(out).not.toMatch(/\shidden/);
		expect(attr(button({ offline: false }).tag, 'aria-disabled')).toBeUndefined();
	});
});

describe('P1 info popover', () => {
	test('the (i) is named for its term and controls a hidden note the label is described by', () => {
		const out = html(InfoPop, { label: 'Guide voice', text: 'The singer, quietly underneath yours.' });
		const btn = out.match(/<button\b[^>]*>/)?.[0] ?? '';
		expect(attr(btn, 'aria-label')).toBe('About Guide voice');
		expect(attr(btn, 'aria-expanded')).toBe('false');
		const pop = attr(btn, 'aria-controls');
		expect(out).toContain(`aria-describedby="${pop}">Guide voice</span>`);
		expect(out).toMatch(new RegExp(`id="${pop}" role="note" hidden[^>]*>The singer, quietly underneath yours.<`));
	});

	test("a spec's own name for the (i) wins over About {label}", () => {
		const out = html(InfoPop, { label: 'Ready for tonight', about: 'How checks work', text: 'Checks keep running.' });
		expect(attr(out.match(/<button\b[^>]*>/)?.[0] ?? '', 'aria-label')).toBe('How checks work');
	});

	test('with heading, the label is the heading and the (i) sits after it, out of its name', () => {
		const out = html(InfoPop, { label: 'Ready for tonight', text: 'Checks keep running.', heading: 'h2' });
		expect(out).toMatch(/<h2 id="[^"]+" aria-describedby="[^"]+" tabindex="-1">Ready for tonight<\/h2><button/);
	});
});

describe('P2 details row', () => {
	test('a native details whose summary is the row, with the panel under it', () => {
		const out = html(DetailsRow, { label: 'How checks work', children: () => {} });
		expect(out).toMatch(/^<details class="setr[^"]*"[^>]*><summary/);
		expect(out).toContain('<b>How checks work</b>');
		expect(out).toMatch(/<\/summary>\s*<div class="dp-panel/);
		expect(out).not.toContain('<button');
	});
});

describe('the countdown and offline chips', () => {
	test('m:ss left, rounded up, held at 0:00 once past', () => {
		expect(leftLabel(120_000, 0)).toBe('2:00');
		expect(leftLabel(102_000, 0)).toBe('1:42');
		expect(leftLabel(1_000, 1)).toBe('0:01');
		expect(leftLabel(0, 5_000)).toBe('0:00');
	});

	test('a timer named "Expires in m:ss"', () => {
		const out = html(countdown.default, { expiresAt: Date.now() + 102_000, label: en.state.expiresIn });
		expect(out).toMatch(/role="timer" aria-label="Expires in 1:4[12]"/);
	});

	test('"Reconnecting…" is a plain Tag, never a live region', () => {
		const on = html(Tag, { variant: 'warn', icon: Wifi, label: en.state.conn.chip });
		expect(on).toContain('Reconnecting…');
		expect(on).not.toContain('role=');
	});
});
