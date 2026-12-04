// ENC-API-092 (D-45, API-07): the admin session is read only by the admin channel. No room socket module (ws/) and no
// realtime module may import the session read or the host check, so a room control can never be granted by an admin
// session. `ws/admin.ts` is the one socket module that may.
import { test, expect } from 'bun:test';
import { readdirSync } from 'node:fs';
import { at, read, stripComments } from '$test';

const FORBIDDEN = [/admin\/session['"]/, /host-check['"]/, /\bhostByTokens\b/];

function sources(dir: string): string[] {
	return readdirSync(at(dir), { recursive: true, encoding: 'utf8' })
		.filter((f) => f.endsWith('.ts'))
		.map((f) => `${dir}/${f}`);
}

test('API-07: no room socket or realtime module reads an admin session; only ws/admin.ts does', () => {
	const files = [...sources('src/lib/server/ws'), ...sources('src/lib/server/realtime')].filter(
		(f) => f !== 'src/lib/server/ws/admin.ts'
	);
	expect(files.length).toBeGreaterThan(5);
	const crossings = files.flatMap((f) => {
		const src = stripComments(read(f));
		return FORBIDDEN.filter((re) => re.test(src)).map((re) => `${f}: ${re}`);
	});
	expect(crossings).toEqual([]);
	// The exception is real: the channel itself reads the session.
	expect(read('src/lib/server/ws/admin.ts')).toMatch(FORBIDDEN[0]!);
});
