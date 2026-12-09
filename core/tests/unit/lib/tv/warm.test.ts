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
