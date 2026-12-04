import { expect, test } from 'bun:test';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { at } from '$test';

// DL-BLD-38 (the ENC-API-002 ruling): a snapshot or delta frame's `legacy` field has ONE reader,
// src/lib/ws/legacy-socket.ts (split from legacy-adapter.ts so /tv skips the phone shims, #1931). The new client
// (src/lib/party/**) and every new screen read `room` and `d` only, so each switch PR can stop the events its screens
// read and phase 9 can delete the field.

const SRC = at('src');
const ONLY_READER = 'lib/ws/legacy-socket.ts';
// A property read, an `in` check or a destructure of the field.
const READS = /\.legacy\b|['"]legacy['"]\s+in\b|\{[^}]*\blegacy\b[^}]*\}\s*=\s*[a-z]/;

function files(dir: string): string[] {
	return readdirSync(dir).flatMap((name) => {
		const path = join(dir, name);
		return statSync(path).isDirectory() ? files(path) : /\.(ts|js|svelte)$/.test(name) ? [path] : [];
	});
}

test('only legacy-socket.ts reads a frame’s `legacy`', () => {
	const readers = files(SRC)
		.filter((f) => READS.test(readFileSync(f, 'utf8')))
		.map((f) => relative(SRC, f));
	expect(readers).toEqual([ONLY_READER]);
});
