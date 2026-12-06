// T-05 §5, §9, §12: what the screen says in each state, from the making payload.
import { describe, expect, test } from 'bun:test';
import type { TvMaking, TvSnapshot } from '$lib/contract';
import { makingView } from '$lib/tv/screens/making';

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
	usuallyMin: 2,
	...o
});

describe('makingView', () => {
	test('getting ready: the hero, the song line, the steps in job order, and who sings first', () => {
		const v = makingView(tv('jo'), m());
		expect(v.failed).toBe(false);
		expect(v.hero).toBe("Getting Kai's song ready");
		expect(v.song).toBe("Livin' on a Prayer - Bon Jovi");
		expect(v.steps.map((s) => s.job)).toEqual(['fetch', 'stems', 'align']);
		expect(v.footer).toBe('Usually about 2 minutes. Jo sings first if it takes longer.');
	});
	test('a song with no artist is its title alone, with no stray " -"', () => {
		expect(makingView(tv('jo'), m({ artist: '' })).song).toBe("Livin' on a Prayer");
	});
	test('nobody else next, or no estimate yet: the footer drops that part', () => {
		expect(makingView(tv('kai'), m({ usuallyMin: 0.8 })).footer).toBe('Usually about a minute.');
		expect(makingView(tv('jo'), m({ usuallyMin: undefined })).footer).toBe('Jo sings first if it takes longer.');
		expect(makingView(tv(), m({ usuallyMin: undefined })).footer).toBe('');
	});
	test("overdue, no estimate: who sings first, else the phone's line, never both", () => {
		expect(makingView(tv('kai'), m({ overdue: true })).footer).toBe('Taking longer than usual.');
		expect(makingView(tv('jo'), m({ overdue: true })).footer).toBe('Jo sings first if it takes longer.');
	});
	test('a duet next is named by both, with the verb for two (#2889)', () => {
		const duet = tv('jo');
		duet.line.turns[0].partner = { singerId: 'mina' };
		expect(makingView(duet, m({ usuallyMin: undefined })).footer).toBe('Jo & Mina sing first if it takes longer.');
		expect(makingView(duet, m()).footer).toBe('Usually about 2 minutes. Jo & Mina sing first if it takes longer.');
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
		expect(v.hero).toBe("Kai's song can't be made");
		expect(v.steps.map((s) => `${s.job}:${s.state}`)).toEqual(['fetch:done', 'stems:failed']);
		expect(v.footer).toBe('Kai keeps their spot and can pick another.');
		expect(v.footer).not.toContain('the host');
	});
	test('a duet turn names both singers, and its failed footer agrees with them', () => {
		expect(makingView(tv(), m({ partner: { singerId: 'mina' } })).hero).toBe("Getting Kai & Mina's song ready");
		const failed = makingView(
			tv(),
			m({ partner: { singerId: 'mina' }, steps: [{ job: 'stems', name: '', state: 'failed' }] })
		);
		expect(failed.footer).toBe('Kai & Mina keep their spot and can pick another.');
	});
});
