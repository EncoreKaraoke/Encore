// TVS-39: the 960 rules the TV's behaviour parity applies before it compares the two snapshots.
import { describe, expect, test } from 'bun:test';
import { at960, type TvSemantic } from '../../parity/tv-semantic';

const snap = (o: Partial<TvSemantic> = {}): TvSemantic => ({
	sign: 'up next',
	hero: 'Jo',
	lead: 'Nice one, Ruth',
	song: 'Dancing Queen - ABBA',
	line: ['Jo: Dancing Queen', 'Priya & Mina: Shallow', 'Sam: Valerie'],
	lineTotal: 4,
	hereCount: 8,
	hereChips: ['Sam', 'Ruth', 'Kai', 'Mina'],
	...o
});

describe('at960', () => {
	test('rows and chips are compared as far as both sides show them; the totals still must agree', () => {
		const [p, a] = at960(snap(), snap({ line: ['Jo: Dancing Queen', 'Priya & Mina: Shallow'], hereChips: ['Sam'] }));
		expect(p.line).toEqual(a.line);
		expect(p.hereChips).toEqual(['Sam']);
		expect(a.hereChips).toEqual(['Sam']);
		// The app showing more than the prototype folds the same way.
		const [p2, a2] = at960(snap({ line: ['Jo: Dancing Queen'] }), snap());
		expect(a2.line).toEqual(p2.line);
	});

	test('a different first row or chip, or a different total, still differs', () => {
		const [p, a] = at960(snap(), snap({ line: ['Sam: Valerie'], hereChips: ['Theo'] }));
		expect(a.line).not.toEqual(p.line);
		expect(a.hereChips).not.toEqual(p.hereChips);
		const [p2, a2] = at960(snap(), snap({ lineTotal: 3 }));
		expect(a2).not.toEqual(p2);
	});

	test('an app that shows no rows where the prototype has some differs (a fit keeps one, TVS-14)', () => {
		const [p, a] = at960(snap(), snap({ line: [] }));
		expect(a.line).not.toEqual(p.line);
	});

	test('DL-BLD-168: the app line starts after the hero, so the prototype drops its hero row and counts one less', () => {
		const [p, a] = at960(snap(), snap({ line: ['Priya & Mina: Shallow', 'Sam: Valerie'], lineTotal: 3 }));
		expect(a).toEqual(p);
		// Any other first row still differs.
		const [p2, a2] = at960(snap(), snap({ line: ['Sam: Valerie'], lineTotal: 3 }));
		expect(a2).not.toEqual(p2);
	});

	test('DL-BLD-175: a names-only app row reads the prototype row to its names; the names still must match', () => {
		const [p, a] = at960(snap(), snap({ line: ['Priya & Mina: ', 'Sam: '], lineTotal: 3 }));
		expect(a).toEqual(p);
		const [p2, a2] = at960(snap(), snap({ line: ['Priya & Mina: ', 'Kai: '], lineTotal: 3 }));
		expect(a2).not.toEqual(p2);
		// A titled app row is compared whole.
		const [p3, a3] = at960(snap(), snap({ line: ['Priya & Mina: ', 'Sam: Jolene'], lineTotal: 3 }));
		expect(a3).not.toEqual(p3);
	});

	test('the app may drop "Nice one" to fit; any other lead must match', () => {
		const [p, a] = at960(snap(), snap({ lead: null }));
		expect(a).toEqual(p);
		const [p2, a2] = at960(snap({ lead: 'Pick a song on your phone.' }), snap({ lead: null }));
		expect(a2).not.toEqual(p2);
	});
});
