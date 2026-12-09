// #4245: inside one broadcast the same few rows (the room's settings, its `rooms` row) were asked for ~30 times. A read
// scope keeps each row the first time it is read and hands it back until the scope ends or anything writes. Outside a
// scope every read goes to SQLite as before, so only a synchronous stretch that opted in can see a kept row.

// On the global, as the app is (app-key.ts): a SvelteKit route's bundle has its own copy of this module, and its scope
// must be the one the app's repositories, built by server.ts's copy, read.
const KEPT = Symbol.for('encore.readScope');
const g = globalThis as typeof globalThis & { [KEPT]?: Map<string, unknown> | null };

/** Runs `fn` with reads kept for its length. A scope opened inside another is the outer one. The scope ends in the
 *  same tick it opened: an async `fn` keeps rows only up to its first `await`, and every read after it goes to SQLite. */
export function readScope<T>(fn: () => T): T {
	if (g[KEPT]) return fn();
	g[KEPT] = new Map();
	try {
		return fn();
	} finally {
		g[KEPT] = null;
	}
}

/** `read()`, or the row an earlier `read` of the same `key` in this scope returned. */
export function readOnce<T>(key: string, read: () => T): T {
	const kept = g[KEPT];
	if (!kept) return read();
	if (kept.has(key)) return kept.get(key) as T;
	const row = read();
	kept.set(key, row);
	return row;
}

/** Every writer of a kept table calls this, so a read after a write in the same scope sees the write. */
export function wrote(): void {
	g[KEPT]?.clear();
}

const WRITES = new Set<PropertyKey>(['insert', 'update', 'delete', 'run', 'transaction']);

/** `db` for a repository that keeps reads: starting any write forgets every kept row, so no writer can be missed. */
export function forgetOnWrite<D extends object>(db: D): D {
	return new Proxy(db, {
		get(target, key) {
			const value = Reflect.get(target, key, target);
			if (typeof value !== 'function') return value;
			if (!WRITES.has(key)) return value.bind(target);
			return (...args: unknown[]) => {
				wrote();
				return value.apply(target, args);
			};
		}
	});
}
