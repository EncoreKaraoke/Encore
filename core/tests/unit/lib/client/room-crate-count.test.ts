// #3528: Room settings' Crates row counts the room's crates (C-01 §4), from `GET /api/room/crates?all=1`, kept per
// `cratesRev` so the hub and the split view share one read, and C-12's own list feeds it.
import { afterEach, expect, test } from 'bun:test';
import { get } from 'svelte/store';
import {
	crateCount,
	crateCountSeen,
	crateName,
	forgetCrateCount,
	loadCrateCount,
	revOf
} from '$lib/client/room/crate-count';

afterEach(() => forgetCrateCount());

function server(answers: unknown[], seen: string[] = []): typeof fetch {
	return (async (input: RequestInfo | URL) => {
		seen.push(String(input));
		return new Response(JSON.stringify(answers.shift()));
	}) as unknown as typeof fetch;
}

const c = (id: string) => ({ id, name: id });
const crates = (n: number) => ({
	ok: true,
	data: Array.from({ length: n }, (_, i) => ({ id: `c${i}`, name: `Crate ${i}` }))
});

test('reads every crate once per revision, and again when the revision moves', async () => {
	const seen: string[] = [];
	const f = server([crates(4), crates(5)], seen);
	await loadCrateCount(3, f);
	expect(get(crateCount)).toBe(4);
	await loadCrateCount(3, f);
	expect(seen).toEqual(['/api/room/crates?all=1']);
	await loadCrateCount(4, f);
	expect(get(crateCount)).toBe(5);
	expect(seen).toHaveLength(2);
});

test('two rows asking at once send one read', async () => {
	const seen: string[] = [];
	const f = server([crates(2)], seen);
	await Promise.all([loadCrateCount(1, f), loadCrateCount(1, f)]);
	expect(seen).toHaveLength(1);
	expect(get(crateCount)).toBe(2);
});

test('a failed read keeps the last count, and the next ask tries again', async () => {
	const seen: string[] = [];
	const f = server([crates(3), { ok: false, code: 'internal', retryable: true }, crates(1)], seen);
	await loadCrateCount(1, f);
	await loadCrateCount(2, f);
	expect(get(crateCount)).toBe(3);
	await loadCrateCount(2, f);
	expect(get(crateCount)).toBe(1);
	expect(seen).toHaveLength(3);
});

test("C-12's own list is the count for its revision: no second read", async () => {
	const seen: string[] = [];
	crateCountSeen(7, [c('a'), c('b')]);
	await loadCrateCount(7, server([], seen));
	expect(get(crateCount)).toBe(2);
	expect(seen).toEqual([]);
});

test('#5026: another room at the same cratesRev reads its own count', async () => {
	const seen: string[] = [];
	const f = server([crates(4), crates(1)], seen);
	await loadCrateCount(revOf({ nightId: 'n1', cratesRev: 3 }), f);
	await loadCrateCount(revOf({ nightId: 'n2', cratesRev: 3 }), f);
	expect(seen).toHaveLength(2);
	expect(get(crateCount)).toBe(1);
	expect(revOf(null)).toBeUndefined();
});

test('the same read names the featured crate (#4935)', async () => {
	await loadCrateCount(1, server([crates(2)]));
	expect(get(crateName)('c1')).toBe('Crate 1');
	expect(get(crateName)(null)).toBeUndefined();
	expect(get(crateName)('gone')).toBeUndefined();
});

test('an answer for an older revision does not replace a newer count', async () => {
	let answer: (r: Response) => void = () => {};
	const slow = (() => new Promise<Response>((r) => (answer = r))) as unknown as typeof fetch;
	const old = loadCrateCount(1, slow);
	crateCountSeen(2, [c('a')]);
	answer(new Response(JSON.stringify(crates(6))));
	await old;
	expect(get(crateCount)).toBe(1);
});
