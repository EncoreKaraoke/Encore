// #5768: after End now, T-04's band says "Last song of the night", drawn from the snapshot the TV is sent.
import '../party/svelte-module';
import { plugin } from 'bun';
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { compile } from 'svelte/compiler';
import { render } from 'svelte/server';
import type { Component } from 'svelte';
import type { RoomSnapshot } from '$lib/contract/state';
import { buildTvSnapshot, type TvFacts } from '$lib/server/tv/tv-snapshot';
import { t } from '$lib/copy/en-tv';
import { at } from '$test';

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
const BottomBand = ((await import('$lib/tv/stage/BottomBand.svelte')) as Mod).default;

const theo = JSON.parse(readFileSync(at('tests/fixtures/party/theo.json'), 'utf8')).snapshot as RoomSnapshot;
const facts: TvFacts = {
	now: Date.parse('2026-12-05T22:41:00Z'),
	screen: { id: 'tv-1', role: 'main', status: 'ok', name: null, limit: 4, audioBlocked: false },
	joinOrigin: 'http://192.168.1.20:3000',
	typed: (o) => o,
	stage: (songId) => ({ stemsUrl: `/media/${songId}.flac`, lyricsUrl: `/media/${songId}.json` })
};

const band = (r: RoomSnapshot) => {
	const tv = buildTvSnapshot(r, facts);
	return render(BottomBand, {
		props: {
			position: 0,
			durationSec: 200,
			nextUp: tv.nextUp,
			lastCall: tv.room.lastCall,
			phase: tv.room.phase,
			room: { code: tv.room.code, qrPath: '', qrSize: 0 }
		}
	}).body;
};

test('after End now the band says "Last song of the night", not who is next (#5768)', () => {
	const ended = { at: '2026-12-05T22:40:00Z', undoUntil: '2026-12-05T22:41:30Z', by: theo.now!.singer };
	const html = band({ ...theo, room: { ...theo.room, ended } });
	expect(html).toContain(t.tv.t04.lastSong);
	expect(html).not.toContain(t.tv.t04.nextUp);

	// With nobody next but the night not ended, the band stays blank (#4304).
	expect(band({ ...theo, turns: [] })).not.toContain(t.tv.t04.lastSong);
});
