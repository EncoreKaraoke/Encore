// #5427: who is asking is read in one place, `http/caller.ts` (`locals.caller`, and `socketCaller` for the socket
// upgrade). No other server file reads the session cookie to find the caller, so the device-proof rule (#1232) and the
// night-ended check cannot drift apart again.
import { test, expect } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const CORE = join(import.meta.dir, '../../../..');

/** The join compares the token it answers with against the one this request sent (a retry, a rejoin): its own write,
 *  not who is asking. It finds the phone's own singer through `locals.caller.session`. */
const JOIN = 'src/lib/server/singers/join-request.ts';
const CALLER = 'src/lib/server/http/caller.ts';

const READS: { what: string; re: RegExp; allowed: string[] }[] = [
	// shortcut: a name held in a variable (`cookies.get(name)`) gets past it; this guards drift, not a determined bypass.
	{
		what: 'cookies.get(SESSION_COOKIE)',
		re: /\.get\(\s*(SESSION_COOKIE|(['"`])encore_singer\2)\s*\)/,
		allowed: [CALLER, JOIN]
	},
	{ what: 'readSessionToken(', re: /\breadSessionToken\(/, allowed: [CALLER, 'src/lib/server/singers/repository.ts'] },
	{ what: 'bySessionToken(cookies…)', re: /\bbySessionToken\(\s*\w*\.?cookies/, allowed: [] }
];

function serverFiles(): string[] {
	const dir = join(CORE, 'src');
	const files = readdirSync(dir, { recursive: true, withFileTypes: true })
		.filter((e) => e.isFile() && /\.ts$/.test(e.name))
		.map((e) => relative(CORE, join(e.parentPath, e.name)))
		.filter((f) => f.startsWith('src/lib/server/') || f.startsWith('src/routes/') || f === 'src/hooks.server.ts');
	return [...files, 'server.ts'];
}

test('only caller.ts reads the session cookie to find who is asking', () => {
	const files = serverFiles();
	expect(files.length).toBeGreaterThan(100);
	const found: string[] = [];
	for (const file of files) {
		const src = readFileSync(join(CORE, file), 'utf8');
		for (const { what, re, allowed } of READS)
			if (re.test(src) && !allowed.includes(file)) found.push(`${file}: ${what}`);
	}
	expect(found).toEqual([]);
});

test('CONTROL: each pattern finds the read it bans', () => {
	const hits = [
		'const me = app.singers.bySessionToken(cookies.get(SESSION_COOKIE));',
		"const token = cookies.get('encore_singer');",
		"const t = readSessionToken(req.headers.get('cookie'));"
	];
	for (const [i, line] of hits.entries())
		expect(
			READS.some(({ re }) => re.test(line)),
			hits[i]
		).toBe(true);
	expect(READS[2]!.re.test('app.singers.bySessionToken(event.cookies.get(x))')).toBe(true);
});
