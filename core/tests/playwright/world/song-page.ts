import { expect, type Page } from '@playwright/test';
import type { World } from './fixtures';
import type { Media } from '$lib/contract';

interface SearchBody {
	ready: Media[];
	processing: Media[];
	results: Media[];
}

const PROFILE = {
	keyTonic: 9,
	keyMode: 'minor',
	keyConfidence: 0.82,
	lowMidi: 50,
	highMidi: 69,
	p05Midi: 55,
	p95Midi: 67,
	histogram: Array.from({ length: 20 }, (_, i) => Math.round(Math.sin((i / 19) * Math.PI) * 40) / 10),
	loudnessLufs: null
};

/**
 * The host on the song page of one indexed song, with no worker: the audit row is augmented with a profile and,
 * with `lyrics`, timed words and one candidate, so every section renders. `window.__cls` sums the layout shifts.
 */
export async function hostOnSongPage(world: World, lyrics: boolean, width = 390): Promise<Page> {
	const phone = await world.openPhone('Flat');
	await phone.setViewportSize({ width, height: width === 320 ? 568 : 844 });
	await world.becomeHost(phone);
	const track = await world.awaitDemoTrack();
	const found = (await phone.request
		.get(`/api/search?q=${encodeURIComponent(track.title)}`)
		.then((r) => r.json())) as SearchBody;
	const row = [...found.ready, ...found.processing, ...found.results].find((x) => x.source === 'local');
	if (!row) throw new Error(`no local song matching "${track.title}"`);
	const ref = 'derived/lyrics/flat.json';
	await phone.route(`**/api/audit/${row.id}`, async (route) => {
		const body = (await route.fetch().then((r) => r.json())) as { media: Media };
		const words = lyrics
			? {
					lyricsRef: ref,
					lyricsCandidates: [{ ref, textSource: 'lrclib', timing: 'line', textConfidence: 'high', createdAt: 0 }]
				}
			: { lyricsRef: undefined, lyricsCandidates: [] };
		const media = { ...body.media, songProfile: PROFILE, lyricsStatus: 'ready', ...words };
		await route.fulfill({ json: { ...body, media } });
	});
	await phone.addInitScript(() => {
		type Shift = { value: number; hadRecentInput: boolean; sources: { node: Node | null }[] };
		const w = window as unknown as { __cls: number; __shifts: string[] };
		w.__cls = 0;
		w.__shifts = [];
		const name = (n: Node | null) => (n instanceof Element ? `${n.tagName.toLowerCase()}.${n.className}` : String(n));
		new PerformanceObserver((list) => {
			for (const e of list.getEntries() as unknown as Shift[])
				if (!e.hadRecentInput) {
					w.__cls += e.value;
					w.__shifts.push(`${e.value.toFixed(4)} ${e.sources.map((s) => name(s.node)).join(', ')}`);
				}
		}).observe({ type: 'layout-shift', buffered: true });
	});
	await phone.goto(`${world.baseURL}/song/${row.id}`);
	await expect(phone.locator('.facts')).toBeVisible();
	return phone;
}
