// T-05 §5, §9, §12: what the screen says in each state, from the making payload.
import { describe, expect, test } from 'bun:test';
import type { TvMaking, TvSnapshot } from '$lib/contract';
import { makingView } from '$lib/tv/screens/making';
import { markName, nameParts } from '$lib/tv/names';

const tv = (next?: string) =>
	({
		people: {
			kai: { firstName: 'Kai', slot: 1 },
			jo: { firstName: 'Jo', slot: 2 },
			mina: { firstName: 'Mina', slot: 3 }
		},
		line: {
			turns: next ? [{ id: 't2', singer: { singerId: next }, partner: null, songId: 's2', place: 1 }] : [],
			more: 0
		}
	}) as unknown as TvSnapshot;
const m = (o: Partial<TvMaking> = {}): TvMaking => ({
	songId: 's1',
	title: "Livin' on a Prayer",
	artist: 'Bon Jovi',
	for: { singerId: 'kai' },
	steps: [
		{ job: 'align', name: '', state: 'next' },
		{ job: 'fetch', name: '', state: 'done' },
		{ job: 'stems', name: '', state: 'working' }
	],
	pct: 40,
	readyMin: 2,
	...o
});

describe('makingView', () => {
	test('getting ready: the hero, the song line, the steps in job order, and who sings first', () => {
		const v = makingView(tv('jo'), m());
		expect(v.failed).toBe(false);
		expect(v.hero).toBe('Getting the song ready');
		expect(v.song).toBe("Livin' on a Prayer - Bon Jovi");
		expect(v.steps.map((s) => s.job)).toEqual(['fetch', 'stems', 'align']);
		expect(v.footer).toBe('About 2 minutes. If longer, Jo goes first');
	});
	test('a song with no artist is its title alone, with no stray " -"', () => {
		expect(makingView(tv('jo'), m({ artist: '' })).song).toBe("Livin' on a Prayer");
	});
	test('nobody else next, or no wait the box can tell (#5160): the footer drops that part', () => {
		expect(makingView(tv('kai'), m({ readyMin: 1 })).footer).toBe('About a minute');
		expect(makingView(tv('kai'), m({ readyMin: 7 })).footer).toBe('About 7 minutes');
		expect(makingView(tv('jo'), m({ readyMin: undefined })).footer).toBe('If longer, Jo goes first');
		expect(makingView(tv(), m({ readyMin: undefined })).footer).toBe('');
	});
	test("overdue, no estimate: who sings first, else the phone's line, never both", () => {
		expect(makingView(tv('kai'), m({ overdue: true })).footer).toBe('Taking longer than usual.');
		expect(makingView(tv('jo'), m({ overdue: true })).footer).toBe('If longer, Jo goes first');
	});
	test('a duet next is named by both, with the verb for two (#2889)', () => {
		const duet = tv('jo');
		duet.line.turns[0].partner = { singerId: 'mina' };
		expect(makingView(duet, m({ readyMin: undefined })).footer).toBe('If longer, Jo & Mina go first');
		expect(makingView(duet, m()).footer).toBe('About 2 minutes. If longer, Jo & Mina go first');
	});
	test('#5006: marked, each name in the footer is a part of its own (its <bdi>)', () => {
		const duet = tv('jo');
		duet.line.turns[0].partner = { singerId: 'mina' };
		expect(nameParts(makingView(duet, m(), markName).footer)).toEqual([
			'About 2 minutes. If longer, ',
			'Jo',
			' & ',
			'Mina',
			' go first'
		]);
	});
	test('#5005: a turn picking another song or on hold never "goes first"; the next one that can is named', () => {
		const line = tv('jo');
		line.line.turns[0].status = 'picking';
		expect(makingView(line, m({ readyMin: undefined })).footer).toBe('');
		line.line.turns.push({ ...line.line.turns[0], id: 't3', singer: { singerId: 'mina' }, status: undefined });
		expect(makingView(line, m({ readyMin: undefined })).footer).toBe('If longer, Mina goes first');
		line.line.turns[0].status = 'held';
		expect(makingView(line, m({ readyMin: undefined })).footer).toBe('If longer, Mina goes first');
	});
	test('it failed: no step after the failed one, and the singer keeps their spot', () => {
		const v = makingView(
			tv('jo'),
			m({
				steps: [
					{ job: 'fetch', name: '', state: 'done' },
					{ job: 'stems', name: '', state: 'failed' },
					{ job: 'align', name: '', state: 'next' }
				]
			})
		);
		expect(v.failed).toBe(true);
		expect(v.hero).toBe("This song can't be made");
		expect(v.steps.map((s) => `${s.job}:${s.state}`)).toEqual(['fetch:done', 'stems:failed']);
		expect(v.footer).toBe('They keep their spot and pick another.');
		expect(v.footer).not.toContain('the host');
	});
	test("#4830: the lines under the chip name nobody, a duet's included", () => {
		expect(makingView(tv(), m({ partner: { singerId: 'mina' } })).hero).toBe('Getting the song ready');
		const failed = makingView(
			tv(),
			m({ partner: { singerId: 'mina' }, steps: [{ job: 'stems', name: '', state: 'failed' }] })
		);
		expect(failed.footer).toBe('They keep their spot and pick another.');
	});
});
