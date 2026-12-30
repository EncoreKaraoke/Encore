// #6162 (AT-SET-12): Room settings' ask to take host, its count from the server's `takeAt`, Cancel, and Take host now.
import { expect, test } from 'bun:test';
import { askToTake, cancelAsk, takeOver } from '$lib/client/room/take-over';
import type { ApiResult } from '$lib/party/api';

const AT = '2026-12-29T22:02:00.000Z';
const answer =
	(res: ApiResult<unknown>, seen: unknown[][] = []) =>
	async <T>(path: string, body?: unknown) => {
		seen.push([path, body]);
		return res as ApiResult<T>;
	};
const cooldown = (detail?: Record<string, string>): ApiResult<never> => ({
	ok: false,
	code: 'cooldown',
	retryable: false,
	...(detail && { detail })
});

test('#6162: the ask counts from takeAt, a cooldown from its detail; no takeAt is no count', async () => {
	const seen: unknown[][] = [];
	expect(await askToTake(answer({ ok: true, data: { takeAt: AT } }, seen))).toEqual({ takeAt: Date.parse(AT) });
	expect(seen).toEqual([['/api/room/host/ask', { control: 'host' }]]);
	expect(await askToTake(answer(cooldown({ takeAt: AT })))).toEqual({ takeAt: Date.parse(AT) });
	expect(await askToTake(answer({ ok: true, data: {} }))).toEqual({ takeAt: null });
	expect(await askToTake(answer(cooldown()))).toEqual({ takeAt: null });
	expect(await askToTake(answer({ ok: false, code: 'forbidden', retryable: false }))).toBe('failed');
});

test('#6162: Cancel deletes the ask; Take host now takes, waits for a later takeAt, or is refused', async () => {
	const seen: unknown[][] = [];
	expect(await cancelAsk(answer({ ok: true, data: {} }, seen))).toBe(true);
	expect(seen).toEqual([['/api/room/host/ask', {}]]);
	// #6363: a Cancel the server didn't get says so; the row keeps the ask.
	expect(await cancelAsk(answer({ ok: false, code: 'rate_limited', retryable: true }))).toBe(false);
	const host = { by: { singerId: 's-ana' }, since: AT, locks: [], all: false };
	const took: unknown[][] = [];
	expect(await takeOver(answer({ ok: true, data: { host } }, took))).toEqual({ kind: 'took', host });
	expect(took).toEqual([['/api/room/host', { takeover: true }]]);
	expect(await takeOver(answer(cooldown({ takeAt: AT })))).toEqual({ kind: 'wait', takeAt: Date.parse(AT) });
	const taken: ApiResult<never> = { ok: false, code: 'host_taken', retryable: false, detail: { host: 's-maya' } };
	expect(await takeOver(answer(taken))).toEqual({ kind: 'refused' });
	expect(await takeOver(answer({ ok: false, code: 'forbidden', retryable: false }))).toEqual({ kind: 'refused' });
});
