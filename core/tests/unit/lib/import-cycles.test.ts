// #5430 slice 2, #5852: no runtime import cycle in the server code, nor in all of src/lib. A type-only import is erased
// at build, so it never counts; a value import that closes a loop does, whichever file it is in.
import { test, expect } from 'bun:test';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';

const CORE = join(import.meta.dir, '../../..');
const SERVER = 'src/lib/server/';

/** Each `import`/`export … from` that survives type erasure, as its raw specifier. */
function valueImports(source: string): string[] {
	const out: string[] = [];
	const re = /^\s*(import|export)\s+(type\s+)?([^'";]*?)\s*from\s*['"]([^'"]+)['"]|^\s*import\s*['"]([^'"]+)['"]/gm;
	for (const m of source.matchAll(re)) {
		if (m[5]) {
			out.push(m[5]);
			continue;
		}
		if (m[2]) continue;
		const clause = m[3]!;
		const named = /\{([^}]*)\}/.exec(clause);
		const outside = clause
			.replace(/\{[^}]*\}/, '')
			.replace(/,/g, '')
			.trim();
		const values = named ? named[1]!.split(',').filter((s) => s.trim() && !/^\s*type\s/.test(s)) : [];
		if (outside || values.length > 0 || (named === null && clause.trim())) out.push(m[4]!);
	}
	return out;
}

function resolve(from: string, spec: string): string | undefined {
	const base = spec.startsWith('$lib/')
		? join('src/lib', spec.slice('$lib/'.length))
		: spec.startsWith('.')
			? join(dirname(from), spec)
			: undefined;
	if (base === undefined) return undefined;
	for (const f of [base, `${base}.ts`, join(base, 'index.ts')])
		if (f.endsWith('.ts') && existsSync(join(CORE, f))) return f;
	return undefined;
}

/** The import graph of the `.ts` files under `root` (the server's by default), its value edges only. */
function graph(root = SERVER): Map<string, string[]> {
	const files = readdirSync(join(CORE, root), { recursive: true, withFileTypes: true })
		.filter((e) => e.isFile() && /\.ts$/.test(e.name))
		.map((e) => relative(CORE, join(e.parentPath, e.name)));
	const g = new Map<string, string[]>();
	for (const f of files) {
		const to = valueImports(readFileSync(join(CORE, f), 'utf8'))
			.map((s) => resolve(f, s))
			.filter((t): t is string => t !== undefined && t.startsWith(root));
		g.set(f, to);
	}
	return g;
}

/** Every strongly connected set of two or more files (Tarjan), each sorted. */
function cycles(g: Map<string, string[]>): string[][] {
	let index = 0;
	const idx = new Map<string, number>();
	const low = new Map<string, number>();
	const stack: string[] = [];
	const on = new Set<string>();
	const out: string[][] = [];
	const visit = (v: string) => {
		idx.set(v, index);
		low.set(v, index++);
		stack.push(v);
		on.add(v);
		for (const w of g.get(v) ?? []) {
			if (!idx.has(w)) {
				visit(w);
				low.set(v, Math.min(low.get(v)!, low.get(w)!));
			} else if (on.has(w)) low.set(v, Math.min(low.get(v)!, idx.get(w)!));
		}
		if (low.get(v) === idx.get(v)) {
			const set: string[] = [];
			let w: string;
			do {
				w = stack.pop()!;
				on.delete(w);
				set.push(w);
			} while (w !== v);
			if (set.length > 1) out.push(set.sort());
		}
	};
	for (const v of g.keys()) if (!idx.has(v)) visit(v);
	return out;
}

test('the server code has no runtime import cycle', () => {
	const g = graph();
	expect(g.size).toBeGreaterThan(100);
	expect(cycles(g)).toEqual([]);
});

// #5852: the same for all of src/lib, the phone's client included (its `.ts` and `.svelte.ts` modules).
test('src/lib has no runtime import cycle', () => {
	const g = graph('src/lib/');
	expect(g.size).toBeGreaterThan(500);
	expect(g.has('src/lib/client/duet/duet-toasts.svelte.ts')).toBe(true);
	expect(cycles(g)).toEqual([]);
});

test('CONTROL: importing `ops` back from shell/session.ts closes a cycle the guard finds', () => {
	const SESSION = 'src/lib/client/shell/session.ts';
	for (const from of ['src/lib/client/shell/build-reload.ts', 'src/lib/client/duet/duet-toasts.svelte.ts']) {
		const g = graph('src/lib/');
		expect(g.get(SESSION)).toContain(from);
		g.set(from, [...g.get(from)!, SESSION]);
		expect(
			cycles(g).some((set) => set.includes(from) && set.includes(SESSION)),
			from
		).toBe(true);
	}
});

test('CONTROL: a type-only import is no edge; a value import is, and a loop of them is found', () => {
	expect(valueImports("import type { EncoreApp } from '../app';")).toEqual([]);
	expect(valueImports("import { type EncoreApp, type X } from '../app';")).toEqual([]);
	expect(valueImports("import { serverHub, type EncoreApp } from '../app-wiring';")).toEqual(['../app-wiring']);
	expect(valueImports("import * as schema from './schema';\nexport { a } from './b';")).toEqual(['./schema', './b']);
	const loop = new Map([
		['a', ['b']],
		['b', ['c']],
		['c', ['a']],
		['d', ['a']]
	]);
	expect(cycles(loop)).toEqual([['a', 'b', 'c']]);
});

test('CONTROL: putting back any import slice 2 took out closes a cycle the guard finds', () => {
	const back: [string, string][] = [
		['realtime/duet-op.ts', 'realtime/player.ts'],
		['crates/service.ts', 'crates/featured.ts'],
		['nights/night-end.ts', 'app-wiring.ts'],
		['singers/leave.ts', 'app-wiring.ts'],
		['public-origin.ts', 'app.ts']
	];
	for (const [from, to] of back) {
		const g = graph();
		g.set(SERVER + from, [...g.get(SERVER + from)!, SERVER + to]);
		expect(
			cycles(g).some((set) => set.includes(SERVER + from)),
			from
		).toBe(true);
	}
});
