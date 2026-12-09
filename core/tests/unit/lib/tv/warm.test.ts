// #4067, #3797: a screen's warm-up runs a step a task, once per page: a second T-03 (or T-09) warms nothing, and a
// screen that leaves early stops the rest.
import { expect, test } from 'bun:test';
import { warmOnce } from '$lib/tv/warm';

const tick = () => new Promise((r) => setTimeout(r, 0));

test('the steps run one task each, and a second warm-up of the same screen runs none', async () => {
	const ran: string[] = [];
	warmOnce('warm-test-a', [() => ran.push('a1'), () => ran.push('a2')]);
	expect(ran).toEqual([]);
	await tick();
	expect(ran).toEqual(['a1']);
	await tick();
	expect(ran).toEqual(['a1', 'a2']);
	const again = warmOnce('warm-test-a', [() => ran.push('again')]);
	await tick();
	await tick();
	expect(ran).toEqual(['a1', 'a2']);
	again();
});

test('stop ends the steps not yet run', async () => {
	const ran: string[] = [];
	const stop = warmOnce('warm-test-b', [() => ran.push('b1'), () => ran.push('b2')]);
	await tick();
	stop();
	await tick();
	await tick();
	expect(ran).toEqual(['b1']);
});

test('the next warm-up after a stop runs only the steps left; one while it runs does nothing', async () => {
	const ran: string[] = [];
	const steps = (tag: string) => [() => ran.push(`${tag}1`), () => ran.push(`${tag}2`), () => ran.push(`${tag}3`)];
	const stop = warmOnce('warm-test-c', steps('a'));
	await tick();
	stop();
	warmOnce('warm-test-c', steps('b'));
	warmOnce('warm-test-c', steps('c'));
	for (let k = 0; k < 4; k++) await tick();
	expect(ran).toEqual(['a1', 'b2', 'b3']);
});

test("an old warm-up's stop leaves a newer one running", async () => {
	const ran: string[] = [];
	const old = warmOnce('warm-test-d', [() => ran.push('d1'), () => ran.push('d2'), () => ran.push('d3')]);
	await tick();
	old();
	warmOnce('warm-test-d', [() => ran.push('x1'), () => ran.push('e2'), () => ran.push('e3')]);
	old();
	// Were the newer run's flag cleared, this call would start a second run beside it.
	warmOnce('warm-test-d', [() => ran.push('f1'), () => ran.push('f2'), () => ran.push('f3')]);
	for (let k = 0; k < 4; k++) await tick();
	expect(ran).toEqual(['d1', 'e2', 'e3']);
});

test('a step that throws ends the run, and the next warm-up resumes past it', async () => {
	const ran: string[] = [];
	const errs: unknown[] = [];
	const report = globalThis.reportError;
	globalThis.reportError = (e) => void errs.push(e);
	const boom = () => {
		throw new Error('boom');
	};
	warmOnce('warm-test-e', [boom, () => ran.push('e2')]);
	await tick();
	await tick();
	globalThis.reportError = report;
	expect(ran).toEqual([]);
	expect(errs.length).toBe(1);
	warmOnce('warm-test-e', [boom, () => ran.push('e2')]);
	await tick();
	expect(ran).toEqual(['e2']);
});
