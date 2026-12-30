// #6104: the service's lookups. One strict YouTube Music lookup per track, two at a time, kept 30 days by hash; a
// failed lookup is kept not at all; the file the answers are kept in holds no list's track.
import { expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { KEEP_MS, Lookups, fileStore, memoryStore, type Search } from '../src/lookups';
import { trackKey } from '../src/match';

const T = (title: string, artist = 'Band', durationSec = 200) => ({ title, artist, durationSec, sourceUrl: '' });

test('a track is pending, looked up once however often it is asked, two lookups at a time', async () => {
	let running = 0;
	let most = 0;
	const asked: string[] = [];
	const search: Search = async (q) => {
		asked.push(q);
		most = Math.max(most, ++running);
		await Bun.sleep(1);
		running--;
		return [
			{ source: 'youtube', sourceRef: `id-${asked.length}`, title: q.slice(5), artist: 'Band', durationSec: 200 }
		];
	};
	const l = new Lookups({ search, now: Date.now, store: memoryStore() });
	const tracks = ['A', 'B', 'C', 'D', 'E'].map((x) => T(x));
	expect(tracks.map((t) => l.answer(t).state)).toEqual(Array(5).fill('pending'));
	expect(l.answer(tracks[0]!).state).toBe('pending');
	await l.idle();
	expect(asked).toEqual(['Band A', 'Band B', 'Band C', 'Band D', 'Band E']);
	expect(most).toBe(2);
	expect(l.answer(tracks[0]!)).toMatchObject({ state: 'matched', hit: { title: 'A', source: 'youtube' } });
});

test('only the top hit counts, a non-YouTube hit never matches, and a failed lookup is not a miss', async () => {
	let fail = true;
	const search: Search = async (q) => {
		if (fail) throw new Error('offline');
		return q === 'Band Song'
			? [
					{ source: 'youtube', sourceRef: 'x', title: 'Song (cover)', artist: 'Other', durationSec: 200 },
					{ source: 'youtube', sourceRef: 'y', title: 'Song', artist: 'Band', durationSec: 200 }
				]
			: [{ source: 'spotify', sourceRef: 'z', title: 'Two', artist: 'Band', durationSec: 200 }];
	};
	const store = memoryStore();
	const l = new Lookups({ search, now: Date.now, store });
	l.answer(T('Song'));
	await l.idle();
	expect(store.rows.size).toBe(0);
	fail = false;
	expect(l.answer(T('Song')).state).toBe('pending');
	l.answer(T('Two'));
	await l.idle();
	expect(l.answer(T('Song'))).toEqual({ state: 'miss' });
	expect(l.answer(T('Two'))).toEqual({ state: 'miss' });
});

test('an answer is kept 30 days, then looked up again; an old row goes with the next write', async () => {
	let now = 1_700_000_000_000;
	let n = 0;
	const store = memoryStore();
	const l = new Lookups({ search: async () => (n++, []), now: () => now, store });
	l.answer(T('Song'));
	await l.idle();
	now += KEEP_MS - 1;
	expect(l.answer(T('Song')).state).toBe('miss');
	now += 1;
	expect(l.answer(T('Song')).state).toBe('pending');
	l.answer(T('Other'));
	await l.idle();
	expect(n).toBe(3);
	expect([...store.rows.values()].every((r) => r.at === now)).toBe(true);
});

test('the file store: written whole with mode 600, read back, hashes and YouTube hits only; a bad file is empty', async () => {
	const dir = mkdtempSync(join(tmpdir(), 'lists-matches-'));
	const a = fileStore(dir, 5);
	const hit = { source: 'youtube' as const, sourceRef: 'yt-1', title: 'Hit', artist: 'Them', durationSec: 180 };
	a.put(trackKey(T('Plastic Love', 'Mariya Takeuchi')), { state: 'matched', hit, at: 1 }, 0);
	a.put(trackKey(T('Gone')), { state: 'miss', at: 2 }, 0);
	await Bun.sleep(20);
	const file = join(dir, 'matches.json');
	expect(statSync(file).mode & 0o777).toBe(0o600);
	expect(readFileSync(file, 'utf8')).not.toMatch(/plastic|mariya|gone/i);
	const b = fileStore(dir);
	expect(b.get(trackKey(T('Plastic Love', 'Mariya Takeuchi')))).toEqual({ state: 'matched', hit, at: 1 });
	expect(b.get(trackKey(T('Gone')))).toEqual({ state: 'miss', at: 2 });

	writeFileSync(file, JSON.stringify({ v: 1, rows: { short: { state: 'miss', at: 1 }, [trackKey(T('X'))]: 'no' } }));
	expect(fileStore(dir).get(trackKey(T('X')))).toBeUndefined();
	writeFileSync(file, '{not json');
	const c = fileStore(dir);
	expect(c.get(trackKey(T('Gone')))).toBeUndefined();
	c.put(trackKey(T('Gone')), { state: 'miss', at: 3 }, 0);
	c.flush();
	expect(fileStore(dir).get(trackKey(T('Gone')))).toEqual({ state: 'miss', at: 3 });
});
