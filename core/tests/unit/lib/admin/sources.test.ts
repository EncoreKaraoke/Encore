// A-15 Sources (#2093): the "Set on each worker" rows and the "checked at start" names.
import { expect, test } from 'bun:test';
import type { SourcesInfo } from '$lib/contract/admin-http';
import { envRows, workerNames } from '$lib/admin/sources';
import { sourcesFixture } from '$lib/admin/fixtures';
import { t } from '$lib/copy/en-admin';

const so = t.admin.sources;
const gpu = { id: 'w-gpu', name: 'Stage GPU', offline: false };
const laptop = { id: 'w-laptop', name: 'Kitchen laptop', offline: false };
const mini = { id: 'w-mini', name: 'Old mini', offline: true };
const info = (env: Partial<Record<SourcesInfo['env'][number]['key'], Record<string, string | null>>>): SourcesInfo => ({
	audio: [{ id: 'ytdlp', label: 'YouTube (yt-dlp)' }],
	checks: { youtube: { ok: true, by: [] }, lyrics: { ok: true, providers: [] } },
	env: Object.entries(env).map(([key, perWorker]) => ({ key: key as SourcesInfo['env'][number]['key'], perWorker }))
});

test('A-15 §5: workers that agree show one value; on, off and the default lyrics providers read as the spec says', () => {
	const rows = envRows(
		info({
			ENCORE_ANNOTATE: { 'w-gpu': '1', 'w-laptop': 'true' },
			ENCORE_OFFLINE: { 'w-gpu': '0', 'w-laptop': '' },
			ENCORE_LRCMUX_URL: { 'w-gpu': '', 'w-laptop': '' },
			ENCORE_LRCLIB_URL: { 'w-gpu': '', 'w-laptop': '' }
		}),
		[gpu, laptop]
	);
	expect(rows.map((r) => [r.label, r.value, r.lines])).toEqual([
		[so.env.annotate, so.env.on, []],
		[so.env.offline, so.env.off, []],
		[so.env.providers, so.env.defaults, []]
	]);
	expect(rows[2]!.keys).toEqual(['ENCORE_LRCMUX_URL', 'ENCORE_LRCLIB_URL']);
});

test('A-15-AT-03: two workers with different ENCORE_OFFLINE read "Differs", with one line each; offline ones say so', () => {
	const rows = envRows(info({ ENCORE_OFFLINE: { 'w-gpu': '1', 'w-mini': '0' } }), [gpu, mini]);
	expect(rows[1]).toMatchObject({
		value: so.env.differs,
		lines: [
			{ id: 'w-gpu', text: 'Stage GPU: On' },
			{ id: 'w-mini', text: 'Old mini (offline): Off' }
		]
	});
});

test('A-15 §5: a value no worker has reported reads "–", and a set provider URL shows as set', () => {
	const rows = envRows(info({ ENCORE_LRCLIB_URL: { 'w-gpu': 'http://lrclib.lan' } }), [gpu, laptop]);
	expect(rows[0]!.value).toBe('–');
	expect(rows[2]!.value).toBe('http://lrclib.lan');
	expect(envRows(info({}), []).map((r) => r.value)).toEqual(['–', '–', '–']);
});

test('A-15 §11: "checked at start" names up to 3 workers, then "and {n} more"', () => {
	expect(workerNames(['Stage GPU'])).toBe('Stage GPU');
	expect(workerNames(['Stage GPU', 'Kitchen laptop'])).toBe('Stage GPU and Kitchen laptop');
	expect(workerNames(['A', 'B', 'C'])).toBe('A, B and C');
	expect(workerNames(['A', 'B', 'C', 'D', 'E'])).toBe('A, B, C and 2 more');
});

test('A-15: the fixture box checks with its online workers only, as the prototype does', () => {
	const w = (id: string, name: string, status: 'working' | 'idle' | 'offline') =>
		({ id, name, status }) as Parameters<typeof sourcesFixture>[0][number];
	const fx = sourcesFixture(
		[w('a', 'Stage GPU', 'working'), w('b', 'Kitchen laptop', 'idle'), w('c', 'Old mini', 'offline')],
		Date.UTC(2026, 11, 5, 20)
	);
	expect(fx.checks.youtube).toEqual({
		ok: true,
		by: ['Stage GPU', 'Kitchen laptop'],
		lastRefusalAt: '2026-12-04T20:00:00.000Z'
	});
	expect(
		envRows(
			fx,
			[gpu, laptop, mini].map((x, i) => ({ ...x, id: 'abc'[i]! }))
		).map((r) => r.value)
	).toEqual([so.env.on, so.env.off, so.env.defaults]);
});
