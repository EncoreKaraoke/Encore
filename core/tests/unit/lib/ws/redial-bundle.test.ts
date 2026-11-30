// guard: the redial (#1495) ships with /host alone. It is imported there STATICALLY (a lazy import() that failed once is
// cached as failed for the page's life, so a retry never refetches), and nothing else imports it, so neither `/` nor
// the TV, which never becomes host, carries its bytes (CLAIM 13).
import { expect, test } from 'bun:test';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { at } from '$test';
import { RECONNECT_BACKOFF_MS } from '$lib/ws/client';
import { RETRY_MS } from '$lib/ws/redial';

const HOST = 'routes/(phone)/host/+page.svelte';
const src = at('src');
const files = (readdirSync(src, { recursive: true }) as string[]).filter((f) => /\.(ts|svelte)$/.test(f));
const importsRedial = (text: string) => /['"]\$lib\/ws\/redial['"]|['"]\.\/redial['"]/.test(text);

test('/host imports the redial statically', () => {
	const host = readFileSync(join(src, HOST), 'utf8');
	expect(host).toContain("import { redial } from '$lib/ws/redial';");
	expect(host).not.toMatch(/import\(\s*['"][^'"]*ws\/redial/);
});

test("the redial's retry waits the client's first backoff step", () => {
	expect(RETRY_MS).toBe(RECONNECT_BACKOFF_MS[0]!);
});

test('nothing but /host imports it', () => {
	const others = files.filter((f) => f !== HOST && importsRedial(readFileSync(join(src, f), 'utf8')));
	expect(others).toEqual([]);
});
