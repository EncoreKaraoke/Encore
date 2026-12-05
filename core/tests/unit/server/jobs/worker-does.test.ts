// #2971: a worker's `does` is dispatch's own test, so a row never says "Download off" for a job the box routes to it.
import { expect, test } from 'bun:test';
import type { ProcessSettings } from '$lib/contract';
import { requiredCapability } from '$lib/server/jobs/dispatch';
import { workerDoes } from '$lib/server/jobs/saved-workers';

const on = (d: ReturnType<typeof workerDoes>) => [d.fetch, d.stems, d.align];

test("a real worker's capabilities read as Download, Stems and Lyrics on", () => {
	expect(on(workerDoes(['fetch:ytdlp', 'stems', 'align'], []))).toEqual([true, true, true]);
	// The bare `fetch` no worker sends is not a fetcher's capability.
	expect(workerDoes(['fetch', 'stems'], []).fetch).toBe(false);
});

test('each job type is on exactly when dispatch would route it there, and off when turned off', () => {
	const roformer = { defaultEngine: 'roformer' } as ProcessSettings;
	const caps = [requiredCapability('fetch', roformer), requiredCapability('stems', roformer), 'align'];
	expect(on(workerDoes(caps, [], roformer))).toEqual([true, true, true]);
	// The incumbent `stems` alone can't take a Roformer stems job, so it isn't on.
	expect(workerDoes(['fetch:ytdlp', 'stems', 'align'], [], roformer).stems).toBe(false);
	expect(on(workerDoes(caps, ['fetch'], roformer))).toEqual([false, true, true]);
});
