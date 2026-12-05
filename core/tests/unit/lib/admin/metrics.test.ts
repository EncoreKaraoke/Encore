// A-23 Processing metrics: the filter as the page's query and the API's, the CSV's name, and when an attempt ran.
import { describe, expect, test } from 'bun:test';
import { apiQuery, csvName, filtersOn, pageQuery, readQuery } from '$lib/admin/metrics';
import { whenText } from '$lib/admin/format';

const read = (s: string) => readQuery(new URLSearchParams(s));

describe('the filter', () => {
	test('nothing set reads as 7 days, all workers, all models, all jobs', () => {
		expect(read('')).toEqual({ days: 7, worker: null, model: null, type: null });
	});

	test('a range or job type the page does not offer reads as its default', () => {
		expect(read('days=14&type=nope')).toEqual({ days: 7, worker: null, model: null, type: null });
		expect(read('days=1&type=stems').days).toBe(1);
		expect(read('days=30&type=stems').type).toBe('stems');
	});

	test("the page's query round-trips; the API's names the job type jobType", () => {
		const q = read('days=30&worker=stage-gpu&model=htdemucs_ft&type=stems');
		expect(read(pageQuery(q).slice(1))).toEqual(q);
		expect(apiQuery(q)).toBe('?days=30&worker=stage-gpu&model=htdemucs_ft&jobType=stems');
		expect(apiQuery(read('days=1'), 7)).toBe('?days=7');
	});

	test('the CSV is named for its filter; filtersOn counts worker, model and job type', () => {
		expect(csvName(read(''))).toBe('encore-attempts-7d.csv');
		const q = read('days=1&worker=kai&type=align');
		expect(csvName(q)).toBe('encore-attempts-1d-kai-align.csv');
		expect(filtersOn(q)).toBe(2);
		expect(filtersOn(read('days=30'))).toBe(0);
	});
});

test('when: "Today HH:MM" within a day, else the day and the clock', () => {
	const at = new Date(2026, 11, 2, 21, 40).getTime();
	expect(whenText(new Date(at).toISOString(), at + 60_000)).toBe('Today 21:40');
	expect(whenText(new Date(at).toISOString(), at + 2 * 86_400_000)).toBe('Wed 2 Dec, 21:40');
});
