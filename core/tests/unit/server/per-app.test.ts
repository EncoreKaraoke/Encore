// #5459: state a module keeps for one app lives in `perApp` slots: one value per owner, built once, fresh for a new
// owner, dropped on `drop`, and one slot per name, as a module's second copy in the other bundle would ask for it.
import { test, expect } from 'bun:test';
import { perApp } from '$lib/server/per-app';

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
