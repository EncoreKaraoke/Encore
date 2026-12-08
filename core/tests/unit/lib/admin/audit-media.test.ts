// A-12's song page: its catalog row from `GET /api/audit/:id`, through the typed client (#4011). A 404 is the
// unknown-song page (null); any other failure, no network included, is the error line ('failed'); it never throws.
import { expect, test } from 'bun:test';
import { auditMedia } from '$lib/admin/library';

function fake(answer: Response | 'network', seen: Request[] = []): typeof fetch {
	return (async (input: RequestInfo | URL, init?: RequestInit) => {
		seen.push(new Request(new URL(String(input), 'http://box'), init));
		if (answer === 'network') throw new TypeError('Failed to fetch');
		return answer;
	}) as unknown as typeof fetch;
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const media = { id: 'm 1', title: 'Song' };

test("the song's catalog row, read as JSON from its own path", async () => {
	const seen: Request[] = [];
	expect(await auditMedia('m 1', fake(json({ media, processes: [] }), seen))).toEqual(media as never);
	expect(new URL(seen[0]!.url).pathname).toBe('/api/audit/m%201');
	expect(seen[0]!.headers.get('accept')).toBe('application/json');
	// A song known only by its history has no row: the unknown-song page.
	expect(await auditMedia('m1', fake(json({ media: null, processes: [] })))).toBeNull();
});

test('a 404 is the unknown-song page; anything else is the error line', async () => {
	expect(await auditMedia('m1', fake(json({ message: 'unknown song' }, 404)))).toBeNull();
	expect(await auditMedia('m1', fake(new Response('<html>', { status: 500 })))).toBe('failed');
	expect(await auditMedia('m1', fake(json({ ok: false, code: 'internal', retryable: true }, 500)))).toBe('failed');
	expect(await auditMedia('m1', fake('network'))).toBe('failed');
});
