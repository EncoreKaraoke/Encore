// A-07 Workers' pure parts: the list's order, the summary line and the address a remote worker connects to.
import { expect, test } from 'bun:test';
import type { Worker } from '$lib/contract/state';
import { adminFixture } from '$lib/admin/fixtures';
import { sortWorkers, workerCoreUrl, workersSummary } from '$lib/admin/workers';
import { SEP } from '$lib/copy/sep';

const NOW = Date.parse('2026-12-02T22:05:00.000Z');
const worker = (over: Partial<Worker>): Worker => ({ ...adminFixture([], NOW).workers[1]!, ...over });

test('A-07-AT-01: the default box reads Stage GPU, Kitchen laptop, Old mini, with the exact summary', () => {
	const s = adminFixture([], NOW);
	expect(sortWorkers(s.workers).map((w) => w.name)).toEqual(['Stage GPU', 'Kitchen laptop', 'Old mini']);
	expect(workersSummary(s.workers, s.queue)).toBe(`3 workers${SEP}1 GPU${SEP}1 offline${SEP}1 being made`);
});

test('online GPU, online CPU, then offline newest first, then by name', () => {
	const list = [
		worker({ id: 'off-old', name: 'A', status: 'offline', lastSeen: '2026-12-02T20:00:00.000Z' }),
		worker({ id: 'cpu-b', name: 'B', status: 'idle' }),
		worker({ id: 'off-new', name: 'Z', status: 'offline', lastSeen: '2026-12-02T22:00:00.000Z' }),
		worker({ id: 'gpu', name: 'Y', status: 'working', device: { kind: 'gpu', gpu: 'RTX', gpuMemGb: 8 } }),
		worker({ id: 'cpu-a', name: 'A', status: 'idle' })
	];
	expect(sortWorkers(list).map((w) => w.id)).toEqual(['gpu', 'cpu-a', 'cpu-b', 'off-new', 'off-old']);
});

test('the summary counts what waits, and says "1 worker"', () => {
	const s = adminFixture(['offline'], NOW);
	expect(workersSummary(s.workers, s.queue)).toBe(`3 workers${SEP}0 GPU${SEP}2 offline${SEP}1 being made, 1 waiting`);
	expect(workersSummary([worker({})], { running: [], waiting: [] })).toBe(
		`1 worker${SEP}0 GPU${SEP}0 offline${SEP}0 being made`
	);
});

test("a remote worker's address is the join address as a socket", () => {
	expect(workerCoreUrl('http://192.168.1.20:3000')).toBe('ws://192.168.1.20:3000/ws?role=worker');
	expect(workerCoreUrl('https://encore.example.local')).toBe('wss://encore.example.local/ws?role=worker');
	expect(workerCoreUrl('')).toBe('');
});
