// guard: the redial (#1495) ships with /host alone. It is imported there STATICALLY (a lazy import() that failed once is
// cached as failed for the page's life, so a retry never refetches), and nothing else imports it, so neither `/` nor
// the TV, which never becomes host, carries its bytes (CLAIM 13). Every specifier is resolved, so a path written any
// way (relative, `$lib`, with an extension, static or dynamic) is caught.
import { expect, test } from 'bun:test';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { at } from '$test';
import { RECONNECT_BACKOFF_MS } from '$lib/ws/client';
import { RETRY_MS } from '$lib/ws/redial';

const HOST = 'routes/(phone)/host/+page.svelte';
const src = at('src');
const REDIAL = join(src, 'lib/ws/redial');
const files = (readdirSync(src, { recursive: true }) as string[]).filter((f) => /\.(ts|js|svelte)$/.test(f));

/** Each import in `text` (a file at `file` under src/) that names the redial: `static` or `dynamic`. */
function redialImports(file: string, text: string): ('static' | 'dynamic')[] {
	const found: ('static' | 'dynamic')[] = [];
	for (const m of text.matchAll(/\b(from|import)\s*(\(\s*)?(['"`])([^'"`]+)\3/g)) {
		const spec = m[4]!;
		const path = spec.startsWith('$lib/')
			? join(src, 'lib', spec.slice(5))
			: spec.startsWith('.')
				? join(dirname(join(src, file)), spec)
				: null;
		if (path?.replace(/\.(ts|js|mjs|svelte)$/, '') === REDIAL) found.push(m[2] ? 'dynamic' : 'static');
	}
	return found;
}

test('every way of writing the import is caught, and nothing else is', () => {
	const caught: [string, string][] = [
		['lib/stores/room.ts', "import { redial } from '../ws/redial';"],
		['lib/stores/room.ts', "import { redial } from '$lib/ws/redial.js';"],
		['lib/ws/client.ts', "const m = await import('./redial.ts');"],
		['lib/ws/client.ts', 'const m = await import(`./redial`);'],
		['routes/tv/+page.svelte', "import '$lib/ws/redial';"],
		['routes/tv/+page.svelte', "export { redial } from '../../lib/ws/redial.ts';"],
		['routes/(phone)/+layout.svelte', 'void import( "$lib/ws/redial" );']
	];
	for (const [file, text] of caught) expect(redialImports(file, text), text).toHaveLength(1);
	const missed: [string, string][] = [
		['lib/stores/room.ts', "import { WsClient } from '$lib/ws/client';"],
		['lib/stores/room.ts', "import x from '$lib/ws/redial-bundle';"],
		['lib/ws/client.ts', "import x from './redialer';"],
		['lib/stores/room.ts', "import x from './redial';"],
		['lib/stores/room.ts', "import x from 'redial';"]
	];
	for (const [file, text] of missed) expect(redialImports(file, text), text).toEqual([]);
	expect(redialImports(HOST, "await import('$lib/ws/redial');")).toEqual(['dynamic']);
});

test('/host imports the redial statically, and only statically', () => {
	expect(redialImports(HOST, readFileSync(join(src, HOST), 'utf8'))).toEqual(['static']);
});

test("the redial's retry waits the client's first backoff step", () => {
	expect(RETRY_MS).toBe(RECONNECT_BACKOFF_MS[0]!);
});

test('nothing but /host imports it', () => {
	const others = files.filter((f) => f !== HOST && redialImports(f, readFileSync(join(src, f), 'utf8')).length > 0);
	expect(others).toEqual([]);
});
