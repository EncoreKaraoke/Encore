// XR-API-05: readJsonBody refuses a malformed body instead of reading it as `{}`, so a route that accepts `{}`
// (POST /api/room/host) cannot answer a typo with a success. Every caller answers the null with 400 bad_request.
import { expect, test } from 'bun:test';
import { readJsonBody } from '$lib/server/http/json-body';

const post = (body: string) =>
	new Request('http://192.168.1.20:3000/api/x', {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body
	});

test('an object is read; an empty body is {}', async () => {
	expect(await readJsonBody(post('{"mediaId":"m1"}'))).toEqual({ mediaId: 'm1' });
	expect(await readJsonBody(post(''))).toEqual({});
	expect(await readJsonBody(post('  '))).toEqual({});
});

test('unparseable JSON, or JSON that is not an object, is null for the route to refuse', async () => {
	for (const body of ['{not json', 'null', '[]', '4', '"host"'])
		expect(await readJsonBody(post(body)), body).toBeNull();
});
