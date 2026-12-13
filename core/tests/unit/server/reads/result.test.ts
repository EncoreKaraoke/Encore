// #5577: a page load's read that throws is logged under a request id (S-02), and the load gets null.
import { afterAll, afterEach, expect, spyOn, test } from 'bun:test';
import { readFail, readOk, readOrNull, tryRead } from '$lib/server/reads/result';

const event = { url: new URL('http://127.0.0.1/crates') };
const logged = spyOn(console, 'error').mockImplementation(() => {});
afterEach(() => logged.mockClear());
afterAll(() => logged.mockRestore());

test('a read that throws is one S-02 line for the route, and null for the load', async () => {
	expect(
		tryRead(event, () => {
			throw new Error('disk on fire\nparams: secret');
		})
	).toBeNull();
	expect(logged).toHaveBeenCalledTimes(1);
	const line = String(logged.mock.calls[0]![0]);
	expect(line).toMatch(/^\[core\] load: error requestId=\S+ route=\/crates status=500 Error: disk on fire$/);
	expect(await readOrNull(event, () => readOk([1]))).toEqual([1]);
	expect(await readOrNull(event, () => readFail(404, 'not_found'))).toBeNull();
	// A refusal is an answer, not a fault: nothing more is logged.
	expect(logged).toHaveBeenCalledTimes(1);
});
