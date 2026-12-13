// #5202 item 18: HEAD /api/ping, A-14's reach check. Open (route-walk lists it), and it tells a caller nothing but
// that the box answered.
import { expect, test } from 'bun:test';
import { HEAD } from '$routes/api/ping/+server';

test('an empty 204 with no version, host or room in it, read from no request', async () => {
	// The handler reads nothing of the request, so an empty event stands in for any caller.
	const res = await HEAD({} as never);
	expect(res.status).toBe(204);
	expect(await res.text()).toBe('');
	expect([...res.headers.keys()]).toEqual(['cache-control']);
	expect(res.headers.get('cache-control')).toBe('no-store');
});
