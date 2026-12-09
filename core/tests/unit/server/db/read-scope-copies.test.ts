// #4326: a SvelteKit route's bundle has its own copy of read-scope.ts, and the app's repositories read through
// server.ts's copy. A scope opened by one copy must be the one the other reads, or a route's scope keeps nothing.
import { expect, test } from 'bun:test';

const path = `${import.meta.dir}/../../../../src/lib/server/db/read-scope.ts`;

test("a scope opened by one copy of the module keeps the rows another copy's reads ask for", async () => {
	const route = await import(path);
	const server = await import(`${path}?second-copy`);
	expect(server.readScope).not.toBe(route.readScope);
	let reads = 0;
	route.readScope(() => {
		server.readOnce('rooms:r1', () => ++reads);
		server.readOnce('rooms:r1', () => ++reads);
		// A write through either copy is forgotten by both.
		route.wrote();
		server.readOnce('rooms:r1', () => ++reads);
	});
	expect(reads).toBe(2);
	// Ended: every read goes to SQLite again.
	server.readOnce('rooms:r1', () => ++reads);
	expect(reads).toBe(3);
});
