// A-10 Test this worker: the sheet's rows and outcome from what core reports.
import { expect, test } from 'bun:test';
import { DROPPED, spentOnClose, testOutcome, testRows } from '$lib/admin/test';
import type { WorkerTest } from '$lib/contract/admin-http';

const all = { fetch: true, stems: true, align: true };
const view = (running: WorkerTest['running'], steps: WorkerTest['result']['steps']): WorkerTest => ({
	testId: 't1',
	running,
	result: { steps }
});

test('A-10 ready: one Waiting row per job that is on, in order; none on is the empty state', () => {
	expect(testRows({ align: true, fetch: true }, null).map((r) => [r.job, r.state])).toEqual([
		['fetch', 'wait'],
		['align', 'wait']
	]);
	expect(testRows({}, null)).toEqual([]);
	expect(testOutcome(null)).toBeNull();
});

test('A-10 running: done steps pass with their time, the current one runs, later ones wait', () => {
	const v = view('stems', [{ job: 'fetch', ms: 3100, ok: true }]);
	expect(testRows(all, v)).toEqual([
		{ job: 'fetch', state: 'ok', ms: 3100 },
		{ job: 'stems', state: 'run' },
		{ job: 'align', state: 'wait' }
	]);
	expect(testOutcome(v)).toBeNull();
});

test('A-10 failed: the result names the first failed step; each step shows what core recorded', () => {
	const v = view(null, [
		{ job: 'fetch', ms: 3100, ok: true },
		{ job: 'stems', ms: 900, ok: false, error: 'CUDA out of memory' },
		{ job: 'align', ms: 6200, ok: true }
	]);
	expect(testRows(all, v).map((r) => r.state)).toEqual(['ok', 'no', 'ok']);
	expect(testRows(all, v)[1]?.error).toBe('CUDA out of memory');
	expect(testOutcome(v)).toEqual({ ok: false, failed: 'stems' });
	expect(testOutcome(view(null, [{ job: 'align', ms: 10, ok: true }]))).toEqual({ ok: true });
});

test('A-10 dropped off mid-test: the running step fails, the ones core never reached still wait', () => {
	const v = view(null, [
		{ job: 'fetch', ms: 3100, ok: true },
		{ job: 'stems', ms: 400, ok: false, error: DROPPED },
		{ job: 'align', ms: 0, ok: false, error: DROPPED }
	]);
	expect(testRows(all, v).map((r) => r.state)).toEqual(['ok', 'no', 'wait']);
	expect(testOutcome(v)).toEqual({ ok: false, failed: 'stems' });
});

test('a step core ran for a job the page thinks is off still shows', () => {
	expect(testRows({ fetch: true }, view(null, [{ job: 'align', ms: 5, ok: true }])).map((r) => r.job)).toEqual([
		'fetch',
		'align'
	]);
});

// #4993: closing the sheet on a finished or refused test spends it; a running one, or a reopen, keeps the steps.
test('#4993: spentOnClose resets only on the open-to-closed edge with no test running', () => {
	expect(spentOnClose(true, false, false)).toBe(true);
	expect(spentOnClose(true, false, true)).toBe(false);
	// A test that ended while closed: the next open (closed to open) keeps its result.
	expect(spentOnClose(false, true, false)).toBe(false);
	expect(spentOnClose(true, true, false)).toBe(false);
	expect(spentOnClose(false, false, false)).toBe(false);
});
