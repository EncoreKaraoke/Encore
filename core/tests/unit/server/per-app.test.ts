// #5459: state a module keeps for one app lives in `perApp` slots: one value per owner, built once, fresh for a new
// owner, dropped on `drop`, and one slot per name, as a module's second copy in the other bundle would ask for it. And no
// server module keeps that state in a map of its own.
import { test, expect } from 'bun:test';
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { perApp } from '$lib/server/per-app';
import { at, read } from '$test';

test('one value per owner, built once', () => {
	let built = 0;
	const slot = perApp('test.once', () => (built++, new Map<string, number>()));
	const app = {};
	slot(app).set('a', 1);
	expect(slot(app).get('a')).toBe(1);
	expect(slot(app)).toBe(slot(app));
	expect(built).toBe(1);
});

test('a new owner starts fresh, and two slots on one owner are their own', () => {
	const counts = perApp('test.counts', () => ({ n: 0 }));
	const names = perApp('test.names', () => new Set<string>());
	const first = {};
	counts(first).n = 3;
	names(first).add('x');
	const second = {};
	expect(counts(second).n).toBe(0);
	expect(names(second).size).toBe(0);
	expect(counts(first).n).toBe(3);
	expect([...names(first)]).toEqual(['x']);
});

test('one name is one slot: a second copy of the module sees the first one’s value', () => {
	const mine = perApp('test.shared', () => ({ n: 0 }));
	const otherBundle = perApp('test.shared', () => ({ n: 0 }));
	const app = {};
	mine(app).n = 7;
	expect(otherBundle(app)).toBe(mine(app));
});

test('drop forgets one slot for one owner, and the next call builds it again', () => {
	const counts = perApp('test.drop.counts', () => ({ n: 0 }));
	const names = perApp('test.drop.names', () => new Set<string>());
	const app = {};
	const other = {};
	counts(app).n = 2;
	counts(other).n = 5;
	names(app).add('kept');
	counts.drop(app);
	expect(counts(app).n).toBe(0);
	expect(counts(other).n).toBe(5);
	expect(names(app).has('kept')).toBe(true);
	counts.drop({});
});

/** Every server file but the helper, and dev/: its fixtures key their state by a fixture, not an app. */
function serverFiles(dir = 'src/lib/server'): string[] {
	return readdirSync(at(dir)).flatMap((name) => {
		const path = join(dir, name);
		if (statSync(at(path)).isDirectory()) return path.endsWith('/dev') ? [] : serverFiles(path);
		return /\.ts$/.test(name) && !path.endsWith('/per-app.ts') ? [path] : [];
	});
}

/** A WeakMap or WeakSet anywhere, or a module-level Map or Set with a lower-case name: state, not a constant table. */
const ownState = (src: string) =>
	src
		.split('\n')
		.filter((l) => /new Weak(Map|Set)\b/.test(l) || /^(export )?(const|let) [a-z]\w* = new (Map|Set)\b/.test(l));

test('no server module keeps per-app state of its own outside perApp', () => {
	const files = serverFiles();
	expect(files).toContain('src/lib/server/realtime/player.ts');
	const found = files.flatMap((f) => ownState(read(f)).map((l) => `${f}: ${l.trim()}`));
	expect(found).toEqual([]);
});

test('the check finds a hand-rolled map, and passes a constant table and a local one', () => {
	expect(ownState('const seen = new WeakMap<EncoreApp, number>();')).toHaveLength(1);
	expect(ownState('const hits = new Map<string, number>();')).toHaveLength(1);
	expect(ownState("const KINDS = new Set(['a', 'b']);")).toEqual([]);
	expect(ownState('\tconst byId = new Map<string, number>();')).toEqual([]);
});
