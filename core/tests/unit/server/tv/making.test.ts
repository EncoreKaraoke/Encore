// T-05 §4-§5 (D-47): which turn the TV shows being made, and the step rows from a song's jobs.
import { describe, expect, test } from 'bun:test';
import type { SongState } from '$lib/contract/state';
import { FAILED_HOLD_MS, makingOverdue, makingSteps, makingTurnOf, type MakingFacts } from '$lib/server/tv/making';
import { ETA_OVERDUE } from '$lib/server/jobs/eta';

describe('makingOverdue', () => {
	test("a live step at ETA_OVERDUE is overdue: the phone's own figure", () => {
		expect(makingOverdue([null, { etaSec: ETA_OVERDUE }, { etaSec: null }])).toBe(true);
	});
	test('a step with time left, no estimate, or no live step is not', () => {
		expect(makingOverdue([{ etaSec: 0 }, { etaSec: 40 }, { etaSec: null }])).toBe(false);
		expect(makingOverdue([null, null, null])).toBe(false);
	});
});

const states = (s: ReturnType<typeof makingSteps>) => s.map((x) => `${x.job}:${x.state}`);

describe('makingTurnOf', () => {
	const NOW = 1_000_000;
	const a = { songId: 'a' };
	const b = { songId: 'b' };
	const of =
		(m: Record<string, SongState>) =>
		(id: string): SongState | undefined =>
			m[id];
	const working: MakingFacts = { steps: [{ job: 'stems', name: '', state: 'working' }] };
	const failedAt = (ago: number): MakingFacts => ({
		steps: [{ job: 'stems', name: '', state: 'failed' }],
		failedAt: NOW - ago
	});

	test('nothing on stage: the first turn in line while its song is being made', () => {
		expect(makingTurnOf({ stage: null, front: a, stateOf: of({ a: 'prep' }) }, () => working, NOW)?.turn).toBe(a);
		// Ready (it will start), held (no worker, D-12, T-02's), or no turn: no T-05.
		for (const s of ['ready', 'held'] as const)
			expect(makingTurnOf({ stage: null, front: a, stateOf: of({ a: s }) }, () => working, NOW)).toBeNull();
		expect(makingTurnOf({ stage: null, front: undefined, stateOf: of({}) }, () => working, NOW)).toBeNull();
	});
	test('a failed step holds for 3 s from its job, then the lobby', () => {
		const at = (ago: number) =>
			makingTurnOf({ stage: null, front: a, stateOf: of({ a: 'cant' }) }, () => failedAt(ago), NOW);
		expect(at(FAILED_HOLD_MS - 1)?.turn).toBe(a);
		expect(at(FAILED_HOLD_MS)).toBeNull();
		// A song that can't be made, with no recent failure, is T-02's.
		expect(makingTurnOf({ stage: null, front: a, stateOf: of({ a: 'cant' }) }, () => working, NOW)).toBeNull();
	});
	test('a song on stage that isn’t ready wins over the line', () => {
		const both = of({ a: 'prep', b: 'prep' });
		expect(makingTurnOf({ stage: b, front: a, stateOf: both }, () => working, NOW)?.turn).toBe(b);
		expect(makingTurnOf({ stage: b, front: a, stateOf: of({ a: 'prep', b: 'ready' }) }, () => working, NOW)).toBeNull();
	});
});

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
	test('#5006: a step whose live job failed is failed, even when another job failed last', () => {
		expect(states(makingSteps({ fetch: 'ready', stems: 'failed', align: 'queued' }, 'align'))).toEqual([
			'fetch:done',
			'stems:failed'
		]);
		expect(states(makingSteps({ fetch: 'ready', stems: 'failed' }, null))).toEqual(['fetch:done', 'stems:failed']);
	});
	test('a failed step that was queued again reads as its new job, not failed', () => {
		expect(states(makingSteps({ fetch: 'ready', stems: 'queued' }, 'stems'))).toEqual([
			'fetch:done',
			'stems:next',
			'align:next'
		]);
	});
});
