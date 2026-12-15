// #5430: a test hands code the narrow Deps type it takes, never a partial object cast to the whole EncoreApp.
import { test, expect } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const TESTS = join(import.meta.dir, '../..');
const CAST = /\bas\s+(unknown\s+as\s+)?EncoreApp\b/;

function* testFiles(dir: string): Generator<string> {
	for (const e of readdirSync(dir, { withFileTypes: true })) {
		const path = join(dir, e.name);
		if (e.isDirectory()) yield* testFiles(path);
		else if (/\.ts$/.test(e.name) && path !== import.meta.path) yield path;
	}
}

test('no test casts a partial app to EncoreApp', () => {
	const hits: string[] = [];
	for (const file of testFiles(TESTS))
		readFileSync(file, 'utf8')
			.split('\n')
			.forEach((line, i) => {
				if (CAST.test(line)) hits.push(`${relative(TESTS, file)}:${i + 1}`);
			});
	expect(hits).toEqual([]);
});

test('the guard catches both cast spellings', () => {
	expect(CAST.test('x as unknown as EncoreApp;')).toBe(true);
	expect(CAST.test('x as EncoreApp)')).toBe(true);
	expect(CAST.test('x as unknown as SnapshotApp;')).toBe(false);
});
