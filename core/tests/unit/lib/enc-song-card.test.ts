// ENC-DS-106 (02 C2): the song card's Add names (C-SONG-01), tags, marks and parity hooks (C-SONG-04).
import { plugin } from 'bun';
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { compile } from 'svelte/compiler';
import { render } from 'svelte/server';
import type { Component } from 'svelte';
import type { SongView } from '$lib/party/types';
// The Add reads the party store (a runes module) for when the room's snapshot lands.
import './party/svelte-module';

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
const SongCard = ((await import('$lib/components/enc/song-card/SongCard.svelte')) as Mod).default;
const SongArt = ((await import('$lib/components/enc/song-card/SongArt.svelte')) as Mod).default;

const base: SongView = {
	id: 'valerie',
	title: 'Valerie',
	artist: 'Amy Winehouse',
	year: 2007,
	durationSec: 233,
	state: 'ready',
	duet: false,
	signColour: 'orange',
	tags: [
		{ label: '7 min', variant: 'warn', icon: 'clock', spoken: 'Takes about 7 min to get ready' },
		{ label: 'Duet', variant: 'neutral', icon: 'duet' },
		{ label: 'Sung 6× here', variant: 'neutral' }
	]
};
const strip = (html: string) => html.replace(/<!--[\s\S]*?-->/g, '');
const card = (props: Record<string, unknown>) =>
	strip(render(SongCard, { props: { song: base, layout: 'row', onopen: () => {}, onadd: () => {}, ...props } }).body);
const addOf = (html: string) => html.match(/<button[^>]*class="add[^"]*"[^>]*>/)?.[0] ?? '';
const nameOf = (html: string) => addOf(html).match(/aria-label="([^"]+)"/)?.[1];

describe('C-SONG-01: Add is its own button, named by state', () => {
	test.each([
		['ready', {}, 'Add Valerie, Amy Winehouse'],
		[
			'prep',
			{ song: { ...base, state: 'prep', makeMin: 7 } },
			'Add Valerie, Amy Winehouse, takes about 7 min to get ready'
		],
		['prep, no time', { song: { ...base, state: 'prep' } }, 'Add Valerie, Amy Winehouse, needs getting ready first'],
		['cant', { song: { ...base, state: 'cant' } }, "Can't add Valerie, Amy Winehouse tonight"],
		['held', { song: { ...base, state: 'held' } }, 'Add Valerie, Amy Winehouse'],
		['added', { added: true }, 'Added Valerie, Amy Winehouse'],
		// "Added" leads, as the just-added name does; the rest is the catalogue's mineLabel.
		['mine', { mine: true }, 'Added, Valerie, Amy Winehouse is in your songs']
	])('%s', (_, props, name) => {
		expect(nameOf(card(props))).toBe(name);
	});

	test('cant disables Add; the card still opens; prep is outlined; added is a ✓ with no word (#3215)', () => {
		const cant = card({ song: { ...base, state: 'cant' } });
		expect(addOf(cant)).toMatch(/\sdisabled(?=[\s>=])/);
		expect(cant).toMatch(/<button type="button" class="open[^"]*"/);
		expect(addOf(card({ song: { ...base, state: 'prep' } }))).toContain('data-kind="prep"');
		expect(card({ added: true })).toMatch(/<\/svg><\/button>/);
		expect(addOf(card({ added: true }))).not.toContain('data-pill');
	});

	test("mine is the prototype's ✓ Added pill (app.css `.add.mine`)", () => {
		const mine = card({ mine: true });
		expect(addOf(mine)).toContain('data-pill');
		// The word is its own span, so a row too narrow for it keeps the ✓ circle in Add's slot.
		expect(mine).toMatch(/<\/svg><span class="word[^"]*">Added<\/span><\/button>/);
	});
});

describe('tags, marks and hooks', () => {
	test('a row shows up to two tags; a tile one, and none for a ready song', () => {
		const tags = (html: string) => [...html.matchAll(/class="tag\s[^"]*"/g)].length;
		expect(tags(card({}))).toBe(2);
		expect(tags(card({ layout: 'tile' }))).toBe(0);
		expect(tags(card({ layout: 'tile', song: { ...base, state: 'prep' } }))).toBe(1);
	});
	test('a row tag with a short form carries it for the narrow row, and is still read whole', () => {
		const sung = { label: 'Sung 6× here', variant: 'neutral' as const, short: 'Sung 6×' };
		const html = card({ song: { ...base, tags: [sung] } });
		expect(html).toMatch(/<span class="t-short[^"]*" aria-hidden="true">Sung 6×<\/span>/);
		expect(html).toMatch(/<span class="vh[^"]*">Sung 6× here<\/span>/);
		expect(card({ layout: 'tile', song: { ...base, state: 'prep', tags: [sung] } })).not.toContain('t-short');
	});

	test('C-SONG-03: the query is marked in title and artist; C-SONG-04: the parity hooks are on the root', () => {
		const html = card({ query: 'vale' });
		expect(html).toMatch(/<mark[^>]*>Vale<\/mark>rie/);
		expect(html).toMatch(/^\s*<div class="srow[^"]*" data-song-card="row" data-song-id="valerie">/);
		// R5-15: a row carries no year.
		expect(html).not.toContain('2007');
		expect(card({ layout: 'tile' })).toMatch(/data-song-card="tile" data-song-id="valerie"/);
	});

	test('SongArt is hidden from assistive tech and wears the sign colour; blank art has no edge colour', () => {
		const art = (props: Record<string, unknown>) => strip(render(SongArt, { props }).body);
		const lit = art({ song: { id: 'x', signColour: 'cyan' } });
		expect(lit).toContain('aria-hidden="true"');
		expect(lit).toContain('--c: var(--enc-color-accent-add)');
		expect(art({ song: null })).not.toContain('--c:');
		expect(art({ song: { id: 'x', signColour: 'cyan' }, lit: false })).not.toContain('--c:');
	});

	test('#5484: a song with a cover draws it, without a referrer; none draws the groove alone', () => {
		const cover = '/api/songs/valerie/cover?v=0123456789ab';
		const online = card({ song: { ...base, online: true, art: cover } });
		expect(online).toMatch(/<img[^>]*src="\/api\/songs\/valerie\/cover\?v=0123456789ab"/);
		expect(online).toMatch(/<img[^>]*alt=""/);
		expect(online).toMatch(/<img[^>]*referrerpolicy="no-referrer"/);
		expect(card({ layout: 'tile', song: { ...base, art: cover } })).toContain(`src="${cover}"`);
		expect(card({})).not.toContain('<img');
	});
});
