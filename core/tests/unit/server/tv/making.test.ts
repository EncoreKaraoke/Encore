// T-05 §4-§5 (D-47): the step rows from a song's jobs.
import { describe, expect, test } from 'bun:test';
import { makingSteps } from '$lib/server/tv/making';

const states = (s: ReturnType<typeof makingSteps>) => s.map((x) => `${x.job}:${x.state}`);

describe('makingSteps', () => {
	test('done, working and next from each step’s live job', () => {
		expect(states(makingSteps({ fetch: 'ready', stems: 'running', align: 'queued' }, null))).toEqual([
			'fetch:done',
			'stems:working',
			'align:next'
		]);
		expect(states(makingSteps({ fetch: 'ready', stems: 'assigned' }, null))).toEqual([
			'fetch:done',
			'stems:working',
			'align:next'
		]);
	});
	test('a local file never fetches, so Found the song is not listed', () => {
		expect(states(makingSteps({ stems: 'queued' }, null))).toEqual(['stems:next', 'align:next']);
	});
	test('a failed step says so, and nothing after it is listed (R4C-12)', () => {
		expect(states(makingSteps({ fetch: 'ready' }, 'stems'))).toEqual(['fetch:done', 'stems:failed']);
		expect(states(makingSteps({}, 'fetch'))).toEqual(['fetch:failed']);
	});
	test('a failed step that was queued again reads as its new job, not failed', () => {
		expect(states(makingSteps({ fetch: 'ready', stems: 'queued' }, 'stems'))).toEqual([
			'fetch:done',
			'stems:next',
			'align:next'
		]);
	});
});
